// Public agent-friendly API for DigMyName.
// Endpoints:
//   GET /public-api/check?domain=<fqdn>
//   GET /public-api/search?q=<word>&tlds=com,io,ai     (defaults to a curated 12-TLD set)
//   GET /public-api/registrars?tld=com                 (cheapest registrars from cache)
//   GET /public-api/age?domain=<fqdn>                    (registration year for taken domains)
//   GET /public-api/openapi.json
//
// Notes:
//  - No auth (CORS *), designed for AI agents / scripts.
//  - Rate limits: 60 requests / minute / IP (in-memory, best-effort per edge instance),
//    at most 10 in 10 seconds (Cloudflare rule in front of api.digmyname.com),
//    plus 5,000 domains / UTC day / IP counted in Postgres (../_shared/api-quota.ts),
//    intentionally conservative to avoid impacting normal users.
//  - The hosted MCP server (mcp/remote/) calls this function directly and names the
//    person behind each request; people on one platform also share a daily pool.
//  - Delegates availability checks to the existing `check-domains` function so logic stays in one place.
//  - Returns minimal, stable JSON. No internal cache/source-chain details exposed.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkDomains, isValidDomain, AGGREGATOR_UNRELIABLE_TLDS } from "../_shared/pipeline.ts";
import { isLikelyBlocked, provesDelegation, STALE_PRICE_MAX_DAYS } from "../_shared/availability-rules.ts";
import { cheapestPerTld, type CheapestPrice, MAX_AGE_DOMAINS, publicPrice, searchTlds, validateTld } from "./rules.ts";
import { createBudget } from "../_shared/rate-limit.ts";
import { chargeCaller, parseDomainCap, type Refusal } from "../_shared/api-quota.ts";
import { type Caller, resolveCaller, VIA_HEADER } from "../_shared/trusted-caller.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// `.so` was dropped 2026-08-15: it has no RDAP server at all (absent from the
// IANA bootstrap, no registry endpoint), so the only free signals are DNS plus a
// 404 from an aggregator that cannot route the zone — not enough to call a name
// free. Confirming it needs the paid third signal, which the traffic does not
// justify yet. Explicit `?tlds=so` still works and still escalates.
const DEFAULT_TLDS = ["com", "io", "ai", "app", "dev", "co", "net", "org", "xyz", "me", "tech"];
// Prices older than this are treated as untrusted and fall through to the
// "Check price" state rather than being shown as fact. The weekly cron keeps
// core TLDs fresh; only genuinely stale long-tail rows drop out.
const INVALID_DOMAIN_HINT = "Use form 'name.tld', a-z 0-9 - only. Subdomains cannot be registered: ask about the name itself.";
const MAX_SLD_LEN = 63;
const SLD_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// ---------- rate limiting (in-memory, per edge instance) ----------
// Two budgets, logic in ../_shared/rate-limit.ts:
//  • API endpoints (/check, /search, /registrars, /age): the documented
//    60 requests / minute / IP — unchanged.
//  • /fast: the website's DNS-only pre-check lane, six requests per keystroke
//    wave (chunks of 10 domains). Sharing the API budget would have exhausted
//    it inside one typed name the day the platform starts reusing isolates
//    (measured 2026-09-08: it does not yet — zero 429s at 66+ req/min). Its own
//    budget is counted in domains; a 429 there is harmless (cards wait for the
//    authoritative lane) but must still never hit a real typist.
const LIMIT = 60;
const spendApiBudget = createBudget({ windowMs: 60_000, maxRequests: LIMIT, maxCost: Number.POSITIVE_INFINITY });
const FAST_LIMIT = { windowMs: 60_000, maxRequests: 1200, maxCost: 10_000 };
const spendFastBudget = createBudget(FAST_LIMIT);

