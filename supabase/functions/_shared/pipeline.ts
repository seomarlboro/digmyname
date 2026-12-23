// ============================================================================
// SHARED DOMAIN-RESOLUTION PIPELINE
//
// Extracted from `check-domains/index.ts` so that BOTH the `check-domains`
// edge function and the `public-api` edge function can run the exact same
// pipeline in-process — no edge→edge network hop — and share the same warm
// module-level caches (L1 hot cache, RDAP bootstrap, pricing catalog,
// Domainr circuit-breaker, Porkbun budget) inside an isolate.
//
// This module contains NO HTTP handling and NO rate limiting: those stay in
// the HTTP wrappers. Availability/pricing logic is unchanged.
// ============================================================================
import { registrarMoney } from "./money.ts";
import { isValidDomain } from "./domain-name.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  hasRegistryPremiumTier,
  interpretDomainr,
  interpretRdap404,
  isLikelyBlocked,
  shouldEscalateToDomainr,
  type DomainrStatusEntry,
  provesDelegation,
  STALE_PRICE_MAX_DAYS,
} from "./availability-rules.ts";
import { whoisQuery, whoisServerFor } from "./whois.ts";
import { createQuoteBudget, retryAfterMs, type QuoteBudget, type QuoteCaller } from "./registrar-budget.ts";
import {
  allowedCalls,
  parseDailyCap,
  readSpentToday,
  recordSpend,
  type SpendSplit,
  thirdSignalEnabled,
} from "./third-signal-budget.ts";

// ============================================================================
// Trust hierarchy (P0):
//   AVAILABLE only when ≥1 authoritative "yes" exists:
//     • GoDaddy { available: true, definitive: true }, OR
//     • RDAP 404 AND no DNS records — and the 404's body does not say the
//       registry reserves the name (interpretRdap404, 2026-11-21).
//   TAKEN when:
//     • GoDaddy { available: false, definitive: true }, OR
//     • RDAP returns a registration object, OR
//     • DNS A/NS/MX records exist.
//   UNCERTAIN otherwise (API failure, non-definitive answers, conflicts).
//   On uncertain → return available:false + uncertain:true (never falsely "available").
// ============================================================================

// Bump this whenever availability/premium logic changes so old cached rows are
// treated as misses instead of returning stale interpretations.
// 4 (2026-08-15): aggregator-404 trust, DoH NXDOMAIN-only and the narrowed
// block list all change what a verdict MEANS, and the false available:true rows
// they produced were cached for 6h. Old rows must be re-resolved, not reused.
// 5 (2026-11-21): a registry RDAP 404 whose body says the name is reserved is
// no longer read as "not registered" (interpretRdap404). Rows cached as
// available under the old reading (`garden.tech`, 6 h) must not be served.
// 6 (2026-11-21): on extensions with a registry premium tier an available name
// no longer carries the standard price until a registrar has quoted it
// (`priceUnverified`). Rows cached with an unquoted standard price
// (`online.store` at $0.98) must not be served.
const CACHE_VERSION = 6;


export interface DomainCheckResult {
  domain: string;
  available: boolean;
  checkedVia: string;
  price?: number;
  premium?: boolean;
  /** Renewal the registrar quoted for a confirmed premium name (Porkbun checkDomain).
   *  Only set together with `premium` + `price`; premium renewals vary by registry
   *  (same as year one, higher, or lower), so it is never guessed from the catalog. */
  premiumRenewPrice?: number;
  uncertain?: boolean;
  /** Why the result is uncertain, when the cause is deterministic (not a probe failure).
   *  `budget_timeout` = OUR request budget expired before this domain resolved —
   *  the registry did not fail. Must never be reported as a registry failure. */
  uncertainReason?: "brand_protected" | "budget_timeout" | "registry_throttled" | "not_sold_at_registrar";
  likelyPremium?: boolean;
  /** RDAP-404 + NXDOMAIN agree the name is registerable, but it is a premium-tier
   *  suspect whose real registry price the third signal did NOT confirm this
   *  request (deadline/breaker). available:true, price MUST stay undefined; the UI
   *  shows "premium — Check price" with NO $ figure. Distinct from `uncertain`
   *  (probe failure/disagreement) and `premium` (confirmed premium w/ real price).
   *  Never cached with a price. */
  premiumUnverified?: boolean;
  /** Available, on an extension whose registry may price this one name as
   *  premium (hasRegistryPremiumTier), and no registrar has quoted it yet.
   *  available:true, price MUST stay undefined — the extension's standard price
   *  is not known to apply. Not a premium suspect: the card says "Check price"
   *  without the premium mark. Cleared by a registrar quote (standard price, a
   *  premium price, or "not available"). Cached for 10 minutes at most. */
  priceUnverified?: boolean;
  /** A registrar FACT, not a verdict: asked for a price, the registrar would not
   *  sell this name although the registry lists no registration. It is cached
   *  like any other registrar fact (24 h, beside the premium flag) and the
   *  verdict is derived from it on every read: uncertain,
   *  `not_sold_at_registrar` — so the first answer already says so instead of
   *  "available" until the next quote. See registrarRefusal(). */
  registrarRefused?: boolean;
  /** The registry holds the name back: no registration exists, and it cannot be
   *  registered (its RDAP 404 says so — interpretRdap404). Travels with
   *  available:false; lets a card say "Reserved by the registry" instead of
   *  "Registered". Label only. */
  reserved?: boolean;
  /** Registered but parked on an aftermarket marketplace (Sedo, Dan, Afternic, …). */
  forSale?: boolean;
  forSaleVia?: string;
  listingUrl?: string;
  /** Label only: the SLD matches a known trademark/registry-reserved brand
   *  (isLikelyBlocked). ADDITIVE — does not affect available/uncertain/price/
   *  caching; the frontend uses it to tag every card in a brand class
   *  consistently. Derived per-response, never persisted. */
  sldBlocked?: boolean;
  /** Registration YEAR from the RDAP `registration` event — TAKEN names only.
   *  Additive label: never affects available/uncertain/price/caching. Lets
   *  `/check` answer the registration year inline so the MCP can skip its
   *  separate `/age` round-trip. `undefined` for available/uncertain names and
   *  for taken names whose RDAP carried no parseable registration event. */
  sinceYear?: number;
}

// TLDs where registries actively price short names as premium / aftermarket.
// Almost every commercial gTLD/ccTLD has a premium tier for 1-4 char SLDs.
const PREMIUM_TLDS = new Set([
  "com", "net", "org", "info", "biz", "co", "io", "ai", "app", "dev",
  "me", "tv", "cc", "us", "in", "ws", "to", "fm", "gg", "so",
  "xyz", "tech", "studio", "cloud", "pro", "shop", "store", "online",
  "site", "live", "world", "life", "art", "blog", "club", "design",
  "agency", "company", "digital", "media", "news",
]);

// Single-syllable / very common English words that are aftermarket on .com.
const COMMON_WORDS_RE = /^(?:[bcdfghjklmnpqrstvwxz][aeiou][bcdfghjklmnpqrstvwxz]?|[aeiou][bcdfghjklmnpqrstvwxz]{1,2})$/i;

export function isLikelyPremium(domain: string): boolean {
  const [sld, ...rest] = domain.split(".");
  const tld = rest.join(".");
  if (!sld || !tld) return false;

  // 1-3 char SLD on ANY TLD: registry premium tier almost always applies.
  if (sld.length <= 3) return true;

  // 4-char SLD on any commercial premium TLD = aftermarket / premium tier.
  if (sld.length === 4 && PREMIUM_TLDS.has(tld)) return true;

  // 5-char pure-letter SLD on contested TLDs (premium/aftermarket candidates).
  if (sld.length <= 5 && /^[a-z]+$/i.test(sld) && (PREMIUM_TLDS.has(tld) || tld === "com" || tld === "io" || tld === "ai" || tld === "co")) return true;

  // Tiny dictionary-shaped names on premium TLDs and .com.
  if (sld.length <= 5 && PREMIUM_TLDS.has(tld) && COMMON_WORDS_RE.test(sld)) return true;
  if (tld === "com" && sld.length <= 4 && COMMON_WORDS_RE.test(sld)) return true;

  return false;
}

// Domainr's RapidAPI endpoint was delisted (Fastly acquisition, 2026-08), so
// the third registerability signal is the Fastly Domain Research API. RDAP-404 +
// NXDOMAIN alone cannot distinguish a genuinely free name from a registry-reserved
// / DPML trademark-blocked one. When the signal is off, SLDs matching
// well-known DPML-protected trademarks are downgraded to `uncertain` — never shown
// available, never priced, never cached.
//
// It is also the only METERED dependency we have, so since 2026-09-16 it can be
// switched off from the edge's environment (`THIRD_SIGNAL=off`) and is bounded by
// a daily cap — both read per request, no deploy needed. See
// ./third-signal-budget.ts for the brakes and what a visitor sees without a call.

// Brand/registry-block rules live in ./availability-rules.ts (isLikelyBlocked).

// ---------------------------------------------------------------------------
// DNS via DoH (P2) — fast, no Deno.resolveDns hangs.
//
// Speed: Cloudflare is the primary resolver; the remaining resolvers are fired
// as *hedges* 400ms later. The first decisive (non-error) answer wins, so a
// single slow/down resolver never dictates the latency of the batch.
//
// Resolver set: only endpoints verified to speak the DoH JSON API
// (Accept: application/dns-json → {Status, Answer}). Quad9's JSON API lives on
// port 5053 (dns.quad9.net:5053), which is not reachable from all egress paths,
// and OpenDNS (doh.opendns.com) is RFC8484 wire-format only — it returns
// HTTP 400 "No valid query received" for JSON queries. Both are therefore
// excluded in favour of three resolvers confirmed to return {Status:3} on
// NXDOMAIN: Cloudflare, Google and AdGuard.
// ---------------------------------------------------------------------------
type DnsState = "has_records" | "no_records" | "error";

const DOH_ENDPOINTS = [
  "https://cloudflare-dns.com/dns-query",
  "https://dns.google/resolve",
  "https://dns.adguard-dns.com/resolve",
];

/** Delay before each non-primary resolver is fired (index-aligned with DOH_ENDPOINTS). */
const DOH_HEDGE_DELAY_MS = 400;

/** Delay before the public rdap.org aggregator is fired alongside the registry
 *  probe. MUST leave room for the aggregator to actually answer inside the
 *  caller's budget: the API path allows 900ms total and rdap.org answers in
 *  ~264ms at p50, so a 700ms hedge landed at ~964ms and could NEVER contribute —
 *  we paid the wait and threw the answer away. At 250ms it lands ~514ms.
 *  Tradeoff: more requests reach the free public aggregator on zones whose
 *  registry RDAP is slower than this delay. */
const RDAP_HEDGE_DELAY_MS = 250;

/** Budget for one WHOIS (TCP 43) query. Measured 250-470 ms to the .co/.me/.io
 *  registries from the EU, so this is a tail guard, not the expected cost. */
const WHOIS_TIMEOUT_MS = 1_200;

/** How long a long-tail TLD may block on the IANA bootstrap download before
 *  giving up and going straight to the aggregator. Same budget arithmetic as
 *  RDAP_HEDGE_DELAY_MS: at 700ms inside a 900ms budget there was no time left
 *  to ask anyone afterwards. Correctness is unchanged — an unresolved bootstrap
 *  already falls through to the aggregator-only path. */
const RDAP_BOOTSTRAP_WAIT_MS = 250;


/**
 * Combine an optional caller signal with a per-probe timeout so a losing
 * hedged request is cancelled the moment a decisive answer wins the race.
 */
