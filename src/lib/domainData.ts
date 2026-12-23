import { invokeFunction } from "./backend";
import { isSecondLevelSuffix } from "../../supabase/functions/_shared/domain-name";
import { ON_REQUEST_TLDS, SEARCHABLE_TLDS } from "./searchableTlds";

/** A curated extension. Deliberately nothing else: prices come from the live
 *  registrar table (`registrar_prices`) and card attributes from real verdicts,
 *  never from a static seed — a seed price here once contradicted /pricing on
 *  the very first click of the TLD picker. */
export interface TLD {
  extension: string;
}

/** The curated extensions, in authority order. The list itself lives in
 *  searchableTlds.ts so Node-side build code can read it without pulling in
 *  the Supabase client this module imports. */
export const TLD_LIST: TLD[] = SEARCHABLE_TLDS.map((extension) => ({ extension }));

/** Authority rank per TLD = its index in the curated TLD_LIST (lower = more
 *  authoritative). Immutable for a given extension, so sorting on it never
 *  reorders rows as availability/pricing data arrives. */
export const TLD_RANK: Record<string, number> = Object.fromEntries(TLD_LIST.map((t, i) => [t.extension, i]));

/** Prefixes for the "also search variations" toggle. A fixed list, not a model —
 *  the toggle's label names them so nobody has to guess what it does. */
export const VARIATION_PREFIXES = ["get", "my", "the", "app", "pro", "hub", "lab", "try", "go", "use"];

/** How many of those prefixes the toggle actually searches. Used by the label too,
 *  so the control can never promise a different set than it runs. */
export const VARIATION_COUNT = 5;

export interface DomainResult {
  domain: string;
  tld: TLD;
  available: boolean;
  checking?: boolean;
  /** True while only the fast DNS pre-check has answered; an authoritative verdict is still pending. Distinct from `uncertain` (which means "we tried hard and failed"). Client-side only — never returned by the backend. */
  provisional?: boolean;
  /** GoDaddy real price in dollars, if available */
  gdPrice?: number;
  /** Confirmed premium / aftermarket via GoDaddy pricing */
  premium?: boolean;
  /** Registrar-quoted renewal for a confirmed premium name (with `premium` + `gdPrice`). */
  premiumRenewPrice?: number;
  /** Heuristic: likely registered or aftermarket even if APIs say otherwise */
  likelyPremium?: boolean;
  /** Backend split-state: registerable (RDAP-404 + NXDOMAIN agree) but premium-tier
   *  price was not confirmed this request. available:true with NO price; UI shows
   *  "premium — Check price", never a $ figure. */
  premiumUnverified?: boolean;
  /** Backend: available, but no registrar has yet quoted this very name on an
   *  extension whose registry may price one name as premium. No $ figure may be
   *  shown — not the extension's standard price either. Not a premium suspect:
   *  the card says "Check price" without the premium mark. Cleared by the price
   *  follow-up (`quotePrices`). */
  priceUnverified?: boolean;
  /** Client-only: a price follow-up for this row is on its way (or the edge has
   *  not answered yet). The card says "Checking price…" instead of "Check price". */
  pricePending?: boolean;
  /** Backend: the registry holds the name back — not registered, and it cannot
   *  be. Always with available:false; the card says "Reserved by the registry". */
  reserved?: boolean;
  /** APIs disagreed or failed — treat with caution */
  uncertain?: boolean;
  /** Deterministic cause of uncertainty: `brand_protected` (trademark/registry-reserved),
   *  `budget_timeout` (our own request budget expired — NOT a registry failure), or
   *  `not_sold_at_registrar` (the registry lists no registration, yet a registrar
   *  will not sell the name — two sources that do not agree; never "taken"). */
  uncertainReason?: "brand_protected" | "budget_timeout" | "registry_throttled" | "not_sold_at_registrar";
  /** Client-only: the batch that owned this row never reached the backend (503 /
   *  network error). Distinct from `uncertain` (backend reached, verdict
   *  inconclusive). Renders "couldn't reach — Retry"; cleared on retry. Never
   *  persisted or returned by the backend. */
  reachFailed?: boolean;
  /** Label only: SLD matches a known trademark/registry-reserved brand. Set on
   *  every card in a brand class (available/taken/uncertain) so the UI can tag
   *  them consistently. Never affects the verdict shown. */
  sldBlocked?: boolean;
  /** Registered but parked on a marketplace (Sedo, Dan, Afternic, …). */
  forSale?: boolean;
  forSaleVia?: string;
  listingUrl?: string;
}