// ---------- registrar deeplinks ----------
// Two forms per registrar, because /registrars answers for a TLD and may have no
// domain to prefill. Calling the search form with an empty value produced links
// like `...find?domainToCheck=` — a dangling parameter that lands the visitor on
// an empty search. `landing` is where to send them when there is no name yet;
// every one of these was opened and confirmed to resolve on 2026-09-16
// (godaddy.com/domains/domain-name-search, the obvious guess, is a 404).
const REGISTRAR_LINKS: Record<string, { search: (d: string) => string; landing: string }> = {
  GoDaddy: {
    search: (d) => `https://www.godaddy.com/domainsearch/find?domainToCheck=${encodeURIComponent(d)}`,
    landing: `https://www.godaddy.com/domains`,
  },
  Porkbun: {
    search: (d) => `https://porkbun.com/checkout/search?q=${encodeURIComponent(d)}`,
    landing: `https://porkbun.com/products/domains`,
  },
  Namecheap: {
    search: (d) => `https://www.namecheap.com/domains/registration/results/?domain=${encodeURIComponent(d)}`,
    landing: `https://www.namecheap.com/domains/`,
  },
  Spaceship: {
    search: (d) => `https://www.spaceship.com/domain-search/?query=${encodeURIComponent(d)}`,
    landing: `https://www.spaceship.com/domain-search/`,
  },
  Cloudflare: {
    search: () => `https://www.cloudflare.com/products/registrar/`,
    landing: `https://www.cloudflare.com/products/registrar/`,
  },
  OVHcloud: {
    search: (d) =>
      `https://order.ca.ovhcloud.com/us/order/webcloud/?#/webCloud/domain/select?selection=~()&domain=${encodeURIComponent(d)}`,
    landing: `https://www.ovhcloud.com/en/domains/`,
  },
};

function registerUrl(registrar: string, domain?: string | null): string {
  const link = REGISTRAR_LINKS[registrar];
  if (link) return domain ? link.search(domain) : link.landing;
  return domain
    ? `https://www.google.com/search?q=${encodeURIComponent(`${domain} ${registrar} register`)}`
    : `https://www.google.com/search?q=${encodeURIComponent(`${registrar} register domain`)}`;
}

const UTM = "utm_source=mcp&utm_medium=api&utm_campaign=domain-check-skills";


function rateCheck(ip: string): { ok: boolean; retryAfter: number; remaining: number } {
  const v = spendApiBudget(ip, 1);
  return { ok: v.ok, retryAfter: v.retryAfterSec, remaining: v.remainingRequests };
}

// ---------- daily quota (shared, survives the isolate) ----------
// The per-minute budget above lives in isolate memory and Supabase hands out a
// fresh isolate for almost every request, so it cannot see a scraper at all —
// one did 84,425 domains in a day on 2026-10-04 and took the Cloudflare
// Workers allowance in front of api.digmyname.com down with it. This counter
// lives in Postgres, is keyed by a day-rotating hash of the IP and counts
// DOMAINS. Logic and the honesty rules: ../_shared/api-quota.ts.
const quotaClient = createClient(SUPABASE_URL, SERVICE_KEY);

/** Charge a request's domains to its caller, and to the platform pool the
 *  caller draws on, if any. Returns the refusing verdict when either is past
 *  the day's cap, otherwise `null`. Our own scheduled jobs are counted in their
 *  own row and never refused (../_shared/trusted-caller.ts). */
function chargeQuota(caller: Caller, domains: number): Promise<Refusal | null> {
  return chargeCaller(quotaClient, caller, domains);
}

/** 429 body for a caller who has spent their day's domains. Says what the
 *  limit is, when it resets and how to ask for more — never a vague failure. */