function probeSignal(timeoutMs: number, parent?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

const sleep = (ms: number) =>
  new Promise<void>((res) => {
    const id = setTimeout(res, ms);
    Deno.unrefTimer?.(id);
  });

async function dohProbe(endpoint: string, domain: string, timeoutMs: number, signal?: AbortSignal): Promise<DnsState> {
  try {
    const responses = await Promise.all(
      ["A", "NS"].map((t) =>
        fetch(`${endpoint}?name=${encodeURIComponent(domain)}&type=${t}`, {
          headers: { Accept: "application/dns-json" },
          signal: probeSignal(timeoutMs, signal),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      )
    );
    let hasRecords = false;
    let nxdomain = false;
    for (const data of responses) {
      if (!data) continue;
      if (provesDelegation(domain, data.Answer)) hasRecords = true;
      // Status 3 = NXDOMAIN
      if (data.Status === 3) nxdomain = true;
    }
    // Records take precedence: a domain can have NS records but no A record.
    if (hasRecords) return "has_records";
    // Only call it "no records" if at least one resolver explicitly answered
    // NXDOMAIN. Anything else a resolver may hand back — SERVFAIL (Status 2,
    // broken authoritative NS or bogus DNSSEC), REFUSED, or NOERROR with an
    // empty Answer for both A and NS — is absence of evidence, not evidence of
    // absence, and a registered name hits every one of those. Returning
    // "no_records" there paired an RDAP 404 into a false available:true.
    // An unregistered name gets a real NXDOMAIN from the TLD's servers, so the
    // ordinary free-name path is unaffected.
    if (nxdomain) return "no_records";
    return "error";
  } catch {
    return "error";
  }
}

async function checkDnsDoH(domain: string, signal?: AbortSignal): Promise<DnsState> {
  // Own controller: once one resolver answers decisively the other fetch is
  // cancelled instead of holding the isolate open for its full timeout.
  const ctl = new AbortController();
  const sig = signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal;

  // Primary fires immediately; every other resolver is staggered by
  // DOH_HEDGE_DELAY_MS so the common (fast primary) case costs nothing extra.
  const probes = DOH_ENDPOINTS.map((endpoint, i) =>
    i === 0
      ? dohProbe(endpoint, domain, 2000, sig)
      : sleep(DOH_HEDGE_DELAY_MS).then(() => dohProbe(endpoint, domain, 2000, sig))
  );

  const decisive = (p: Promise<DnsState>) =>
    p.then((s) => (s === "error" ? PENDING_FOREVER<DnsState>() : s));

  try {
    return await Promise.race([
      // First decisive (non-error) answer wins — an "error" from one resolver
      // can never beat a real answer from another.
      ...probes.map(decisive),
      // All resolvers errored (or all settled as errors): fall back to the
      // first non-error state if any, else "error".
      Promise.all(probes).then((states) => states.find((s) => s !== "error") ?? "error"),
    ]);

  } finally {
    ctl.abort();
  }
}




// ---------------------------------------------------------------------------
// Aftermarket / parked-domain detection (NS-based).
//
// When a domain is registered (taken) we additionally check whether its
// nameservers belong to a known marketplace / parking provider. If yes, the
// domain is almost certainly listed for resale and we surface a direct
// listing link instead of just saying "Taken".
//
// Only nameservers that exist to park or sell belong here. A registrar's
// DEFAULT nameservers say where a name was bought, nothing more: until
// 2026-12-23 `dnsowl.com` (NameSilo) and `spaceship.net` (Spaceship) were on
// the list, and names running a live site and mail were labelled "for sale".
// ---------------------------------------------------------------------------
interface AftermarketHit {
  marketplace: string;
  buildUrl: (domain: string) => string;
}

const AFTERMARKET_NS_PATTERNS: Array<[RegExp, AftermarketHit]> = [
  [/(^|\.)sedoparking\.com$/i,    { marketplace: "Sedo",         buildUrl: (d) => `https://sedo.com/search/?keyword=${encodeURIComponent(d)}&language=us` }],
  [/(^|\.)dan\.com$/i,            { marketplace: "Dan.com",      buildUrl: (d) => `https://dan.com/buy-domain/${d}` }],
  [/(^|\.)afternic\.com$/i,       { marketplace: "Afternic",  buildUrl: (d) => `https://www.afternic.com/domain/${d}` }],
  [/(^|\.)hugedomains\.com$/i,    { marketplace: "HugeDomains",  buildUrl: (d) => `https://www.hugedomains.com/domain_profile.aspx?d=${d.split(".").slice(0, -1).join(".")}&e=${d.split(".").pop()}` }],
  [/(^|\.)domainmarket\.com$/i,   { marketplace: "DomainMarket", buildUrl: (d) => `https://www.domainmarket.com/buynow/${d}` }],
  [/(^|\.)uniregistrymarket\.link$/i, { marketplace: "Uniregistry", buildUrl: (d) => `https://uniregistry.com/market/domain/${d}` }],
  [/(^|\.)(atom|squadhelp)\.com$/i, { marketplace: "Atom.com",   buildUrl: (d) => `https://www.atom.com/name/${d.split(".")[0]}` }],
  [/(^|\.)(bodis|parkingcrew|above|saw|namebright|fabulous|voodoo|undeveloped|parklogic)\.(com|net|link)$/i, { marketplace: "Aftermarket", buildUrl: (d) => `https://www.afternic.com/domain/${d}` }],
];

export function classifyAftermarket(nsHosts: string[]): AftermarketHit | null {
  for (const raw of nsHosts) {
    const host = raw.replace(/\.$/, "").toLowerCase();
    for (const [re, hit] of AFTERMARKET_NS_PATTERNS) {
      if (re.test(host)) return hit;
    }
  }
  return null;
}

async function fetchNsRecords(domain: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=NS`, {
      headers: { Accept: "application/dns-json" },
      signal: probeSignal(2000, signal),
    });
    if (!r.ok) return [];
    const data = await r.json();
    if (!Array.isArray(data?.Answer)) return [];
    return data.Answer
      .map((a: { data?: string }) => String(a?.data ?? "").replace(/\.$/, "").toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function detectAftermarket(
  domain: string
): Promise<{ marketplace: string; listingUrl: string } | null> {
  const ns = await fetchNsRecords(domain);
  const hit = classifyAftermarket(ns);
  if (!hit) return null;
  return { marketplace: hit.marketplace, listingUrl: hit.buildUrl(domain) };
}


// ---------------------------------------------------------------------------
// RDAP — authoritative for "registered yes/no" but no pricing.
//
// P0.1: Resolve TLD → official RDAP server via IANA bootstrap file
// (https://data.iana.org/rdap/dns.json). This is the authoritative mapping
// every registry publishes, and is far more reliable than the public
// rdap.org aggregator (which 5xx / times out for many ccTLDs and newer
// gTLDs like .io, .ai, .co, .gg).
//
// Strategy:
//   1. Try the IANA-mapped RDAP server for the TLD (with one alternate).
//   2. Fall back to rdap.org if no mapping or all mapped servers fail.
// ---------------------------------------------------------------------------
type RdapState = "available" | "taken" | "unknown";

// Module-level cache for the IANA RDAP bootstrap file (TTL: 24h).
interface RdapBootstrap {
  services: Array<[string[], string[]]>; // [tlds, rdapBaseUrls]
}
let rdapBootstrapCache: { map: Map<string, string[]>; expiresAt: number } | null = null;

export async function loadRdapBootstrap(): Promise<Map<string, string[]>> {
  const now = Date.now();
  if (rdapBootstrapCache && rdapBootstrapCache.expiresAt > now) {
    return rdapBootstrapCache.map;
  }
  try {
    const resp = await fetch("https://data.iana.org/rdap/dns.json", {
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      await resp.text().catch(() => {});
      throw new Error(`IANA bootstrap HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as RdapBootstrap;
    const map = new Map<string, string[]>();
    for (const entry of data.services ?? []) {
      const [tlds, bases] = entry;
      const cleanBases = bases.map((b) => b.replace(/\/+$/, ""));
      for (const tld of tlds) {
        map.set(tld.toLowerCase(), cleanBases);
      }
    }
    rdapBootstrapCache = { map, expiresAt: now + 24 * 60 * 60 * 1000 };
    console.log(`rdap bootstrap loaded: ${map.size} TLDs mapped`);
    return map;
  } catch (e) {
    console.warn(`rdap bootstrap load failed: ${e instanceof Error ? e.message : String(e)}`);
    // Cache an empty map for 5 min to avoid hammering on failures.
    const empty = new Map<string, string[]>();
    rdapBootstrapCache = { map: empty, expiresAt: now + 5 * 60 * 1000 };
    return empty;
  }
}

/** RDAP query result plus the registration year parsed off the SAME response
 *  body we already download for taken names (previously discarded). */
// `throttled`: the registry answered 429/503 — it refused to talk to US, which
// says nothing about the name. Kept apart from a plain "unknown" so the probe
// can back off and retry instead of hammering a registry that is already
// rate-limiting our egress IP (measured 2026-09-16: rdap.gmoregistry.net, the
// .shop registry, starts answering 429 in ~90 ms after 3-4 requests from one IP
// and recovers after ~5 s of quiet — that is what made 82 % of .shop verdicts
// fall through to the PAID third signal).
// `reserved`: the registry answered 404 and said in the body that it holds the
// name back — not registered, and not registerable. It travels as `taken`,
// the same reading the third signal's `reserved` token gets.
// `refused`: the 404 body says the name cannot be registered for a reason we do
// not recognise. The state stays `unknown` (it proves neither verdict), but the
// answer is decisive — nothing weaker may turn it into "available".
type RdapAnswer = { state: RdapState; sinceYear?: number; throttled?: boolean; reserved?: boolean; refused?: boolean };

/** Extract the registration YEAR from an RDAP response body. Mirrors the
 *  `domain-age` function's event parsing and the MCP's `yearFromIso` guard
 *  (year > 1990) so the inline value equals what a `/age` fallback would give. */
function rdapRegistrationYear(data: unknown): number | undefined {
  const events = (data as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return undefined;
  for (const e of events) {
    const ev = e as { eventAction?: string; eventDate?: string };
    if (ev?.eventAction === "registration" && typeof ev.eventDate === "string") {
      const y = Number(ev.eventDate.slice(0, 4));
      return Number.isFinite(y) && y > 1990 ? y : undefined;
    }
  }
  return undefined;
}

async function rdapQueryOnce(url: string, timeoutMs: number, signal?: AbortSignal): Promise<RdapAnswer> {
  try {
    const resp = await fetch(url, { signal: probeSignal(timeoutMs, signal) });
    if (resp.status === 404) {
      // A 404 is not always "nobody holds this name": the registry may say in
      // the body that it is reserved. The body was already being downloaded.
      const meaning = interpretRdap404(await resp.text().catch(() => ""));
      if (meaning === "reserved") return { state: "taken", reserved: true };
      if (meaning === "not_registerable") return { state: "unknown", refused: true };
      return { state: "available" };
    }
    if (resp.ok) {
      // Parse the registration year off the body we already fetched — the
      // registry hands it over for free; discarding it forced a separate /age hop.
      const data = await resp.json().catch(() => null);
      return { state: "taken", sinceYear: rdapRegistrationYear(data) };
    }
    await resp.text().catch(() => {});
    // 429/503 is the registry refusing us, not an answer about the name.
    return resp.status === 429 || resp.status === 503
      ? { state: "unknown", throttled: true }
      : { state: "unknown" };
  } catch {
    return { state: "unknown" };
  }
}

// Prewarm the bootstrap as soon as the isolate boots so the first user request
// doesn't pay the IANA download latency.
// Lazily started on the first request (not at module load, which would leak an
// in-flight fetch into the test runner) and reused by every later call.
let rdapBootstrapPrewarm: Promise<Map<string, string[]>> | null = null;
export function warmRdapBootstrap(): Promise<Map<string, string[]>> {
  if (!rdapBootstrapPrewarm) {
    rdapBootstrapPrewarm = loadRdapBootstrap().catch(() => new Map<string, string[]>());
  }
  return rdapBootstrapPrewarm;
}

// Hardcoded RDAP endpoints for the top TLDs (≈95% of every real search).
// These never change in practice, so for popular zones we skip the IANA
// bootstrap wait entirely and hit the registry on the very first millisecond.
// Verified against https://data.iana.org/rdap/dns.json — every entry below was
// live-tested (HTTP 200/404, no redirects). Zones missing from the IANA
// bootstrap (.io, .co, .me, .us) intentionally keep the aggregator path.
export const FAST_RDAP: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1",
  net: "https://rdap.verisign.com/net/v1",
  org: "https://rdap.publicinterestregistry.org/rdap",
  info: "https://rdap.identitydigital.services/rdap",
  biz: "https://rdap.nic.biz",
  ai: "https://rdap.identitydigital.services/rdap",
  app: "https://pubapi.registry.google/rdap",
  dev: "https://pubapi.registry.google/rdap",
  page: "https://pubapi.registry.google/rdap",
  new: "https://pubapi.registry.google/rdap",
  tech: "https://rdap.radix.host/rdap",
  digital: "https://rdap.identitydigital.services/rdap",
  cloud: "https://rdap.registry.cloud/rdap",
  software: "https://rdap.identitydigital.services/rdap",
  systems: "https://rdap.identitydigital.services/rdap",
  agency: "https://rdap.identitydigital.services/rdap",
  company: "https://rdap.identitydigital.services/rdap",
  ventures: "https://rdap.identitydigital.services/rdap",
  capital: "https://rdap.identitydigital.services/rdap",
  inc: "https://rdap.centralnic.com/inc",
  design: "https://rdap.nic.design",
  studio: "https://rdap.identitydigital.services/rdap",
  art: "https://rdap.centralnic.com/art",
  media: "https://rdap.identitydigital.services/rdap",
  xyz: "https://rdap.centralnic.com/xyz",
  cc: "https://tld-rdap.verisign.com/cc/v1",
  tv: "https://rdap.nic.tv",
  shop: "https://rdap.gmoregistry.net/rdap",
  store: "https://rdap.radix.host/rdap",
  market: "https://rdap.identitydigital.services/rdap",
  buy: "https://rdap.nominet.uk/buy",
  community: "https://rdap.identitydigital.services/rdap",
  social: "https://rdap.identitydigital.services/rdap",
  club: "https://rdap.nic.club",
  group: "https://rdap.identitydigital.services/rdap",
  finance: "https://rdap.identitydigital.services/rdap",
  money: "https://rdap.identitydigital.services/rdap",
  fund: "https://rdap.identitydigital.services/rdap",
  life: "https://rdap.identitydigital.services/rdap",
  live: "https://rdap.identitydigital.services/rdap",
  world: "https://rdap.identitydigital.services/rdap",
  site: "https://rdap.radix.host/rdap",
  online: "https://rdap.radix.host/rdap",
  space: "https://rdap.radix.host/rdap",
  pro: "https://rdap.identitydigital.services/rdap",
  one: "https://rdap.nic.one",
  wtf: "https://rdap.identitydigital.services/rdap",
  lol: "https://rdap.centralnic.com/lol",
  solutions: "https://rdap.identitydigital.services/rdap",
  works: "https://rdap.identitydigital.services/rdap",
  land: "https://rdap.identitydigital.services/rdap",
  top: "https://rdap.zdnsgtld.com/top",
  vip: "https://rdap.nic.vip",
  icu: "https://rdap.centralnic.com/icu",
  // Not published in the IANA bootstrap, but verified live (registered → 200,
  // unregistered → 404). Kept in a documented exception list, see the test.
  io: "https://rdap.identitydigital.services/rdap",
  us: "https://rdap.nic.us",
};

/** FAST_RDAP entries deliberately absent from the IANA bootstrap file. */
export const FAST_RDAP_EXCEPTIONS = new Set(["io", "us"]);

/**
 * TLDs where the public rdap.org aggregator answers 404 even for *registered*
 * names (.co, .me have no working public RDAP). A 404 from the aggregator on
 * these zones must never be read as "available".
 */
export const AGGREGATOR_UNRELIABLE_TLDS = new Set(["co", "me"]);

/**
 * May a 404 from the public aggregator be read as "this name is not registered"?
 *
 * ONLY when the aggregator can actually route the zone. `rdap.org` resolves a
 * TLD through the IANA bootstrap; for a zone that is not in that file it answers
 * 404 to EVERY name, registered or not. Verified live 2026-08-15: `github.io`,
 * `vercel.io`, `gaming.gg`, `google.so` and `verisign.us` — all registered — each
 * returned 404, while `facebook.com` returned a 302 to the registry.
 *
 * That is why FAST_RDAP_EXCEPTIONS matters here: `io` and `us` have a hand-written
 * registry endpoint precisely BECAUSE they are absent from the bootstrap, so the
 * aggregator cannot speak for them either. Reading its 404 as "free" there sold
 * registered names.
 *
 * `bootstrapBaseCount` is how many registry endpoints the bootstrap yielded for
 * this zone. Zero means either "no RDAP for this TLD" or "bootstrap not warm yet";
 * both are absence of evidence, so both fail closed.
 */
export function trustsAggregator404(tld: string, bootstrapBaseCount: number): boolean {
  const routableByAggregator = FAST_RDAP[tld]
    ? !FAST_RDAP_EXCEPTIONS.has(tld)
    : bootstrapBaseCount > 0;
  return routableByAggregator && !AGGREGATOR_UNRELIABLE_TLDS.has(tld);
}

// Per-registry-host back-off. A registry that just answered 429 will answer 429
// again for a few seconds, so every further name in that zone is wasted load on
// a host we have annoyed — and it keeps the window open. Measured recovery for
// the .shop registry: ~5 s of quiet.
const RDAP_THROTTLE_COOLDOWN_MS = 5_000;
/** How long to wait before the one retry a throttled registry gets. */
const RDAP_THROTTLE_RETRY_MS = 1_500;
const registryCooldownUntil = new Map<string, number>();

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}

async function checkRdap(domain: string, signal?: AbortSignal, deadlineAt?: number): Promise<RdapAnswer> {
  const tld = domain.split(".").pop()?.toLowerCase() ?? "";

  // Fast lane: popular TLD → known registry endpoint, zero lookup latency.
  const fast = FAST_RDAP[tld];
  let bases: string[];
  if (fast) {
    bases = [fast];
    // Keep the bootstrap warming in the background for the long-tail zones.
    warmRdapBootstrap();
  } else {
    // Never block on the bootstrap for more than RDAP_BOOTSTRAP_WAIT_MS — if it
    // isn't warm yet we go straight to the public aggregator instead of stalling
    // the whole batch past the caller's budget.
    const bootstrap = await Promise.race([
      warmRdapBootstrap(),
      new Promise<Map<string, string[]>>((res) => {
        const id = setTimeout(() => res(new Map()), RDAP_BOOTSTRAP_WAIT_MS);
        Deno.unrefTimer?.(id);
      }),
    ]);
    bases = (bootstrap.get(tld) ?? []).slice(0, 2);
  }

  // Query the registry endpoint(s) and hedge with the public aggregator after
  // RDAP_HEDGE_DELAY_MS instead of waiting out a full 3s timeout before falling back.
  // A registry that says "this name cannot be registered" has answered, even
  // though the state is `unknown`: it ends the race so a later 404 from another
  // endpoint cannot be read as "free".
  const decisive = (p: Promise<RdapAnswer>) =>
    p.then((a) => (a.state === "unknown" && !a.refused ? PENDING_FOREVER<RdapAnswer>() : a));

  // Cancel the losing RDAP probes as soon as one is decisive.
  const ctl = new AbortController();
  const sig = signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal;

  // Skip a registry we know is currently refusing us: its answer would be a 429
  // either way, and not asking is what lets the window close.
  const now = Date.now();
  const probes = bases
    .filter((base) => (registryCooldownUntil.get(hostOf(base)) ?? 0) <= now)
    .map((base) => rdapQueryOnce(`${base}/domain/${domain}`, 3000, sig));

  // On zones the aggregator cannot route, it may only *confirm* a registration —
  // its 404s are downgraded to "unknown". See trustsAggregator404.
  const trustAggregator404 = trustsAggregator404(tld, bases.length);
  const aggregator = sleep(probes.length ? RDAP_HEDGE_DELAY_MS : 0)
    .then(() => rdapQueryOnce(`https://rdap.org/domain/${domain}`, 3000, sig))
    .then((a) => (a.state === "available" && !trustAggregator404 ? { state: "unknown" as RdapState } : a));

  const all = [...probes, aggregator];

  try {
    const answer = await Promise.race([
      ...all.map(decisive),
      Promise.all(all).then((answers) =>
        // A registration found anywhere wins; then a registry's refusal; only
        // then a plain "not registered".
        answers.find((a) => a.state === "taken") ??
        answers.find((a) => a.refused) ??
        answers.find((a) => a.state !== "unknown") ??
        ({ state: "unknown" as RdapState, throttled: answers.some((a) => a.throttled) })
      ),
    ]);
    if (!answer.throttled) return answer;

    // The registry rate-limited us. Back it off for everyone else, then — if the
    // caller still has room — give this one name a single retry, because a
    // throttled probe is exactly what used to fall through to the paid signal.
    for (const base of bases) registryCooldownUntil.set(hostOf(base), Date.now() + RDAP_THROTTLE_COOLDOWN_MS);
    console.warn(`rdap throttled by ${bases.map(hostOf).join(",") || "aggregator"} (${tld}) — backing off ${RDAP_THROTTLE_COOLDOWN_MS}ms`);
    if (bases.length === 0 || deadlineAt == null || deadlineAt - Date.now() < RDAP_THROTTLE_RETRY_MS + 1500) return answer;

    await sleep(RDAP_THROTTLE_RETRY_MS);
    if (signal?.aborted) return answer;
    const retry = await rdapQueryOnce(`${bases[0]}/domain/${domain}`, 3000, signal);
    if (retry.state !== "unknown") registryCooldownUntil.delete(hostOf(bases[0]));
    return retry;
  } finally {
    ctl.abort();
  }
}




// GoDaddy removed: production API requires 50+ domains on account or Reseller status.


// ---------------------------------------------------------------------------
// Porkbun — authoritative for premium / aftermarket pricing.
// Endpoint: POST /api/json/v3/domain/checkDomain/{domain}
// Returns: { status, response: { avail: "yes"|"no", price, regularPrice, premium: "yes"|"no", additional?: { renewal } } }
// ---------------------------------------------------------------------------
interface PorkbunResult {
  available: boolean;
  premium: boolean;
  price?: number;
  regularPrice?: number;
  renewPrice?: number;
}


export { registrarMoney };

/** `additional.renewal` is documented as an object ({type, price, regularPrice}) but has also been
 *  seen as a bare number; read both, and nothing else. A missing/unusable quote → undefined. */
export function porkbunRenewalPrice(renewal: unknown): number | undefined {
  const raw =
    typeof renewal === "object" && renewal !== null
      ? ((renewal as { price?: unknown; regularPrice?: unknown }).price ?? (renewal as { regularPrice?: unknown }).regularPrice)
      : renewal;
  const n = registrarMoney(raw);
  return n != null && n > 0 ? n : undefined;
}

/** How a registrar call reports that it was told to slow down. */
interface RegistrarCallOpts {
  /** The registrar answered 429; `ms` is how long it asked us to wait. */
  onThrottle?: (ms: number) => void;
}

/** The registrar's 429 is the account's real limit, so it is always visible:
 *  one machine-readable error line, the same for every caller. No name, no key. */
function reportRegistrarThrottle(resp: Response, opts: RegistrarCallOpts): void {
  const header = resp.headers.get("retry-after");
  const seconds = header != null && /^\d+$/.test(header.trim()) ? Number(header.trim()) : null;
  console.error(JSON.stringify({ src: "porkbun", status: 429, retryAfter: seconds }));
  opts.onThrottle?.(retryAfterMs(header));
}

async function checkPorkbun(domain: string, apiKey: string, secretKey: string, opts: RegistrarCallOpts = {}): Promise<PorkbunResult | null> {
  try {
    const resp = await fetch(
      `https://api.porkbun.com/api/json/v3/domain/checkDomain/${encodeURIComponent(domain)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apikey: apiKey, secretapikey: secretKey }),
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      if (resp.status === 429) reportRegistrarThrottle(resp, opts);
      else console.warn(`porkbun HTTP ${resp.status} for ${domain}: ${txt.slice(0, 200)}`);
      return null;
    }
    const data = await resp.json();
    if (data?.status !== "SUCCESS" || !data.response) {
      console.warn(`porkbun non-success for ${domain}: ${JSON.stringify(data).slice(0, 200)}`);
      return null;
    }
    const r = data.response;
    const price = registrarMoney(r.price);
    const regular = registrarMoney(r.regularPrice);
    const renewal = porkbunRenewalPrice(r.additional?.renewal);
    return {
      available: r.avail === "yes",
      premium: r.premium === "yes",
      price,
      regularPrice: regular,
      renewPrice: renewal,
    };
  } catch (e) {
    console.warn(`porkbun error for ${domain}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/**
 * Up to 25 names in one call. `unresolved` is Porkbun's own word for "the
 * registry did not answer" and is explicitly NOT a statement of availability —
 * those names keep whatever verdict they already had.
 */
async function checkPorkbunBulk(
  domains: string[],
  apiKey: string,
  secretKey: string,
  opts: RegistrarCallOpts = {},
): Promise<Map<string, PorkbunResult>> {
  const out = new Map<string, PorkbunResult>();
  if (domains.length === 0) return out;
  try {
    const resp = await fetch("https://api.porkbun.com/api/json/v3/domain/checkDomain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apikey: apiKey, secretapikey: secretKey, domains: domains.slice(0, PORKBUN_BULK_MAX) }),
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      if (resp.status === 429) reportRegistrarThrottle(resp, opts);
      else console.warn(`porkbun bulk HTTP ${resp.status}: ${txt.slice(0, 200)}`);
      return out;
    }
    const data = await resp.json();
    if (data?.status !== "SUCCESS" || !data.domains) {
      console.warn(`porkbun bulk non-success: ${JSON.stringify(data).slice(0, 200)}`);
      return out;
    }
    for (const [name, raw] of Object.entries(data.domains as Record<string, Record<string, unknown>>)) {
      const price = registrarMoney(raw?.price);
      const regular = registrarMoney(raw?.regularPrice);
      out.set(name.toLowerCase(), {
        available: raw?.avail === "yes",
        premium: raw?.premium === "yes",
        price,
        regularPrice: regular,
        renewPrice: porkbunRenewalPrice((raw?.additional as { renewal?: unknown } | undefined)?.renewal),
      });
    }
    const unresolved = Array.isArray(data.unresolved) ? data.unresolved.length : 0;
    if (unresolved > 0) console.log(`porkbun bulk: ${out.size} answered, ${unresolved} unresolved (kept as-is)`);
  } catch (e) {
    console.warn(`porkbun bulk error: ${e instanceof Error ? e.message : String(e)}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Porkbun public pricing catalog — no auth, no rate limit.
// POST https://api.porkbun.com/api/json/v3/pricing/get
//   → { status:"SUCCESS", pricing: { com: { registration, renewal, transfer } } }
// Gives us a standard registration price for EVERY available domain, instead of
// relying on the 1-call-per-10s authenticated checkDomain endpoint.
// Cached at module scope for 12h.
// ---------------------------------------------------------------------------
interface TldPrice { registration?: number; renewal?: number }
let pricingCache: { map: Map<string, TldPrice>; expiresAt: number } | null = null;

/**
 * Non-blocking accessor: returns whatever pricing we already have and refreshes
 * in the background. The catalog is ~80KB and can take >15s on a cold isolate,
 * so we never make a user request wait for it.
 */
let pricingInflight: Promise<Map<string, TldPrice>> | null = null;
export function getTldPricing(): Map<string, TldPrice> {
  const fresh = pricingCache && pricingCache.expiresAt > Date.now();
  if (!fresh && !pricingInflight) {
    pricingInflight = loadTldPricing().finally(() => {
      pricingInflight = null;
    });
    // Keep the isolate alive until the catalog finishes downloading.
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    rt?.waitUntil?.(pricingInflight.catch(() => {}));
  }
  return pricingCache?.map ?? new Map();
}

/** Fire-and-forget prewarm: kick the catalog load into the background if it's
 *  cold, never awaited. Called once at the top of checkDomains so the catalog is
 *  usually warm before enrichment WITHOUT ever sitting on the request path. */
export function warmTldPricing(): void {
  const fresh = pricingCache && pricingCache.expiresAt > Date.now();
  if (fresh || pricingInflight) return;
  pricingInflight = loadTldPricing().finally(() => {
    pricingInflight = null;
  });
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  rt?.waitUntil?.(pricingInflight.catch(() => {}));
}

/** Warm-only accessor: returns whatever pricing is already cached (possibly
 *  empty) and triggers a background refresh if cold — but NEVER awaits it. The
 *  availability path uses this so a cold catalog yields price-less available rows
 *  (TTL-clamped to 600s, so they re-price on a warmer isolate) instead of stalling
 *  the whole search for the 4–14s catalog download. */
export function getWarmTldPricingOnly(): Map<string, TldPrice> {
  warmTldPricing();
  return pricingCache?.map ?? new Map();
}

// The catalog is ~260 KB and the registrar takes 9–14 s to serve it (measured
// 2026-11-21: 8.6 s in one request, 12–13 s through this loader). It is only
// ever loaded in the background — no request awaits it — so every attempt gets
// the same realistic budget. The first attempt used to be capped at 4 s, from
// the time the load could sit on a request path; it timed out every time and
// cost each cold isolate four more seconds without a catalog.
const PRICING_TIMEOUT_MS = 20000;
const PRICING_ATTEMPTS = 3;

export async function loadTldPricing(): Promise<Map<string, TldPrice>> {
  const now = Date.now();
  if (pricingCache && pricingCache.expiresAt > now) return pricingCache.map;

  let lastError = "unknown";
  for (let attempt = 1; attempt <= PRICING_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch("https://api.porkbun.com/api/json/v3/pricing/get", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(PRICING_TIMEOUT_MS),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (data?.status !== "SUCCESS" || !data.pricing) throw new Error("non-success");
      const map = new Map<string, TldPrice>();
      for (const [tld, v] of Object.entries(data.pricing as Record<string, Record<string, string>>)) {
        // Same writer, same thousands separator: `.inc` renews at "2,060.25" in the
        // catalog (read 2026-11-21) and used to load as "no renewal price".
        map.set(tld.toLowerCase(), {
          registration: registrarMoney(v?.registration),
          renewal: registrarMoney(v?.renewal),
        });
      }
      pricingCache = { map, expiresAt: Date.now() + 12 * 60 * 60 * 1000 };
      console.log(`porkbun pricing catalog loaded: ${map.size} TLDs (attempt ${attempt})`);
      return map;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      console.warn(`porkbun pricing catalog attempt ${attempt} failed: ${lastError}`);
    }
  }

  const empty = new Map<string, TldPrice>();
  pricingCache = { map: empty, expiresAt: Date.now() + 5 * 60 * 1000 };
  return empty;
}


// ---------------------------------------------------------------------------
// Third signal — Fastly Domain Research API (Domainr joined Fastly; the data
// source is unchanged, which is why `checkedVia` stays "domainr").
// Status endpoint takes a SINGLE domain per request (no comma batching), so we
// fan out with pMap. Statuses (space-separated token string per domain):
//   inactive / unregistered   → available for standard registration
//   active / parked           → taken
//   marketed / priced / premium → aftermarket / registry-premium tier
//   suffix                    → not registerable (it's a TLD itself)
// A bare `undelegated` is a best-effort answer (registry backend timed out) and
// is NOT treated as free — see availability-rules.ts.
// Docs: https://www.fastly.com/documentation/reference/api/domain-management/domain-research/
// ---------------------------------------------------------------------------

// Circuit breaker: if Fastly answers 401/403 (token invalid / Domain Research
// product not enabled) stop calling it for 5 minutes instead of burning a
// round-trip on every request. A 429 (quota) triggers a temporary cooldown.
let domainrDisabledReason: string | null = null;
let domainrDisabledUntil = 0;
let domainrCooldownUntil = 0;

// `deadlineAt` is an ABSOLUTE epoch-ms deadline for the whole request, not a
// relative window: Fastly gets only whatever genuinely remains after Pass-1
// (RDAP/DNS). A slow registry pass therefore shrinks — or entirely skips — the
// Fastly window instead of stacking on top of it and blowing the caller's race.
// `sent` (optional) collects the names a request was actually ISSUED for — what
// Fastly bills. It is deliberately not `domains.length`: the circuit breaker and
// the deadline can skip most of a batch, and the daily spend counter must not
// charge us for calls that never left.
async function checkDomainrBatch(domains: string[], apiKey: string, deadlineAt: number, sent?: string[]): Promise<Map<string, DomainrStatusEntry> | null> {
  if (domains.length === 0) return new Map();
  if (Date.now() < domainrDisabledUntil) return null;
  if (Date.now() < domainrCooldownUntil) return null;

  const out = new Map<string, DomainrStatusEntry>();

  await pMap(domains, 8, async (domain) => {
    // Breaker check before every request so the fan-out stops issuing calls as
    // soon as the first 401/403/429 trips it.
    if (Date.now() < domainrDisabledUntil || Date.now() < domainrCooldownUntil) return;
    // Deadline-aware: never start a call that cannot plausibly finish in time.
    const remaining = deadlineAt - Date.now();
    if (remaining < 150) return;
    sent?.push(domain);
    try {
      const url = `https://api.fastly.com/domain-management/v1/tools/status?domain=${encodeURIComponent(domain)}`;
      const resp = await fetch(url, {
        headers: { "Fastly-Key": apiKey, "Accept": "application/json" },
        signal: AbortSignal.timeout(Math.min(remaining, 6000)),
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        if (resp.status === 401 || resp.status === 403) {
          domainrDisabledReason = `HTTP ${resp.status}: ${txt.slice(0, 120)}`;
          domainrDisabledUntil = Date.now() + 5 * 60 * 1000;
          console.error(
            `domainr (fastly) disabled for 5 min — ${domainrDisabledReason}. Check the FASTLY_API_TOKEN and confirm the Domain Research API product is enabled on the Fastly account (disabled by default).`,
          );
        } else if (resp.status === 429) {
          domainrCooldownUntil = Date.now() + 60_000;
          console.warn("domainr (fastly) 429 — cooling down for 60s, RDAP/DNS results stand");
        } else {
          console.warn(`domainr (fastly) HTTP ${resp.status}: ${txt.slice(0, 200)}`);
        }
        return;
      }

      const entry = await resp.json() as DomainrStatusEntry | null;
      if (entry?.domain) out.set(entry.domain.toLowerCase(), entry);
    } catch (e) {
      console.warn(`domainr (fastly) error for ${domain}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  return out.size > 0 ? out : null;
}

// Domainr status tokens are a SET ordered by increasing precedence. The docs say
// the right-most token is the most important, but in practice the tokens fall into
// three buckets:
//   • FREE:    inactive | unregistered                 → available for registration
//     (bare `undelegated` is absence-of-evidence, NOT free — see availability-rules.ts)
//   • PREMIUM: premium                                  → available, registry-premium price
//   • TAKEN:   active | parked | claimed | reserved | dpml | pending | disallowed |
//              invalid | suffix | tld | zone | deleting | expiring
//   • AFTERMARKET: marketed | priced | transferable    → taken, listed for resale
//
// The old implementation treated priced/transferable as premium/free, which wrongly
// marked aftermarket domains as available. Per the docs, priced/transferable are
// explicitly aftermarket (for-sale) statuses.
export type { DomainrVerdict } from "./availability-rules.ts";
export { interpretDomainr };


// Concurrency limiter (no extra deps).
async function pMap<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export { isValidDomain };


// Tiered cache TTL (P4).
//
// The tier depends on the VERDICT as well as the source. "Taken" and "available"
// decay at completely different rates:
//
//   • TAKEN is a stable fact. A registration cannot lapse without a 30-75 day
//     expiry + redemption cycle, so which probe proved it is irrelevant to how
//     long it stays true. Keying this on the source alone put 97.7% of taken
//     names in the `dns` bucket at 30 minutes — measured against production,
//     that bucket also had by far the highest re-check rate (19.0%, vs 7.4%
//     rdap / 3.7% domainr), i.e. we were throwing away the one answer that was
//     both cheapest to keep and most often asked for again.
//
//   • AVAILABLE is the volatile one — someone can register the name at any
//     moment and a stale "available" sells a domain that is already gone.
//     Its tiers are deliberately left as they were: re-checking 18 names that
//     had been cached as available for 5-8 days found 0 that had since been
//     taken, so there was no measured staleness to buy by shortening them.
//     (Small sample: that bounds the 5-8 day staleness rate at roughly 17%, it
//     does not prove it is zero. Revisit if a stale-price complaint ever lands.)
function ttlSecondsFor(checkedVia: string, uncertain: boolean, available: boolean): number {
  if (uncertain) return 0; // never cache uncertain results
  if (!available) return 24 * 60 * 60; // taken — stable regardless of source
  switch (checkedVia) {
    case "porkbun": return 24 * 60 * 60;             // 24h — authoritative pricing
    case "domainr": return 24 * 60 * 60;             // 24h — authoritative status
    case "whois": return 6 * 60 * 60;                // 6h — registry port 43, same bar as rdap
    case "godaddy_definitive": return 24 * 60 * 60; // 24h
    case "rdap": return 6 * 60 * 60;                 // 6h
    case "dns": return 30 * 60;                      // 30m
    default: return 0;
  }
}

// ---------------------------------------------------------------------------
// L1 hot cache — per-isolate, in memory. A repeated search (user retypes, tweaks
// a filter, or another visitor hits the same warm isolate) skips both the DB
// round-trip and every network probe.
// ---------------------------------------------------------------------------
const HOT_CACHE_TTL_MS = 10 * 60 * 1000;
const HOT_CACHE_MAX = 5000;
const hotCache = new Map<string, { result: DomainCheckResult; expiresAt: number }>();
function pruneHotCache(): void {
  if (hotCache.size < HOT_CACHE_MAX) return;
  const now = Date.now();
  for (const [k, v] of hotCache) if (v.expiresAt <= now) hotCache.delete(k);
  // Still oversized → drop least-recently-used (front of the Map).
  while (hotCache.size > HOT_CACHE_MAX) hotCache.delete(hotCache.keys().next().value as string);
}

// ---------------------------------------------------------------------------

// Resolve a single domain using RDAP + DNS only. GoDaddy is intentionally
// removed from the verification chain — production API access requires
// 50+ domains on the account or Reseller status, which we don't have.
//
// Speed: both probes start in parallel and whichever proves "taken" first wins
// immediately — we don't wait for the slower one just to confirm a negative.
// ---------------------------------------------------------------------------
const PENDING_FOREVER = <T,>(): Promise<T> => new Promise<T>(() => {});

async function resolveDomain(domain: string, deadlineAt?: number): Promise<DomainCheckResult> {
  const likelyPremium = isLikelyPremium(domain);
  // One controller per domain: the moment a decisive answer wins, every
  // still-running DNS/RDAP probe for this domain is cancelled. An aborted
  // probe is caught inside its own helper and simply reads as "lost".
  const ctl = new AbortController();
  const dnsP = checkDnsDoH(domain, ctl.signal);
  const rdapP = checkRdap(domain, ctl.signal, deadlineAt);

  // Fast path: the first decisive "taken" signal ends the check.
  const winner = await Promise.race([
    rdapP.then((r) => (r.state === "taken" ? "rdap" : PENDING_FOREVER<string>())),
    dnsP.then((d) => (d === "has_records" ? "dns" : PENDING_FOREVER<string>())),
    Promise.all([dnsP, rdapP]).then(() => "settled"),
  ]);
  if (winner === "rdap" || winner === "dns") {
    ctl.abort();
    // A taken-by-RDAP win carries the registration year off the same response
    // (rdapP is already resolved here, so this await is instant). DNS-only takens
    // have no RDAP body → no inline year, and fall back to /age as before.
    const rdapWin = winner === "rdap" ? await rdapP : undefined;
    return { domain, available: false, checkedVia: winner, likelyPremium, sinceYear: rdapWin?.sinceYear, reserved: rdapWin?.reserved || undefined };
  }

  const [dns, rdap] = await Promise.all([dnsP, rdapP]);
  ctl.abort();

  // RDAP 404 is authoritative for "not registered" only when DNS also answers
  // NXDOMAIN. A DNS lookup error or ambiguous answer must not be treated as
  // confirmation that the name is free.
  if (rdap.state === "available" && dns === "no_records") {
    return {
      domain,
      available: true,
      checkedVia: "rdap",
      likelyPremium: likelyPremium || undefined,
    };
  }

  // The free registry authority, for the zones RDAP cannot serve us: .co and .me
  // publish no usable registry RDAP at all, and .io's zone is absent from the
  // IANA bootstrap, so all three used to reach the PAID third signal (2026-09-16:
  // .co and .me alone were 65 % of every paid call). Their registries still answer
  // plain WHOIS on TCP 43 — from the registry itself, in 250-470 ms, free.
  //
  // Same evidence bar as the RDAP path: "no registration" is only believed
  // alongside DNS NXDOMAIN; a WHOIS record alone is enough for TAKEN, exactly as
  // an RDAP registration is. Anything else (blocked port, rate limit, retired
  // service, unparsable answer) reads as "unknown" and falls through to the
  // honest uncertain below — so if the edge cannot open port 43 at all, this
  // whole block is a no-op and behaviour is unchanged. See ./whois.ts.
  const whoisServer = dns === "no_records" && rdap.state === "unknown" ? whoisServerFor(domain) : undefined;
  if (whoisServer) {
    const verdict = await whoisQuery(domain, whoisServer, WHOIS_TIMEOUT_MS);
    if (verdict === "free") {
      return { domain, available: true, checkedVia: "whois", likelyPremium: likelyPremium || undefined };
    }
    if (verdict === "taken") {
      return { domain, available: false, checkedVia: "whois", likelyPremium };
    }
  }

  // Zones without a trustworthy RDAP server (.co, .me): DNS NXDOMAIN alone is
  // NOT proof the name is free — registered-but-undelegated domains answer
  // NXDOMAIN too. Without RDAP agreement we can only be honest about not
  // knowing, so this is an uncertain result (never available, never priced,
  // never cached as available) rather than a confident available:true.
  if (rdap.state === "unknown" && dns === "no_records" && AGGREGATOR_UNRELIABLE_TLDS.has(domain.split(".").pop() ?? "")) {
    return {
      domain,
      available: false,
      checkedVia: "dns",
      uncertain: true,
      likelyPremium: likelyPremium || undefined,
    };
  }


  // RDAP says available but DNS could not confirm NXDOMAIN → uncertain.
  if (rdap.state === "available" && dns === "error") {
    return { domain, available: false, checkedVia: "rdap", uncertain: true };
  }

  // Why we could not answer, when the reason is us rather than the name: the
  // registry refused our request (429/503). The card says so instead of the
  // generic "couldn't verify", and we do NOT buy a verdict for it — a registry
  // rate-limiting our egress IP is our problem to back off from, not $0.001 of
  // third-signal call. (.shop is the zone where this happens today; see
  // ON_REQUEST_TLDS in src/lib/searchableTlds.ts.)
  const throttledReason = rdap.throttled ? ("registry_throttled" as const) : undefined;

  // Heuristic fallback — short SLD on premium TLD with no clear answer.
  if (likelyPremium) {
    return { domain, available: false, checkedVia: "heuristic", likelyPremium: true, uncertain: true, uncertainReason: throttledReason };
  }

  return { domain, available: false, checkedVia: "unknown", uncertain: true, uncertainReason: throttledReason };
}


// Porkbun's availability budget, from their live OpenAPI spec (read 2026-09-16):
//   • single check  — 10 per 10 s per account (raised from 1 per 10 s in 3.29;
//     the 1-per-10-s number this code used to hold was a decade-old default)
//   • BULK check    — up to 25 domains per call, counted per DOMAIN against a
//     separate allowance of 200 domains per 60 s
// 200 domains/minute is ~288,000/day, free, from the registrar's own registry
// connection — which is why the paid third signal is no longer the only way to
// learn that a name is registry-premium. Per-key overrides can raise it further.
//
// Who may spend it — the site first, the API on what is left — is decided in
// ./registrar-budget.ts. The ledger is per isolate and therefore advisory;
// Porkbun's own 429 (with Retry-After) is the real limit, and a 429 costs
// nothing but a missing price.
/** Names per bulk call, per Porkbun's cap. */
export const PORKBUN_BULK_MAX = 25;
const registrarBudget = createQuoteBudget();

/** Up to PORKBUN_BULK_MAX names: the single-name endpoint for one, the bulk
 *  endpoint for more. Names the registrar did not answer are simply absent. */
async function registrarQuotes(domains: string[], key: string, secret: string, opts: RegistrarCallOpts = {}): Promise<Map<string, PorkbunResult>> {
  if (domains.length === 0) return new Map();
  if (domains.length === 1) {
    const one = await checkPorkbun(domains[0], key, secret, opts);
    return one ? new Map([[domains[0].toLowerCase(), one]]) : new Map();
  }
  return checkPorkbunBulk(domains, key, secret, opts);
}

/** How long a registrar's refusal is remembered — as long as a premium quote. */
const REGISTRAR_REFUSAL_TTL_S = 24 * 60 * 60;

/**
 * The verdict for a name the registry lists as free and a registrar will not
 * sell: uncertain, never available, never priced. `registrarRefused` marks it
 * as derived from a cached registrar fact — the one uncertain result that has
 * something stable behind it, which is why the fact (not this verdict) is
 * cached. Owner's decision, 2026-11-21: without it the search wave and the API
 * answered "available" first and the refusal only showed after the next quote.
 */
function registrarRefusal(r: DomainCheckResult, isFact = true): DomainCheckResult {
  return {
    ...r,
    available: false,
    uncertain: true,
    uncertainReason: "not_sold_at_registrar",
    // Only a fact is remembered. A refusal from a registrar we do not KNOW to
    // sell this extension (its catalog is not loaded yet) may mean nothing more
    // than "we do not carry it": the answer is still uncertain, but it is not
    // stored — the next request asks again, with the catalog loaded.
    registrarRefused: isFact ? true : undefined,
    price: undefined,
    premium: undefined,
    premiumRenewPrice: undefined,
    premiumUnverified: undefined,
    priceUnverified: undefined,
  };
}

interface RegistrarStandard { price: number; regular: number }

/**
 * What a registrar's answer makes of a name the base pass read as available.
 *
 * The registrar is asked about PRICE. It never decides availability:
 *   • "available, standard tier" → the extension's standard price may be printed;
 *   • "available, premium"       → the registrar's own figure;
 *   • "not available"            → the registry says nobody holds the name and a
 *     registrar will not sell it. Those two do not agree, so the result is
 *     uncertain (`not_sold_at_registrar`) — never available, never priced, and
 *     never "taken": no registration exists that we know of. The refusal itself
 *     is cached as a registrar fact (registrarRefusal). Until 2026-11-21 this
 *     read as taken and the card said "Registered".
 *
 * `plainName`: the name was waiting only for a price (`priceUnverified`) — not a
 * premium suspect and not the name the visitor typed. A standard quote for such
 * a name lifts the flag and nothing else: verdict, source and cache lifetime
 * stay as they were, and the caller prints the extension's standard price.
 */
function applyRegistrarQuote(
  r: DomainCheckResult,
  pb: PorkbunResult,
  /** What the registrar charges for a standard name on this extension, when it is
   *  KNOWN (loaded catalog, else its row in our price table): `price` for the
   *  first year, `regular` without any promotion. `undefined` = not known. */
  registrarStandard: RegistrarStandard | undefined,
  plainName: boolean,
  /** The registrar is known to sell this extension, so a refusal is about the name. */
  refusalIsFact: boolean,
): DomainCheckResult {
  if (!pb.available) return registrarRefusal(r, refusalIsFact);
  // Premium is what the registrar SAYS is premium. A price can add to that only
  // against a standard price we actually know (more than twice it). When the
  // standard price is unknown the price proves nothing: until 2026-11-21 any
  // quote of $50 or more then read as premium, and with the catalog still
  // loading that made standard `.ai` names ($82.70) premium about half the time.
  const isPremium = pb.premium || (pb.price != null && registrarStandard != null && pb.price > registrarStandard.regular * 2);
  if (plainName && !isPremium) return { ...r, priceUnverified: undefined };
  const price = isPremium ? pb.price : (pb.price ?? registrarStandard?.price ?? r.price);
  return {
    ...r,
    checkedVia: "porkbun",
    price,
    premium: isPremium || undefined,
    premiumRenewPrice: confirmedPremiumRenewal(pb, isPremium, price),
    likelyPremium: isPremium || undefined,
    uncertain: undefined,
    // Porkbun IS the registrar check `premiumUnverified` was waiting for.
    // Once it answers with a price the flag is satisfied. Carrying it forward
    // next to a verified price told the card to show "Check price" over a $
    // figure we had confirmed.
    premiumUnverified: price == null ? r.premiumUnverified : undefined,
    priceUnverified: price == null ? r.priceUnverified : undefined,
  };
}

/** Names whose background quote is in flight in this isolate (one call each). */
const quotingNow = new Set<string>();

// ---------------------------------------------------------------------------
// Lazily-created service-role client, reused across requests in this isolate.
// ---------------------------------------------------------------------------
let sharedClient: SupabaseClient | null = null;
export function getServiceClient(): SupabaseClient {
  if (!sharedClient) {
    sharedClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
  }
  return sharedClient;
}

// Build the `domain_cache` row for a resolved result. Single source of truth so
// the main cache write and the background registration-year warm can never drift.
function buildCacheRow(r: DomainCheckResult, ttl: number) {
  return {
    domain: r.domain,
    // A refused name is stored as what the REGISTRY said (no registration) plus
    // the registrar's fact; the uncertain verdict is derived on read, never stored.
    available: r.registrarRefused ? true : r.available,
    checked_via: r.checkedVia,
    rdap_data: {
      cache_version: CACHE_VERSION,
      reg_price: r.price ?? null,
      premium: r.premium ?? false,
      premium_renew_price: r.premiumRenewPrice ?? null,
      likely_premium: r.likelyPremium ?? false,
      premium_unverified: r.premiumUnverified ?? false,
      price_unverified: r.priceUnverified ?? false,
      registrar_refused: r.registrarRefused ?? false,
      reserved: r.reserved ?? false,
      for_sale: r.forSale ?? false,
      for_sale_via: r.forSaleVia ?? null,
      listing_url: r.listingUrl ?? null,
      since_year: r.sinceYear ?? null,
    },
    expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

// De-dupe concurrent background year-warms for the same domain within this
// isolate — a popular taken name checked many times before its first warm
// completes should trigger ONE RDAP fetch, not one per request.
const warmingYears = new Set<string>();

/** A Pass-1 verdict that Pass 2 (the paid third signal) still has to settle:
 *  anything uncertain, a premium suspect read as available, or an available name
 *  whose SLD sits on the brand/registry block list. Used BOTH to pick the
 *  escalation set and to decide whether Pass 1 may publish a preliminary
 *  available:true — those two must always agree. */
export function willEscalateToThirdSignal(r: DomainCheckResult): boolean {
  return (
    shouldEscalateToDomainr({ ...r, likelyPremium: r.likelyPremium ?? isLikelyPremium(r.domain) }) ||
    (r.available && isLikelyBlocked(r.domain))
  );
}

/** Why each escalated name needs the paid signal. Same four buckets in the
 *  `fastly-escalate` log line and in `fastly_spend_daily`, so a log and an
 *  invoice can be reconciled without ever recording a domain name. */
export function splitByReason(domains: readonly string[]): SpendSplit {
  const split: SpendSplit = { co_me: 0, premium: 0, brand: 0, other: 0 };
  for (const d of domains) {
    const t = d.split(".").pop()?.toLowerCase() ?? "";
    if (t === "co" || t === "me") split.co_me++;
    else if (isLikelyBlocked(d)) split.brand++;
    else if (isLikelyPremium(d)) split.premium++;
    else split.other++;
  }
  return split;
}

/** A confirmed premium's renewal exactly as the registrar quoted it; nothing for standard, taken or unpriced names. */
export function confirmedPremiumRenewal(
  pb: { available: boolean; renewPrice?: number },
  isPremium: boolean,
  price: number | undefined,
): number | undefined {
  return pb.available && isPremium && price != null && pb.renewPrice != null && pb.renewPrice > 0 ? pb.renewPrice : undefined;
}

/**
 * Core pipeline. Accepts raw domain strings, filters invalid ones, resolves
 * availability/pricing and returns results in the same order as the (valid)
 * input. Contains no rate limiting — that belongs to the HTTP wrappers.
 */
export async function checkDomains(
  domains: string[],
  // `thirdSignalDeadlineAt`: absolute epoch-ms deadline for the third signal,
  // captured by the caller when its own budget starts. Default = now + 6000ms
  // (site search), so callers that pass nothing keep the full window.
  // `partialSink`: optional map the pipeline fills IN PLACE as each domain gets a
  // verdict (cache hit → Pass-1 RDAP/DNS → final). A caller running a wall-clock
  // budget reads it on timeout so domains that DID resolve keep their real
  // verdict, and only the still-unresolved ones get a timeout state. This is what
  // turns a batch-wide "wall of uncertain" into a per-domain outcome.
  deps: {
    supabase?: SupabaseClient;
    thirdSignalDeadlineAt?: number;
    partialSink?: Map<string, DomainCheckResult>;
    /** Names whose registry-premium status is wanted even though the base pass
     *  would not escalate them (the card the visitor actually typed). The cache
     *  is bypassed for them and pass 2 runs whenever pass 1 says available, so
     *  a registry-premium name never ships with the standard TLD price. */
    verifyPremium?: ReadonlySet<string>;
    /** What to do about available names that still wait for a registrar quote
     *  (`priceUnverified`). A quote costs 0.5–1 s (measured 2026-11-21), so it is
     *  never part of the verdict itself:
     *    • unset        — answer at once, flag the names, ask nobody (the site's
     *                     search wave; it follows up in one bulk request);
     *    • "await"      — this request IS that follow-up: quote the flagged names,
     *                     cached ones included, and wait for the registrar;
     *    • "background" — answer at once and quote after the response, so the
     *                     next request finds the price in the cache (the API). */
    quotePrices?: "await" | "background";
    /** Whose share of the registrar's allowance this request draws on. The API
     *  passes "api": at most 30 % of a window, never what the site has used
     *  (./registrar-budget.ts). Default "site". */
    quoteCaller?: QuoteCaller;
    /** The allowance ledger; the isolate's own unless a test supplies one. */
    quoteBudget?: QuoteBudget;
    /** Does the registrar sell this extension at all? `undefined` = not known
     *  (its catalog is not loaded yet). Defaults to the loaded catalog. */
    registrarSells?: (tld: string) => boolean | undefined;
    /** The registrar's price catalog; the isolate's own unless a test or a
     *  local run supplies one. An empty map is a catalog that has not loaded. */
    registrarCatalog?: ReadonlyMap<string, { registration?: number; renewal?: number }>;
  } = {}
): Promise<DomainCheckResult[]> {
  const supabase = deps.supabase ?? getServiceClient();
  const thirdSignalDeadlineAt = deps.thirdSignalDeadlineAt ?? (Date.now() + 6000);
  const sink = deps.partialSink;
  const publish = (r: DomainCheckResult) => {
    if (sink) sink.set(r.domain, isLikelyBlocked(r.domain) ? { ...r, sldBlocked: true } : r);
  };




  // Names are case-insensitive and one row per name is all the cache can take:
  // a repeated name made Postgres reject the whole batch's write.
  const batch = [...new Set(domains.slice(0, 50).filter((d) => typeof d === "string").map((d) => d.toLowerCase()))].filter(isValidDomain);
  if (batch.length === 0) return [];
  const forced = deps.verifyPremium ?? new Set<string>();
  const quoteMode = deps.quotePrices;
  const quoteCaller: QuoteCaller = deps.quoteCaller ?? "site";
  const budget = deps.quoteBudget ?? registrarBudget;
  // A 429 from the registrar is the account's limit, whoever tripped it: the API
  // stands back for as long as the registrar asked, so the site is first in line
  // when the window reopens. Every 429 is logged (reportRegistrarThrottle).
  const registrarCall: RegistrarCallOpts = { onThrottle: (ms) => budget.backOff("api", ms) };

  const porkbunKey = Deno.env.get("PORKBUN_API_KEY");
  const porkbunSecret = Deno.env.get("PORKBUN_SECRET_KEY");
  const porkbun = porkbunKey && porkbunSecret ? { key: porkbunKey, secret: porkbunSecret } : null;

  const fastlyKey = Deno.env.get("FASTLY_API_TOKEN");

  // Kick the pricing catalog load into the background now (never awaited) so it's
  // usually warm by enrichment time. Porkbun's catalog can take 4–14s; it must
  // never sit on the availability critical path.
  warmTldPricing();

  // ---- L1: in-isolate hot cache (zero network, zero DB) ----------------
  const cachedMap = new Map<string, DomainCheckResult>();
  const nowMs = Date.now();
  const missAfterL1: string[] = [];
  for (const d of batch) {
    const hot = hotCache.get(d);
    if (!forced.has(d) && hot && hot.expiresAt > nowMs) {
      // LRU touch: re-insert so the most recently used key moves to the end.
      hotCache.delete(d);
      hotCache.set(d, hot);
      cachedMap.set(d, { ...hot.result });
    } else missAfterL1.push(d);
  }

  // ---- Pass 1 + L2, side by side ---------------------------------------
  // The shared DB cache used to be awaited BEFORE any probe left — one REST
  // round trip (10–30 ms in-region, 100+ ms from elsewhere) paid on every
  // miss, which is nearly every fresh name typed. Now the probes for every L1
  // miss start at once and the cache is read alongside them. A valid cached row
  // still wins (it may carry pass-2 enrichment a raw probe lacks) and its name
  // never goes on to pass 2 or the cache write; the extra probe for a hit is
  // the price of never waiting for the round trip. Each domain publishes its
  // base verdict the moment it lands, so a caller whose budget expires mid-batch
  // can still serve the ones that finished — unless the cache has already
  // answered for that name, in which case the cached verdict stays.
  // The brand-block safeguard is applied here too — a preliminary read must never
  // be weaker than the final one.
  const publishBase = (r: DomainCheckResult) => {
    if (r.available && !r.uncertain && isLikelyBlocked(r.domain)) {
      publish({ domain: r.domain, available: false, checkedVia: r.checkedVia, uncertain: true, uncertainReason: "brand_protected" });
    } else if (r.uncertain && isLikelyBlocked(r.domain)) {
      publish({ ...r, uncertainReason: "brand_protected" });
    } else if (r.available && willEscalateToThirdSignal(r)) {
      // Pass 2 exists for this name precisely because Pass 1 cannot settle it
      // (registry-reserved / premium suspect). A caller whose budget expires
      // reads `partial` as the FINAL answer, so the preliminary read has to be
      // the cautious one — publishing available:true here sold reserved names
      // (`test.dev`, `mail.dev`) whenever Pass 2 missed the 900ms API budget.
      publish({ domain: r.domain, available: false, checkedVia: r.checkedVia, uncertain: true });
    } else if (r.available && !r.uncertain && hasRegistryPremiumTier(r.domain)) {
      // A caller whose budget expires reads this as final: the name is
      // available, its price is not known yet.
      publish({ ...r, priceUnverified: true });
    } else {
      publish(r);
    }
  };
  let l2Settled = false;
  const probeResults = new Map<string, DomainCheckResult>();
  const pass1 = pMap(missAfterL1, 25, (d) =>
    resolveDomain(d, thirdSignalDeadlineAt).then((r) => {
      probeResults.set(d, r);
      if (!(l2Settled && cachedMap.has(d))) publishBase(r);
      return r;
    })
  );

  // ---- L2: shared DB cache (forced names skip it: a cached base verdict has no premium answer) ----
  const l2Lookup = missAfterL1.filter((d) => !forced.has(d));
  if (l2Lookup.length > 0) {
    const { data: cached } = await supabase
      .from("domain_cache")
      .select("domain, available, checked_via, rdap_data")
      .in("domain", l2Lookup)
      .gt("expires_at", new Date().toISOString());

    for (const c of cached ?? []) {
      const meta = (c.rdap_data ?? {}) as Record<string, unknown>;
      // Ignore rows written by older logic versions — they may encode stale
      // availability/premium interpretations.
      if ((meta.cache_version as number | undefined) !== CACHE_VERSION) continue;
      const result: DomainCheckResult = {
        domain: c.domain,
        available: c.available,
        checkedVia: c.checked_via,
        // Accept the legacy key so rows cached before the rename still resolve.
        price: (meta.reg_price ?? meta.godaddy_price) as number | undefined,
        premium: meta.premium as boolean | undefined,
        // Additive: rows cached before this field existed simply show no premium renewal until they refresh.
        premiumRenewPrice: typeof meta.premium_renew_price === "number" ? meta.premium_renew_price : undefined,
        likelyPremium: meta.likely_premium as boolean | undefined,
        premiumUnverified: meta.premium_unverified as boolean | undefined,
        priceUnverified: meta.price_unverified === true ? true : undefined,
        reserved: meta.reserved === true ? true : undefined,
        // Additive; absent on rows written before Phase 2 → undefined → the MCP
        // simply falls back to /age for those until they refresh.
        sinceYear: meta.since_year as number | undefined,
        forSale: meta.for_sale as boolean | undefined,
        forSaleVia: meta.for_sale_via as string | undefined,
        listingUrl: meta.listing_url as string | undefined,
      };
      // The row holds facts; the verdict for a refused name is derived here.
      const derived = meta.registrar_refused === true && c.available ? registrarRefusal(result) : result;
      cachedMap.set(c.domain, derived);
      pruneHotCache();
      hotCache.delete(c.domain);
      hotCache.set(c.domain, { result: derived, expiresAt: nowMs + HOT_CACHE_TTL_MS });
    }
  }
  l2Settled = true;

  // Cached verdicts are published last, over any provisional probe verdict for the same name.
  for (const c of cachedMap.values()) publish(c);

  const uncached = batch.filter((d) => !cachedMap.has(d));

  // Cache telemetry. A hit publishes the cached row and never rewrites it, so
  // hits leave NO trace in `domain_cache` — the hit rate cannot be recovered
  // from SQL after the fact and has to be counted here. `l1` is the in-isolate
  // hot cache and is expected to be ~0 while isolates are not reused; `l2` is
  // the shared DB cache, which is the one a TTL change actually moves.
  if (batch.length > 0) {
    const l1 = batch.length - missAfterL1.length;
    console.log(
      `cache n=${batch.length} hit=${cachedMap.size} miss=${uncached.length} l1=${l1} l2=${cachedMap.size - l1}`
    );
  }

  await pass1;
  const baseResults = uncached.map((d) => probeResults.get(d)!);

  // The name the visitor typed is NOT escalated to the paid signal any more: the
  // Porkbun pass below answers "is this registry-premium, and at what price" for
  // free, from the registrar's own registry connection, and that was the only
  // question the forced call existed to answer (2026-09-16). `forced` still
  // bypasses both caches, so the answer is fresh.
  const needsThirdSignal = baseResults.filter(willEscalateToThirdSignal).map((r) => r.domain);

  // Cost telemetry: each escalated domain = one paid Fastly "Precise Status" call.
  // Split by reason so we can see how much is .co/.me (no-RDAP, unavoidable) vs
  // premium / brand suspects, and decide whether to also drop .co/.me from defaults.
  if (needsThirdSignal.length > 0) {
    const s = splitByReason(needsThirdSignal);
    console.log(`fastly-escalate n=${needsThirdSignal.length} co_me=${s.co_me} premium=${s.premium} brand=${s.brand} other=${s.other}`);
  }

  // ---- Daily spend cap --------------------------------------------------
  // Read ONLY on a batch that actually reached pass 2, so a search that escalates
  // nothing (the common case) pays no extra DB round trip. On the batches that do
  // escalate, the read sits in front of a call that was about to cost money
  // anyway. Over the cap, the refused names simply get no third-signal verdict —
  // the branches below already handle that honestly (premiumUnverified /
  // uncertain), so nothing is shown as available on weaker evidence.
  const thirdSignalOn = thirdSignalEnabled();
  let paidNames = needsThirdSignal;
  let blockedCalls = 0;
  if (thirdSignalOn && fastlyKey && needsThirdSignal.length > 0) {
    const cap = parseDailyCap();
    if (Number.isFinite(cap)) {
      const spent = await readSpentToday(supabase);
      const allowed = allowedCalls(spent, cap, needsThirdSignal.length);
      if (allowed < needsThirdSignal.length) {
        blockedCalls = needsThirdSignal.length - allowed;
        paidNames = needsThirdSignal.slice(0, allowed);
        console.warn(
          `fastly-cap spent=${Number.isFinite(spent) ? spent : "unknown"} cap=${cap} allowed=${allowed} blocked=${blockedCalls}`
        );
      }
    }
  }

  const sentNames: string[] = [];
  const domainrResults = thirdSignalOn && fastlyKey && paidNames.length > 0
    ? await checkDomainrBatch(paidNames, fastlyKey, thirdSignalDeadlineAt, sentNames)
    : null;

  // Account for what actually left (counts only, never a name). Backgrounded like
  // the cache write — the visitor never waits for it.
  if (sentNames.length > 0 || blockedCalls > 0) {
    const spend = recordSpend(supabase, sentNames.length, splitByReason(sentNames), blockedCalls);
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(spend);
    else void spend;
  }

  if (!thirdSignalOn) {
    // Only brand-block matches are acted on while the third signal is offline.
    const brandFlagged = baseResults.filter((r) => r.available && !r.uncertain && isLikelyBlocked(r.domain)).length;
    if (brandFlagged > 0) {
      console.log(
        `third-signal disabled by flag — ${brandFlagged} brand-blocked name(s) downgraded to uncertain`
      );
    }
  }

  const fresh: DomainCheckResult[] = [];
  for (const base of baseResults) {
    const verdict = interpretDomainr(domainrResults?.get(base.domain.toLowerCase()));
    const likelyPremium = base.likelyPremium ?? isLikelyPremium(base.domain);

    if (verdict.kind === "available") {
      // Registry-premium names ARE registerable — available:true + premium flag.
      fresh.push({
        domain: base.domain,
        available: true,
        checkedVia: "domainr",
        premium: verdict.premium || undefined,
        likelyPremium: verdict.premium || likelyPremium || undefined,
      });
    } else if (verdict.kind === "taken") {
      fresh.push({
        domain: base.domain,
        available: false,
        checkedVia: "domainr",
        likelyPremium,
        // Keep the registration year Pass-1 RDAP already parsed for this name.
        sinceYear: base.sinceYear,
        forSale: verdict.forSale || undefined,
        forSaleVia: verdict.forSale ? "Aftermarket" : undefined,
        listingUrl: verdict.forSale ? `https://www.afternic.com/domain/${base.domain}` : undefined,
      });
    } else {
      // No third-signal verdict. An absence-only "available" (RDAP 404 +
      // NXDOMAIN) cannot be distinguished from a registry-reserved / DPML
      // trademark-blocked name. Standing safeguard: brand-blocked SLDs are
      // downgraded to honest uncertain (never available, never priced,
      // never cached), regardless of third-signal availability.
      const blocked = isLikelyBlocked(base.domain);
      const brandBlockRisk = base.available && !base.uncertain && blocked;
      if (brandBlockRisk) {
        fresh.push({ domain: base.domain, available: false, checkedVia: base.checkedVia, uncertain: true, uncertainReason: "brand_protected" as const });
      } else if (base.uncertain && blocked) {
        // Probe error / disagreement on a brand-blocked SLD: the trademark
        // statement holds regardless of why the probes were inconclusive.
        fresh.push({ ...base, uncertainReason: "brand_protected" as const });
      } else if (thirdSignalOn && fastlyKey && base.available && likelyPremium) {
        // GUARDRAIL: reached only when base.available === true — i.e. RDAP-404 AND
        // DNS-NXDOMAIN agreed in resolveDomain. Brand-blocked names are caught by
        // the two branches ABOVE (brandBlockRisk / base.uncertain && blocked) and
        // never arrive here; RDAP-vs-DNS conflicts never set base.available and so
        // never arrive here either.
        //
        // Two authoritative sources agree the name is REGISTERABLE. The third
        // signal only failed to confirm the PRICE, not the availability.
        // Downgrading availability here was the amplifier that turned any partial
        // Fastly loss into a wall (33/50 TLDs for a 4-char name). Split the two
        // concerns: keep available:true, withhold the price, flag premiumUnverified
        // so the card shows "premium — Check price" with NO $ figure. Never priced,
        // never cached with a price (ttl clamp below + likelyPremium price gate).
        fresh.push({
          domain: base.domain,
          available: true,
          checkedVia: base.checkedVia,
          likelyPremium: true,
          premiumUnverified: true,
        });
      } else {
        fresh.push(base);
      }
    }
  }

  // ---- Aftermarket NS detection ---------------------------------------
  const aftermarketTargets = fresh.filter((r) => !r.available && !r.uncertain && !r.forSale);
  if (aftermarketTargets.length > 0) {
    const hits = await pMap(aftermarketTargets, 20, async (r) => ({
      domain: r.domain,
      hit: await detectAftermarket(r.domain),
    }));
    for (const { domain, hit } of hits) {
      if (!hit) continue;
      const idx = fresh.findIndex((r) => r.domain === domain);
      if (idx >= 0) {
        fresh[idx] = {
          ...fresh[idx],
          forSale: true,
          forSaleVia: hit.marketplace,
          listingUrl: hit.listingUrl,
        };
      }
    }
  }

  // ---- Price: what may be printed next to an available name ------------
  // The verdict above is final. What follows only decides the price, and it is
  // strict: on an extension whose registry may price one name as premium, the
  // standard price is printed only for a name a registrar has quoted.
  const pricing: ReadonlyMap<string, TldPrice> = deps.registrarCatalog ?? getWarmTldPricingOnly();

  // This request is the follow-up for names that were answered without a price:
  // the cached ones still waiting join the quote pass below.
  if (quoteMode === "await") {
    for (const [d, c] of [...cachedMap]) {
      if (c.available && !c.uncertain && c.priceUnverified) {
        fresh.push({ ...c });
        cachedMap.delete(d);
      }
    }
  }

  // Flag every fresh name that still needs a quote. Not the premium suspects
  // (they have their own, stricter state) and not a verdict the third signal
  // gave: that one already says whether the name is premium.
  for (let i = 0; i < fresh.length; i++) {
    const r = fresh[i];
    if (
      r.available && !r.uncertain && r.price == null &&
      !r.premium && !r.likelyPremium && !r.premiumUnverified && !r.priceUnverified &&
      (r.checkedVia === "rdap" || r.checkedVia === "whois") &&
      hasRegistryPremiumTier(r.domain)
    ) {
      fresh[i] = { ...r, priceUnverified: true };
    }
  }

  const tldOf = (domain: string) => domain.split(".").slice(1).join(".");
  const neededTlds = [...new Set(fresh.filter((r) => r.available && r.price == null).map((r) => tldOf(r.domain)))];
  const dbPrice = new Map<string, number>();
  /** The quoting registrar's own row in our price table, per extension. */
  const dbRegistrarPrice = new Map<string, RegistrarStandard>();
  if (neededTlds.length > 0) {
    const { data: priceRows } = await supabase
      .from("registrar_prices")
      .select("tld, registrar, reg_price, renew_price, updated_at")
      .eq("supported", true)
      .in("tld", neededTlds);
    // Same age limit as the public API and the site: past it a price is history, not an offer.
    const freshSince = Date.now() - STALE_PRICE_MAX_DAYS * 24 * 60 * 60 * 1000;
    for (const row of priceRows ?? []) {
      const v = Number(row.reg_price);
      if (!Number.isFinite(v)) continue;
      if (row.updated_at && Date.parse(row.updated_at) < freshSince) continue;
      const cur = dbPrice.get(row.tld);
      if (cur == null || v < cur) dbPrice.set(row.tld, v);
      // A stored first-year price may be last week's promotion. Compared with it,
      // today's regular price of an ordinary name looks "premium"; the renewal
      // is what the registrar charges when nothing is on sale.
      if (row.registrar === "Porkbun") dbRegistrarPrice.set(row.tld, { price: v, regular: Math.max(v, Number(row.renew_price) || 0) });
    }
  }
  /** What the registrar itself charges for a standard name on this extension:
   *  its loaded catalog, else its row in our price table (the site's extensions
   *  are all there, so a catalog still loading does not leave them unknown),
   *  else unknown. */
  const registrarStandardFor = (domain: string): RegistrarStandard | undefined => {
    const live = pricing.get(tldOf(domain));
    return live?.registration != null
      ? { price: live.registration, regular: Math.max(live.registration, live.renewal ?? 0) }
      : dbRegistrarPrice.get(tldOf(domain));
  };
  /** The extension's standard first-year price: the cheapest registrar we track,
   *  else the registrar catalog, else what the registrar just quoted. */
  const standardPriceFor = (domain: string, quoted?: number) =>
    dbPrice.get(tldOf(domain)) ?? pricing.get(tldOf(domain))?.registration ?? quoted;

  // ---- Registrar quote pass (bulk, 200 domains / 60 s per account) -------
  // Where a registry-premium name gets its REAL price — and, since 2026-11-21,
  // where an ordinary name on a premium-tier extension earns the standard one.
  // Always asked: premium suspects and the name the visitor typed (`forced`).
  // Asked only when this request is the price follow-up: names waiting for a
  // quote. Order = who waits first: the typed name, the suspects (shortest
  // label first), then the waiting names in the order the caller sent them.
  const isSuspect = (r: DomainCheckResult) => r.premium === true || r.likelyPremium === true;
  const order = new Map(batch.map((d, i) => [d, i]));
  const rank = (r: DomainCheckResult) => (forced.has(r.domain) ? 0 : isSuspect(r) ? 1 : 2);
  // The registrar cannot quote an extension it does not sell. Asking anyway got
  // "not available", which says nothing about the name — so such a name is not
  // asked about at all: it stays available, and its price stays unknown.
  const registrarSells = deps.registrarSells ?? ((tld: string) => (pricing.size > 0 ? pricing.has(tld) : undefined));
  const quotable = (r: DomainCheckResult) => registrarSells(tldOf(r.domain)) !== false;
  const quoteCandidates = fresh
    .filter((r) =>
      r.available && r.checkedVia !== "porkbun" && quotable(r) &&
      (isSuspect(r) || forced.has(r.domain) || (quoteMode === "await" && r.priceUnverified === true))
    )
    .sort((a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 2
        ? (order.get(a.domain) ?? 0) - (order.get(b.domain) ?? 0)
        : a.domain.split(".")[0].length - b.domain.split(".")[0].length)
    );
  const quoteTargets = porkbun ? quoteCandidates.slice(0, Math.min(PORKBUN_BULK_MAX, budget.room(quoteCaller))) : [];
  /** What the registrar charged for a name it called standard — the last resort
   *  when neither our price table nor the catalog knows the extension. */
  const quotedStandard = new Map<string, number>();
  if (porkbun && quoteTargets.length > 0) {
    budget.spend(quoteCaller, quoteTargets.length);
    const quotes = await registrarQuotes(quoteTargets.map((r) => r.domain), porkbun.key, porkbun.secret, registrarCall);
    for (const target of quoteTargets) {
      const pb = quotes.get(target.domain.toLowerCase());
      if (!pb) continue;
      const idx = fresh.findIndex((r) => r.domain === target.domain);
      if (idx < 0) continue;
      const plainName = target.priceUnverified === true && !isSuspect(target) && !forced.has(target.domain);
      if (pb.price != null) quotedStandard.set(target.domain, pb.price);
      fresh[idx] = applyRegistrarQuote(fresh[idx], pb, registrarStandardFor(target.domain), plainName, registrarSells(tldOf(target.domain)) === true);
    }
  }

  // ---- Standard price ---------------------------------------------------
  for (let i = 0; i < fresh.length; i++) {
    const r = fresh[i];
    // No standard price for a premium suspect until a registrar has verified the
    // real one, and none for a name still waiting for its quote.
    if (!r.available || r.price != null || r.likelyPremium || r.priceUnverified) continue;
    const p = standardPriceFor(r.domain, quotedStandard.get(r.domain));
    if (p != null) fresh[i] = { ...r, price: p };
  }

  if (forced.size > 0) {
    const line = [...forced].map((d) => { const r = fresh.find((x) => x.domain === d); return `${d}=${r?.checkedVia ?? "?"}/${r?.premium ? "premium" : "standard"}/${r?.price ?? "-"}`; });
    console.log(`premium-verify ${line.join(" ")}`);
  }
  // Telemetry (visible in edge logs).
  if (fresh.length > 0) {
    const dist: Record<string, number> = {};
    for (const r of fresh) dist[r.checkedVia] = (dist[r.checkedVia] ?? 0) + 1;
    console.log(`check-domains via=${JSON.stringify(dist)} n=${fresh.length}`);
  }

  // Cache only trustworthy results, with tiered TTL.
  const cacheable = fresh
    .map((r) => {
      let ttl = r.registrarRefused
        ? REGISTRAR_REFUSAL_TTL_S // the fact is cached; the uncertain verdict is derived on read
        : ttlSecondsFor(r.checkedVia, r.uncertain === true, r.available);
      // premium-unverified "available" has no confirmed price — don't lock it in
      // for hours; re-check soon so a real price can attach on a warmer isolate.
      if (r.premiumUnverified) ttl = Math.min(ttl, 600);
      // Don't lock in a price-less "available" result for hours just because
      // the pricing catalog was still warming up — re-check it soon.
      if (ttl > 600 && r.available && r.price == null) ttl = 600;
      return { r, ttl };
    })
    .filter(({ ttl }) => ttl > 0);

  if (cacheable.length > 0) {
    const rows = cacheable.map(({ r, ttl }) => {
      // L1: keep it in this isolate too, so a repeat search is instant.
      pruneHotCache();
      hotCache.delete(r.domain);
      hotCache.set(r.domain, {
        result: r,
        expiresAt: Date.now() + Math.min(ttl * 1000, HOT_CACHE_TTL_MS),
      });
      return buildCacheRow(r, ttl);
    });
    // Persist in the background — the user's response doesn't wait for the write.
    const write = supabase.from("domain_cache").upsert(rows, { onConflict: "domain" });
    const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(Promise.resolve(write).catch(() => {}));
    else await write;
  }

  // ---- Background quote (the API) ----------------------------------------
  // The answer above has already been built without a price for the names that
  // wait for one. Ask the registrar after the response, and store what it says:
  // the next request for the same name finds the price — or the premium price,
  // or "not available after all" — in the cache.
  if (quoteMode === "background" && porkbun) {
    // Nobody is waiting for this quote. It takes only what the site has left
    // of the allowance, and when there is nothing left it simply does not run.
    // A cached row can still be waiting too: the quote it was promised may never
    // have run (no allowance left, isolate gone), so repeat calls ask again.
    const waitingInCache = [...cachedMap.values()].filter((r) => r.priceUnverified === true);
    const later = [...fresh, ...waitingInCache]
      .filter((r) => r.available && !r.uncertain && r.priceUnverified === true && quotable(r) && !quotingNow.has(r.domain))
      .slice(0, Math.min(PORKBUN_BULK_MAX, budget.room(quoteCaller)));
    if (later.length > 0) {
      budget.spend(quoteCaller, later.length);
      for (const r of later) quotingNow.add(r.domain);
      const job = (async () => {
        try {
          const quotes = await registrarQuotes(later.map((r) => r.domain), porkbun.key, porkbun.secret, registrarCall);
          const rows: ReturnType<typeof buildCacheRow>[] = [];
          for (const r of later) {
            const pb = quotes.get(r.domain.toLowerCase());
            if (!pb) continue;
            let quoted = applyRegistrarQuote(r, pb, registrarStandardFor(r.domain), true, registrarSells(tldOf(r.domain)) === true);
            if (quoted.available && quoted.price == null && !quoted.priceUnverified) {
              const p = standardPriceFor(r.domain, pb.price);
              if (p != null) quoted = { ...quoted, price: p };
            }
            // A refusal is stored as the registrar fact it is, for a day; the
            // next request derives the uncertain verdict from it at once.
            const ttl = quoted.registrarRefused
              ? REGISTRAR_REFUSAL_TTL_S
              : ttlSecondsFor(quoted.checkedVia, quoted.uncertain === true, quoted.available);
            if (ttl <= 0) continue;
            const capped = quoted.available && quoted.price == null ? Math.min(ttl, 600) : ttl;
            hotCache.delete(r.domain);
            hotCache.set(r.domain, { result: quoted, expiresAt: Date.now() + Math.min(capped * 1000, HOT_CACHE_TTL_MS) });
            rows.push(buildCacheRow(quoted, capped));
          }
          if (rows.length > 0) await supabase.from("domain_cache").upsert(rows, { onConflict: "domain" });
        } catch (e) {
          console.warn(`background quote failed: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          for (const r of later) quotingNow.delete(r.domain);
        }
      })();
      const quoteRt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (quoteRt?.waitUntil) quoteRt.waitUntil(job);
      else await job;
    }
  }

  // ---- Background registration-year warm --------------------------------
  // A taken name's availability is usually decided by DNS (has-records) BEFORE
  // the slower RDAP returns, so resolveDomain hands back no inline registration
  // year. Making the response wait for RDAP would cost more than the MCP's own
  // bounded /age fallback, so instead fetch the year in the BACKGROUND and upsert
  // it onto the cache row we just wrote — the NEXT check of this taken name
  // (within its TTL) then carries `since_year` inline and the MCP skips /age.
  // Zero added latency to this response. Self-limiting: once the year is cached,
  // the domain is no longer a target. Edge-only (EdgeRuntime.waitUntil) so it can
  // never leak network calls into the test runner / local dev.
  const yearWarm = cacheable.filter(
    ({ r }) => !r.available && !r.uncertain && !r.reserved && r.sinceYear == null && !warmingYears.has(r.domain),
  );
  const warmRt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (yearWarm.length > 0 && warmRt?.waitUntil) {
    for (const { r } of yearWarm) warmingYears.add(r.domain);
    warmRt.waitUntil(
      pMap(yearWarm, 8, async ({ r, ttl }) => {
        try {
          const year = (await checkRdap(r.domain)).sinceYear;
          if (year == null) return; // RDAP carried no parseable year — leave the row as-is.
          const withYear: DomainCheckResult = { ...r, sinceYear: year };
          const hot = hotCache.get(r.domain);
          if (hot) hotCache.set(r.domain, { result: withYear, expiresAt: hot.expiresAt });
          await supabase.from("domain_cache").upsert(buildCacheRow(withYear, ttl), { onConflict: "domain" });
        } finally {
          warmingYears.delete(r.domain);
        }
      }).then(() => {}).catch(() => {}),
    );
  }



  const all = new Map<string, DomainCheckResult>();
  for (const c of cachedMap.values()) all.set(c.domain, c);
  for (const r of fresh) { all.set(r.domain, r); publish(r); }

  // Label pass (additive, non-verdict): tag every result whose SLD is a known
  // brand/registry-reserved mark, so the frontend can render one consistent
  // "brand" treatment across available/taken/uncertain cards. This does NOT
  // read or change any verdict, price, or cache row — it is a pure derived
  // label applied uniformly to cached and fresh results alike.
  return batch.map((d) => {
    const r = all.get(d) ?? { domain: d, available: false, checkedVia: "error", uncertain: true };
    return isLikelyBlocked(d) ? { ...r, sldBlocked: true } : r;
  });
}