/** Lookup for a TYPED extension. Wider than TLD_LIST on purpose: an on-request
 *  extension (`.shop`) is not in the default grid, but typing `acme.shop` must
 *  still produce a card — an honest "Couldn't verify" beats pretending we never
 *  heard of the zone. Everything else still falls through to `unsupportedTld`. */
const tldMap = new Map(
  [...SEARCHABLE_TLDS, ...ON_REQUEST_TLDS].map((extension) => [extension, { extension } as TLD]),
);

/** What a raw query actually resolves to. Exported because the UI has to say so:
 *  typing `acme.zone` searches `acme` across the curated list and checks nothing
 *  at all for `.zone`, and a result summary that still calls itself "acme.zone"
 *  is a claim about a name nobody looked up. */
export interface ParsedQuery {
  /** The label that is searched, e.g. `acme` for `acme.zone`. Empty when there is nothing to search. */
  base: string;
  /** A typed extension we do track: pinned to the top of the results. */
  typedTld: TLD | null;
  /** A typed extension we do NOT track, verbatim and without the dot. Nothing is checked for it. */
  unsupportedTld: string | null;
  /** The label searched is not what was typed: letters outside a–z were folded or dropped. */
  rewritten?: true;
  /** Why nothing is searched although something was typed. */
  problem?: "no_letters" | "too_long" | "reserved_hyphens";
}

/** A pasted URL or address → its host: scheme, login, port, path and query go. */
const hostOf = (raw: string) =>
  raw.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0].replace(/^.*@/, "").replace(/:\d*$/, "");

export function parseQuery(query: string): ParsedQuery {
  const empty: ParsedQuery = { base: "", typedTld: null, unsupportedTld: null };
  const typed = query.trim();
  if (!typed) return empty;

  // Letters outside a–z: accents fold to their base letter (münchen → munchen),
  // anything else drops out. Either way the visitor is told what was searched.
  const host = hostOf(typed.toLowerCase());
  const rewritten = /[^\p{ASCII}]/u.test(host);
  const clean = (label: string) => label.normalize("NFKD").replace(/[^a-z0-9-]/g, "");

  const labels = host.split(".").filter((l) => l.trim());
  if (labels.length > 2 && labels[0] === "www") labels.shift();
  let base = clean(labels[0] ?? "");
  let typedTld: TLD | null = null;
  let unsupportedTld: string | null = null;
  if (labels.length >= 2) {
    // The name is the label right before the extension: `mail.acme.com` is
    // about `acme`, and `acme.co.uk` ends in one extension, not two labels.
    const lastTwo = labels.slice(-2).map(clean).join(".");
    const last = labels[labels.length - 1].trim();
    const extension = labels.length > 2 && isSecondLevelSuffix(lastTwo) ? lastTwo : clean(last) || last;
    base = clean(labels[labels.length - 1 - extension.split(".").length]);
    typedTld = tldMap.get(extension) ?? null;
    if (!typedTld) unsupportedTld = extension;
  }
  // A hyphen cannot open or close a label; "my-" is a name still being typed.
  base = base.replace(/^-+|-+$/g, "");
  if (!base) return rewritten ? { ...empty, problem: "no_letters" } : empty;
  if (base.length > 63) return { ...empty, problem: "too_long" };
  // Hyphens in positions 3–4 are reserved for encoded names (xn--).
  if (/^..--/.test(base) && !base.startsWith("xn--")) return { ...empty, problem: "reserved_hyphens" };
  return { base, typedTld, unsupportedTld, ...(rewritten ? { rewritten: true } : {}) };
}