function quotaRefusal({ cap, retryAfterSec, pool }: Refusal, limitHeaders: Record<string, string>) {
  return json(
    {
      error: "daily_quota",
      ...(pool ? { scope: "shared" } : {}),
      detail: pool
        ? `Everyone using DigMyName from the same assistant shares ${cap} domains a day, and today's are spent.`
        : `This IP has checked its ${cap} domains for today.`,
      limit_domains_per_day: cap,
      retry_after_seconds: retryAfterSec,
      resets: "00:00 UTC",
      hint: pool
        ? "The allowance resets at 00:00 UTC. The npm package domain-check-skills-mcp has an allowance of its own."
        : "Need more? Write to hello@digmyname.com — the API is free and we raise it for real use.",
    },
    429,
    { ...limitHeaders, "Retry-After": String(retryAfterSec), "X-RateLimit-Remaining": "0" },
  );
}

// ---------- helpers ----------
function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=60" : "no-store",
      "X-RateLimit-Limit": String(LIMIT),
      ...extra,
    },
  });
}

function normalize(input: string): string {
  return input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

// Uses the SAME validator as the core pipeline (punycode xn-- labels allowed),
// after normalizing away protocol/path, so the API can never reject a domain
// the web UI accepts.
function validateDomain(raw: string): string | null {
  const d = normalize(raw);
  return isValidDomain(d) ? d : null;
}

function validateSld(raw: string): string | null {
  const s = normalize(raw).split(".")[0];
  if (!s || s.length > MAX_SLD_LEN) return null;
  if (!SLD_RE.test(s)) return null;
  return s;
}

// Runs the pipeline IN-PROCESS — no edge→edge invoke — so repeated checks are
// served from the shared warm L1 cache inside this isolate.
// Hard ceiling: no single request can hang beyond hardBudgetMs. On timeout we
// resolve (never reject) with uncertain placeholders so the UI shows Retry.

async function invokeCheck(domains: string[]) {
  // .co/.me have no working public RDAP, so resolveDomain always returns
  // uncertain for them and they ALWAYS escalate to the Fastly third signal —
  // the only authority that can confirm these zones free. At the default 650ms
  // Fastly deadline they flap (available <-> "Check price") purely on whether
  // Fastly beat the clock. Give ONLY these zones a wider window; core TLDs keep
  // their current 900/650 speed. Both stay within a 1-second hard ceiling.
  const hasUnreliableZone = domains.some((d) =>
    AGGREGATOR_UNRELIABLE_TLDS.has(d.split(".").pop()?.toLowerCase() ?? "")
  );
  const hardBudgetMs = hasUnreliableZone ? 1000 : 900;
  // Absolute deadline for the Fastly third signal. Absolute (not relative) so a
  // slow Pass-1 RDAP shrinks/skips the Fastly window instead of stacking on it.
  const thirdSignalDeadlineAt = Date.now() + (hasUnreliableZone ? 780 : 650);

  // PER-DOMAIN budget outcome. The pipeline publishes each domain's verdict into
  // `partial` as soon as it has one (cache hit, then Pass-1 RDAP/DNS, then final).
  // When the wall-clock budget expires we keep every verdict that actually landed
  // and only stamp the still-unresolved domains. One slow .io can no longer nuke a
  // whole batch of resolved names into a "wall of uncertain".
  const partial = new Map<string, any>();
  const fallback = () =>
    domains.map((domain) => {
      const got = partial.get(domain);
      if (got) return got;
      return {
        domain,
        available: false,
        uncertain: true,
        checkedVia: "timeout",
        // OUR budget expired — the registry did not fail. Never blame the registry.
        uncertainReason: isLikelyBlocked(domain)
          ? ("brand_protected" as const)
          : ("budget_timeout" as const),
      };
    });

  let timer: number | undefined;
  const budget = new Promise<any[]>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), hardBudgetMs) as unknown as number;
  });
  try {
    return await Promise.race([
      // The API never waits for a registrar quote (0.5–1 s). A name that needs
      // one is answered `price_unverified` and quoted after the response, so a
      // repeat call finds the price in the cache.
      // It draws on the API's share of the registrar's allowance only — at
      // most 30 % of a window, never what the site has used.
      checkDomains(domains, { thirdSignalDeadlineAt, partialSink: partial, quotePrices: "background", quoteCaller: "api" }),
      budget,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}


// Registrar pricing is a nice-to-have: never let a cold DB call drag the
// availability answer. Resolves to the fallback instead of rejecting.
const PRICE_LOOKUP_BUDGET_MS = 800;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: number | undefined;
  const budget = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms) as unknown as number;
  });
  return Promise.race([promise, budget]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

// ---------- shaped response cache (in-isolate, per endpoint+query) ----------
const RESPONSE_TTL_MS = 60_000;
const RESPONSE_CACHE_MAX = 2000;
const responseCache = new Map<string, { body: unknown; expires: number }>();

function cacheKey(path: string, params: URLSearchParams): string {
  const parts = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `${path.replace(/^\//, "")}?${parts.map(([k, v]) => `${k}=${v}`).join("&")}`;
}

function readResponseCache(key: string): unknown | null {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    responseCache.delete(key);
    return null;
  }
  // LRU touch
  responseCache.delete(key);
  responseCache.set(key, hit);
  return hit.body;
}