/** Generate domain list with placeholder availability (all unknown/checking) */
export function generateDomainList(query: string, withVariations = false, allowedTlds?: Set<string>): DomainResult[] {
  const { base: q, typedTld } = parseQuery(query);
  if (!q) return [];

  const names = withVariations
    ? [q, ...VARIATION_PREFIXES.slice(0, VARIATION_COUNT).map((p) => p + q).filter((n) => n.length <= 63)]
    : [q];
  const results: DomainResult[] = [];

  const baseTlds = allowedTlds && allowedTlds.size > 0
    ? TLD_LIST.filter((t) => allowedTlds.has(t.extension))
    : TLD_LIST;

  // If user typed a specific TLD, make sure it's included and listed first.
  const tlds = typedTld
    ? [typedTld, ...baseTlds.filter((t) => t.extension !== typedTld!.extension)]
    : baseTlds;

  for (const name of names) {
    for (const tld of tlds) {
      results.push({
        domain: `${name}.${tld.extension}`,
        tld,
        available: false,
        checking: true,
      });
    }
  }

  return results;
}

/** Fast DNS-only pre-check via public API. Returns in ~30-80ms so cards can
 *  flip to a preliminary state before the authoritative RDAP/pricing check. */
export async function checkDomainsFast(
  domains: string[],
  signal?: AbortSignal
): Promise<Map<string, FastInfo>> {
  const resultMap = new Map<string, FastInfo>();
  if (!domains.length) return resultMap;

  try {
    const base = import.meta.env.VITE_SUPABASE_URL ?? "";
    if (!base) return resultMap;
    const url = `${base.replace(/\/$/, "")}/functions/v1/public-api/fast?domains=${encodeURIComponent(domains.join(","))}`;
    const res = await fetch(url, { headers: { accept: "application/json" }, signal });
    if (!res.ok) return resultMap;
    const data = await res.json();
    for (const r of data.results ?? []) {
      resultMap.set(r.domain, { available: !!r.available, uncertain: !!r.uncertain });
    }
  } catch (err) {
    // A superseded search aborting its own probes is expected, not a failure.
    if (import.meta.env.DEV && !signal?.aborted) console.error("Fast check failed:", err);
  }

  return resultMap;
}

/** Fast-probe verdict shape as returned by `/public-api/fast`. */
export interface FastInfo {
  available: boolean;
  uncertain: boolean;
}

/** Merge a fast DNS-only answer into a result row.
 *
 *  The fast probe is a PRE-check: it may only fill in a row that is still
 *  waiting for its authoritative verdict. Two rules keep it honest:
 *   1. A row that has already left Checking (authoritative batch, or the
 *      session cache) is never touched. The /fast chunk and the authoritative
 *      batch race each other, and on a cold isolate the fast chunk can land
 *      LAST (measured live 2026-09-08: authoritative 0.9-1.9 s, slowest fast
 *      chunk 2.3 s). Letting it write `uncertain:true` over a confirmed
 *      available:true turned ten confirmed cards into "Couldn't verify -
 *      sources disagreed" with nothing left in flight to correct them.
 *   2. An uncertain fast answer (NXDOMAIN -> available:true + uncertain:true)
 *      is not a verdict the user may see: the row stays in Checking untouched
 *      until the authoritative batch confirms it.
 *  Returns the SAME object when nothing changes, so a caller can detect a
 *  confident flip by identity. */
export function applyFastVerdict(row: DomainResult, info: FastInfo): DomainResult {
  if (!row.checking) return row;
  if (info.uncertain) return row;
  return { ...row, available: info.available, uncertain: false, checking: false, provisional: true };
}

export interface AvailabilityInfo {
  available: boolean;
  price?: number;
  premium?: boolean;
  premiumRenewPrice?: number;
  likelyPremium?: boolean;
  premiumUnverified?: boolean;
  priceUnverified?: boolean;
  reserved?: boolean;
  uncertain?: boolean;
  uncertainReason?: "brand_protected" | "budget_timeout" | "registry_throttled" | "not_sold_at_registrar";
  sldBlocked?: boolean;
  forSale?: boolean;
  forSaleVia?: string;
  listingUrl?: string;
}