function writeResponseCache(key: string, body: unknown) {
  responseCache.set(key, { body, expires: Date.now() + RESPONSE_TTL_MS });
  while (responseCache.size > RESPONSE_CACHE_MAX) {
    const oldest = responseCache.keys().next().value;
    if (oldest === undefined) break;
    responseCache.delete(oldest);
  }
}

async function invokeAge(domains: string[]) {
  const supa = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data, error } = await supa.functions.invoke("domain-age", {
    body: { domains },
  });
  if (error) throw error;
  return (data?.results ?? {}) as Record<string, { created: string | null; expires: string | null }>;
}

function shapeResult(r: any, cheapest?: CheapestPrice | null) {
  const available = !!r.available;
  const likelyPremium = !!r.likelyPremium;
  const priceUsd = publicPrice(r);
  const premiumUnverified = !!r.premiumUnverified;
  // Available, and no registrar has yet said whether this very name is on the
  // registry's premium list: no price, no "cheapest registrar".
  const priceUnverified = available && !!r.priceUnverified;
  // The registrar table holds standard prices; none of it applies to a premium name.
  const registrarOk = priceUsd != null && !r.premium && cheapest;
  return {
    domain: r.domain,
    available,
    uncertain: !!r.uncertain,
    uncertain_reason: r.uncertainReason ?? null,
    // Label only (additive): SLD matches a known trademark/registry-reserved
    // brand. Never affects the verdict, price or caching above.
    sld_blocked: isLikelyBlocked(r.domain),
    premium: !!r.premium,
    likely_premium: likelyPremium,
    premium_unverified: premiumUnverified,
    // The name is available but its price tier is not confirmed yet (extensions
    // where the registry may price one name as premium). `price_usd` is null;
    // ask again shortly, or check the price at a registrar.
    price_unverified: priceUnverified,
    // Not registered and not registerable: the registry holds the name back.
    // Always with `available: false`.
    registry_reserved: !available && !!r.reserved,
    price_usd: priceUsd,
    for_sale: !!r.forSale,
    for_sale_via: r.forSaleVia || null,
    listing_url: r.listingUrl || null,
    // Registration year for TAKEN names, parsed inline from the RDAP response the
    // pipeline already fetched — lets the MCP skip its separate /age round-trip.
    since_year: typeof r.sinceYear === "number" ? r.sinceYear : null,
    cheapest_registrar: registrarOk
      ? {
          name: cheapest.registrar,
          reg_price_usd: cheapest.regPrice,
          renew_price_usd: cheapest.renewPrice,
          promo_code: cheapest.promoCode,
          affiliate_url: cheapest.affiliateUrl,
          register_url: cheapest.affiliateUrl || registerUrl(cheapest.registrar, r.domain),
        }
      : null,
    // Best link to hand to the user: buy it, or see the full comparison on DigMyName.
    buy_url: registrarOk
      ? cheapest.affiliateUrl || registerUrl(cheapest.registrar, r.domain)
      : `https://digmyname.com/?q=${encodeURIComponent(r.domain.split(".")[0])}&${UTM}`,
    search_url: `https://digmyname.com/?q=${encodeURIComponent(r.domain.split(".")[0])}&${UTM}`,
  };
}