/**
 * A result row after an authoritative answer. One mapping for the search wave,
 * the price lane and Retry, so a field the backend adds cannot reach one of
 * them and miss another.
 *
 * `awaitingQuote`: the caller will ask a registrar for this row's price next,
 * so a row that came back without one says "Checking price…" in the meantime.
 */
export function applyVerdict(row: DomainResult, info: AvailabilityInfo, opts?: { awaitingQuote?: boolean }): DomainResult {
  return {
    ...row,
    available: info.available,
    checking: false,
    provisional: false,
    gdPrice: info.price,
    premiumRenewPrice: info.premiumRenewPrice,
    premium: info.premium,
    likelyPremium: info.likelyPremium,
    premiumUnverified: info.premiumUnverified,
    priceUnverified: info.priceUnverified,
    pricePending: opts?.awaitingQuote === true && info.available && !info.uncertain && info.priceUnverified === true,
    reserved: info.reserved,
    uncertain: info.uncertain,
    uncertainReason: info.uncertainReason,
    sldBlocked: info.sldBlocked,
    forSale: info.forSale,
    forSaleVia: info.forSaleVia,
    listingUrl: info.listingUrl,
    reachFailed: false,
  };
}

/** Discriminated availability response. `ok:false` means the batch never reached
 *  the backend (edge error / 503 / thrown) — distinct from a reached response that
 *  simply lacks a given domain. The frontend uses `ok` to decide between "retry"
 *  (unreachable) and leaving a row's state untouched. */
export interface AvailabilityResponse {
  ok: boolean;
  results: Map<string, AvailabilityInfo>;
}

/** Check real availability via edge function. Returns { ok, results }: ok=false
 *  when the batch failed to reach the backend, so callers can show Retry instead
 *  of an eternal spinner. */
export async function checkDomainsAvailability(
  domains: string[],
  signal?: AbortSignal,
  opts?: {
    /** Ask for the registry-premium status of these names (one third-signal call each). */
    verifyPremium?: boolean;
    /** The price follow-up: these names came back `priceUnverified`; have a
     *  registrar quote them, in one bulk call, and wait for it. */
    quotePrices?: boolean;
  }
): Promise<AvailabilityResponse> {
  const results = new Map<string, AvailabilityInfo>();

  try {
    const { data, error } = await invokeFunction<{ results?: ({ domain: string } & AvailabilityInfo)[] }>("check-domains", {
      body: opts?.verifyPremium ? { domains, verifyPremium: true } : opts?.quotePrices ? { domains, quotePrices: true } : { domains },
      signal,
    });

    if (error) {
      // A superseded search aborting its own batch is expected, not a failure.
      if (import.meta.env.DEV && !signal?.aborted) console.error("Edge function error:", error);
      return { ok: false, results };
    }

    if (data?.results) {
      for (const r of data.results) {
        results.set(r.domain, {
          available: r.available,
          price: r.price,
          premium: r.premium,
          premiumRenewPrice: r.premiumRenewPrice,
          likelyPremium: r.likelyPremium,
          premiumUnverified: r.premiumUnverified,
          priceUnverified: r.priceUnverified,
          reserved: r.reserved,
          uncertain: r.uncertain,
          uncertainReason: r.uncertainReason,
          sldBlocked: r.sldBlocked,
          forSale: r.forSale,
          forSaleVia: r.forSaleVia,
          listingUrl: r.listingUrl,
        });
      }
    }

    return { ok: true, results };
  } catch (err) {
    if (import.meta.env.DEV && !signal?.aborted) console.error("Failed to check domains:", err);
    return { ok: false, results };
  }
}

// Keep old function for backwards compat but deprecated
export function generateResults(query: string): DomainResult[] {
  return generateDomainList(query);
}

/** Trusted display price, or null when no trusted DB price exists.
 *  A missing DB price must NOT fall back to the static seed price — that
 *  fabricates a $ for an (registrar,tld) pair we can't confirm. */
export function resolveDisplayPrice(
  dbRegPrice: number | null | undefined
): number | null {
  return dbRegPrice ?? null;
}