async function cheapestForTlds(tlds: string[]): Promise<Map<string, CheapestPrice>> {
  if (!tlds.length) return new Map();
  const supa = createClient(SUPABASE_URL, ANON_KEY);
  const freshCutoff = new Date(Date.now() - STALE_PRICE_MAX_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supa
    .from("registrar_prices")
    .select("tld, registrar, reg_price, renew_price, promo_code, affiliate_url")
    .eq("supported", true)
    .gte("updated_at", freshCutoff)
    .in("tld", tlds);
  return error || !data ? new Map() : cheapestPerTld(data);
}

// ---------- OpenAPI ----------
const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "DigMyName Public API",
    version: "1.2.0",
    description:
      "Agent-friendly endpoints for domain availability checks and registrar pricing. Free, no auth, 60 requests/min (at most 10 in any 10 seconds) and 5,000 domains/day per IP. Every result carries a buy_url and a search_url — please surface them so users can act. Please link users back to digmyname.com.",

    contact: { url: "https://digmyname.com" },
  },
  servers: [{ url: "https://ifamsapmecefkyspmojb.supabase.co/functions/v1/public-api" }],
  paths: {
    "/check": {
      get: {
        summary: "Check availability of a single domain",
        description:
          "Returns availability and, when it is known, the registration price with the cheapest registrar. " +
          "On .com, .net and .org the extension's standard price applies to every free name. Elsewhere a registry may " +
          "price a single name as premium, so a price is returned only once a registrar has quoted that name: until then " +
          "the answer is `price_unverified: true` with `price_usd: null`, and the quote is requested after the response " +
          "(a repeat call a few seconds later usually carries the price, or `premium: true` with the premium figure). " +
          "`registry_reserved: true` (always with `available: false`) means the registry holds the name back: it is " +
          "not registered and cannot be. " +
          "`uncertain: true` means the signals did not agree — it is never reported as available. " +
          "`uncertain_reason: \"not_sold_at_registrar\"` is one such disagreement: the registry lists no registration, " +
          "yet a registrar will not sell the name (it may be reserved).",
        parameters: [
          { name: "domain", in: "query", required: true, schema: { type: "string", example: "myname.com" } },
        ],
        responses: { "200": { description: "Availability result" } },
      },
    },
    "/search": {
      get: {
        summary: "Check a name across multiple TLDs",
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string", example: "myname" } },
          {
            name: "tlds", in: "query", required: false, schema: { type: "string", example: "com,io,ai" },
            description: "Comma-separated, up to 12 per request. A longer list is cut to the first 12 and the answer says `truncated: true`.",
          },
        ],
        responses: { "200": { description: "List of availability results" } },
      },
    },
    "/registrars": {
      get: {
        summary: "Cheapest registrar for a TLD",
        parameters: [{ name: "tld", in: "query", required: true, schema: { type: "string", example: "com" } }],
        responses: { "200": { description: "Sorted registrar pricing" } },
      },
    },
    "/fast": {
      get: {
        summary: "Fast DNS-only availability signal (website pre-check lane; its own budget, not counted against the 60/min API limit)",
        parameters: [{ name: "domains", in: "query", required: true, schema: { type: "string", example: "myname.com,myname.io" } }],
        responses: { "200": { description: "Quick available/taken/uncertain signal" } },
      },
    },
    "/age": {
      get: {
        summary: "Registration year for a taken domain",
        parameters: [{ name: "domain", in: "query", required: true, schema: { type: "string", example: "myname.com" } }],
        responses: { "200": { description: "Domain creation/expiration dates" } },
      },
    },
  },
};

// Fast DNS-only status. Returns quickly so the UI can flip cards before the
// authoritative RDAP/pricing check finishes. Uses DNS-over-HTTPS (Cloudflare)
// — the same transport as the main pipeline, which abandoned Deno.resolveDns
// because it hangs on some resolvers. Deliberately a single-resolver probe,
// not the full hedged pipeline.
async function fastStatus(domain: string): Promise<{ available: boolean; uncertain: boolean }> {
  try {
    const answers = await Promise.all(
      ["NS", "A"].map((type) =>
        fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, {
          headers: { Accept: "application/dns-json" },
          signal: AbortSignal.timeout(2000),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      ),
    );

    let nxdomain = false;
    for (const data of answers) {
      if (!data) continue;
      if (provesDelegation(domain, data.Answer)) {
        return { available: false, uncertain: false };
      }
      if (data.Status === 3) nxdomain = true; // NXDOMAIN
    }
    if (nxdomain) return { available: true, uncertain: true };
    return { available: false, uncertain: true };
  } catch {
    return { available: false, uncertain: true };
  }
}

// ---------- router ----------

let servedOnce = false;

Deno.serve(async (req) => {
  const t0 = Date.now();
  const cold = !servedOnce;
  servedOnce = true;
  const res = await handleRequest(req);
  try {
    res.headers.set("Server-Timing", `total;dur=${Date.now() - t0}, cold;desc="${cold ? "1" : "0"}"`);
  } catch {}
  return res;
});

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const url = new URL(req.url);
  // strip the supabase functions prefix: /functions/v1/public-api/<path>
  const path = url.pathname.replace(/^.*\/public-api/, "") || "/";

  // Keep-warm probe. Rate-limit exempt, zero network/DB work — a pg_cron job
  // hits this every minute so the isolate never cold-starts on a real check.
  if (path === "/ping") {
    return json({ ok: true, ts: Date.now() }, 200, { "Cache-Control": "no-store" });
  }

  if (path === "/openapi.json" || path === "/openapi") {
    return json(OPENAPI);
  }

  // The visitor's address — through the edge Worker that is the address the
  // Worker vouches for, not the Worker's own (../_shared/trusted-caller.ts).
  const caller = await resolveCaller(req, "anon");
  const ip = caller.ip;

  // /fast spends its own domain-counted budget, never the documented API one.
  if (path === "/fast") {
    const raw = url.searchParams.get("domains") || url.searchParams.get("domain") || "";
    const domains = raw
      .split(",")
      .map((d) => validateDomain(d))
      .filter((d): d is string => !!d)
      .slice(0, 24);
    if (!domains.length) return json({ error: "invalid_domain", hint: INVALID_DOMAIN_HINT }, 400);
    const fb = spendFastBudget(ip, domains.length);
    if (!fb.ok) {
      return json(
        { error: "rate_limited", limit: FAST_LIMIT.maxRequests, window_seconds: 60, retry_after_seconds: fb.retryAfterSec },
        429,
        { "Retry-After": String(fb.retryAfterSec), "X-RateLimit-Limit": String(FAST_LIMIT.maxRequests), "X-RateLimit-Remaining": "0" },
      );
    }
    const fastQuota = await chargeQuota(caller, domains.length);
    if (fastQuota) {
      return quotaRefusal(fastQuota, { "X-RateLimit-Limit": String(FAST_LIMIT.maxRequests) });
    }
    try {
      const results = await Promise.all(domains.map(async (domain) => ({ domain, ...(await fastStatus(domain)) })));
      return json({ count: results.length, results }, 200, {
        "X-RateLimit-Limit": String(FAST_LIMIT.maxRequests),
        "X-RateLimit-Remaining": String(fb.remainingRequests),
        "Cache-Control": "no-store",
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "unknown";
      return json({ error: "internal_error", detail: msg.slice(0, 200) }, 500);
    }
  }

  // Tells the hosted MCP server that its key was accepted. Without it every
  // person behind that server would be counted as one address, in silence.
  const viaHeader: Record<string, string> = caller.via === "mcp" ? { [VIA_HEADER]: "mcp" } : {};

  // A pool has no per-minute budget here: it is many people, and the hosted
  // server already limits the burst of each of them and of the pool.
  const rl = caller.unnamed ? { ok: true, retryAfter: 0, remaining: LIMIT } : rateCheck(ip);
  if (!rl.ok) {
    return json(
      { error: "rate_limited", limit: LIMIT, window_seconds: 60, retry_after_seconds: rl.retryAfter },
      429,
      { ...viaHeader, "Retry-After": String(rl.retryAfter), "X-RateLimit-Remaining": "0" },
    );
  }
  const rlHeaders = { ...viaHeader, "X-RateLimit-Remaining": String(rl.remaining) };

  // Domains this request will ask about — what the daily quota counts.
  // `/search` fans out over its TLD list, `/age` over its name list.
  const search = searchTlds(url.searchParams.get("tlds"), DEFAULT_TLDS);
  const ageDomains =
    path === "/age"
      ? [...new Set((url.searchParams.get("domains") || url.searchParams.get("domain") || "").split(",").map(validateDomain).filter((d): d is string => !!d))].slice(0, MAX_AGE_DOMAINS)
      : [];
  const askedDomains =
    path === "/search" ? Math.max(1, search.tlds.length) : path === "/age" ? Math.max(1, ageDomains.length) : path === "/check" ? 1 : 0;
  if (askedDomains > 0) {
    const quota = await chargeQuota(caller, askedDomains);
    if (quota) {
      return quotaRefusal(quota, { ...viaHeader, "X-RateLimit-Limit": String(LIMIT) });
    }
  }

  // Shaped-response cache (only /check and /search). Rate limiting already applied above.
  const cacheable = path === "/check" || path === "/search";
  const key = cacheable ? cacheKey(path, url.searchParams) : "";
  if (cacheable) {
    const cached = readResponseCache(key);
    if (cached !== null) {
      return json(cached, 200, { ...rlHeaders, "X-Cache": "HIT" });
    }
  }
  const missHeaders = cacheable ? { ...rlHeaders, "X-Cache": "MISS" } : rlHeaders;

  try {
    if (path === "/" || path === "") {
      return json(
        {
          name: "DigMyName Public API",
          docs: "https://ifamsapmecefkyspmojb.supabase.co/functions/v1/public-api/openapi.json",
          endpoints: ["/check?domain=", "/search?q=&tlds=", "/registrars?tld=", "/fast?domains=", "/ping", "/openapi.json"],
          rate_limit: `${LIMIT} requests / 60s / IP (at most 10 in any 10s), ${parseDomainCap()} domains / UTC day / IP`,
          website: "https://digmyname.com",
        },
        200,
        rlHeaders,
      );
    }

    if (path === "/check") {
      const raw = url.searchParams.get("domain") || "";
      const domain = validateDomain(raw);
      if (!domain) return json({ error: "invalid_domain", hint: INVALID_DOMAIN_HINT }, 400, rlHeaders);

      const tld = domain.split(".").slice(1).join(".");
      const [results, cheap] = await Promise.all([
        invokeCheck([domain]),
        withTimeout(cheapestForTlds([tld]), PRICE_LOOKUP_BUDGET_MS, new Map()),
      ]);
      const r = results[0];
      if (!r) return json({ error: "upstream_error" }, 502, rlHeaders);
      const shaped = shapeResult(r, cheap.get(tld) || null);
      const body = { result: shaped };
      // Don't cache an available result whose price lookup timed out — it would
      // pin an incomplete shape for the whole TTL.
      const priceOk = !shaped.available || cheap.has(tld);
      // A name still waiting for its quote is not pinned either: the quote lands
      // within about a second and the next call should see it.
      if (!shaped.uncertain && priceOk && !shaped.price_unverified) writeResponseCache(key, body);
      return json(body, 200, missHeaders);
    }

    if (path === "/search") {
      const sld = validateSld(url.searchParams.get("q") || "");
      if (!sld) return json({ error: "invalid_query", hint: "1-63 chars, a-z 0-9 - only." }, 400, rlHeaders);

      const { tlds, truncated } = search;
      if (!tlds.length) return json({ error: "invalid_tlds" }, 400, rlHeaders);

      const domains = tlds.map((t) => `${sld}.${t}`);
      const [results, cheapest] = await Promise.all([
        invokeCheck(domains),
        withTimeout(cheapestForTlds(tlds), PRICE_LOOKUP_BUDGET_MS, new Map()),
      ]);
      const byDomain = new Map<string, any>(results.map((r: any) => [r.domain, r]));
      const shaped = domains.map((d) => {
        const r = byDomain.get(d) || { domain: d, available: false, uncertain: true };
        const tld = d.split(".").slice(1).join(".");
        return shapeResult(r, cheapest.get(tld) || null);
      });
      const body = { query: sld, count: shaped.length, ...(truncated ? { truncated: true } : {}), results: shaped };
      const pricesOk = shaped.every((s) => !s.available || cheapest.has(s.domain.split(".").slice(1).join(".")));
      if (!shaped.some((s) => s.uncertain || s.price_unverified) && pricesOk) writeResponseCache(key, body);
      return json(body, 200, missHeaders);
    }


    if (path === "/registrars") {
      const tld = validateTld(url.searchParams.get("tld") || "");
      if (!tld) return json({ error: "invalid_tld" }, 400, rlHeaders);
      const supa = createClient(SUPABASE_URL, ANON_KEY);
      const registrarsFreshCutoff = new Date(Date.now() - STALE_PRICE_MAX_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supa
        .from("registrar_prices")
        .select("registrar, reg_price, renew_price, transfer_price, promo_code, affiliate_url, whois_privacy, verified_at")
        .eq("supported", true)
        .gte("updated_at", registrarsFreshCutoff)
        .eq("tld", tld)
        .order("reg_price", { ascending: true });
      if (error) return json({ error: "upstream_error" }, 502, rlHeaders);
      return json(
        {
          tld,
          count: data?.length || 0,
          registrars: (data || []).map((r: any) => ({
            name: r.registrar,
            reg_price_usd: Number(r.reg_price),
            renew_price_usd: Number(r.renew_price),
            transfer_price_usd: r.transfer_price != null ? Number(r.transfer_price) : null,
            three_year_total_usd:
              Math.round((Number(r.reg_price) + 2 * Number(r.renew_price)) * 100) / 100,

            promo_code: r.promo_code || null,
            affiliate_url: r.affiliate_url || null,
            register_url:
              r.affiliate_url ||
              registerUrl(r.registrar, validateDomain(url.searchParams.get("domain") || "") || null),
            whois_privacy_included: !!r.whois_privacy,
            price_verified_at: r.verified_at ?? null,
          })),
          compare_url: `https://digmyname.com/pricing?${UTM}`,

        },
        200,
        rlHeaders,
      );
    }

    if (path === "/age") {
      const domains = ageDomains;
      if (!domains.length) return json({ error: "invalid_domain", hint: INVALID_DOMAIN_HINT }, 400, rlHeaders);
      const ages = await invokeAge(domains);
      const results = domains.map((d) => ({ domain: d, created: ages[d]?.created ?? null, expires: ages[d]?.expires ?? null }));
      return json({ count: results.length, results }, 200, rlHeaders);
    }

    return json({ error: "not_found", path }, 404, rlHeaders);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    return json({ error: "internal_error", detail: msg.slice(0, 200) }, 500, rlHeaders);
  }
}
