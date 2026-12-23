/** Pure text and input rules of the MCP server: no network, no SDK. */
import { domainToASCII } from "node:url";

export interface CheapestRegistrar {
  name: string;
  reg_price_usd: number | null;
  /** Yearly price after the first year (API of December 2026 and later). */
  renew_price_usd?: number | null;
  /** The first-year price holds only with this code. */
  promo_code?: string | null;
}

export interface DomainResult {
  domain: string;
  available: boolean;
  uncertain?: boolean;
  uncertain_reason?: string | null;
  premium?: boolean;
  likely_premium?: boolean;
  /** Available, but no registrar has confirmed that the standard price applies to this very name. */
  price_unverified?: boolean;
  /** Not registered and not registrable: the registry holds the name back. */
  registry_reserved?: boolean;
  price_usd?: number | null;
  for_sale?: boolean;
  for_sale_via?: string | null;
  listing_url?: string | null;
  cheapest_registrar?: CheapestRegistrar | null;
  buy_url?: string | null;
  search_url?: string | null;
  since_year?: number | null;
}

export interface RegistrarRow {
  name: string;
  reg_price_usd: number | null;
  renew_price_usd?: number | null;
  transfer_price_usd?: number | null;
  three_year_total_usd?: number | null;
  promo_code?: string | null;
  register_url?: string | null;
  price_verified_at?: string | null;
}

/** The API answers for at most this many extensions per request. */
export const TLDS_PER_REQUEST = 12;
export const MAX_TLDS = 60;
/** Same threshold as the site's renewal warning. */
const RENEWAL_JUMP = 1.8;

/** A pasted URL → its host. `www.` goes only when a whole domain is left: `www.com` is a name of its own. */
export function normalizeDomain(input: string): string {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/)[0]
    .split("@")
    .pop()!
    .split(":")[0]
    .replace(/\.$/, "");
  const bare = /^www\.[^.]+\./.test(host) ? host.slice(4) : host;
  // münchen.de → xn--mnchen-3ya.de; plain names come back unchanged, unusable ones empty.
  return domainToASCII(bare) || bare;
}

/** The domain to ask about, or an error that says what to do instead. */
export function requireDomain(input: string): string {
  const domain = normalizeDomain(input);
  if (!domain) throw new Error("No domain given. Pass a full name such as acme.com.");
  if (!domain.includes(".")) {
    throw new Error(`"${domain}" has no extension. Pass a full domain such as ${domain}.com, or use search_domains to check "${domain}" across extensions.`);
  }
  return domain;
}

/** "My Idea" → "myidea", "acme.com" → "acme": one word, no extension. */
export function requireName(input: string): string {
  const compact = normalizeDomain(input.replace(/\s+/g, ""));
  const name = compact.split(".")[0];
  if (!name) throw new Error("No name given. Pass one word such as acme.");
  return name;
}

/** ".com, .io dev" → ["com","io","dev"]; anything over the cap is reported, never dropped in silence. */
export function parseTlds(input: string | undefined): { tlds: string[]; dropped: string[] } {
  const all = [
    ...new Set(
      (input ?? "")
        .toLowerCase()
        .split(/[\s,;]+/)
        .map((t) => t.replace(/^\.+/, ""))
        .filter(Boolean),
    ),
  ];
  return { tlds: all.slice(0, MAX_TLDS), dropped: all.slice(MAX_TLDS) };
}

export function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

export function money(n: number | null | undefined): string {
  return typeof n === "number" ? `$${n.toFixed(2)}` : "n/a";
}

export function yearFromIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const y = Number(iso.slice(0, 4));
  return Number.isFinite(y) && y > 1980 ? y : null;
}

const UNKNOWN_REASONS: Record<string, string> = {
  not_sold_at_registrar: "the registry lists no owner, but a registrar will not sell it; it may be reserved",
  brand_protected: "it matches a protected brand, and registries often block those",
  registry_throttled: "the registry is refusing queries right now; ask again in a minute",
  budget_timeout: "the check ran out of time; ask again",
};

function unknownReason(r: DomainResult): string {
  return UNKNOWN_REASONS[r.uncertain_reason ?? ""] ?? "the sources did not settle it; ask again or check at a registrar";
}

function statusLabel(r: DomainResult): string {
  if (r.uncertain) return `UNKNOWN (${unknownReason(r)})`;
  if (!r.available) {
    if (r.registry_reserved) return "RESERVED BY THE REGISTRY (not registered, and cannot be registered)";
    return r.for_sale ? "TAKEN (listed for sale)" : "TAKEN";
  }
  if (r.premium) return "AVAILABLE (premium)";
  if (r.likely_premium) return "AVAILABLE (likely premium, the real price may differ)";
  return "AVAILABLE";
}

/** "Spaceship $4.18 first year with code COM67, then $6.73/yr": the renewal belongs next to the promo. */
function cheapestLine(c: CheapestRegistrar): string {
  const code = c.promo_code ? ` with code ${c.promo_code}` : "";
  const renewal = typeof c.renew_price_usd === "number" ? `, then ${money(c.renew_price_usd)}/yr` : "";
  return `  cheapest: ${c.name} ${money(c.reg_price_usd)} first year${code}${renewal}`;
}

export function formatResult(r: DomainResult): string {
  const parts = [`${r.domain} — ${statusLabel(r)}`];

  if (r.uncertain) {
    parts.push("  treat as not available until confirmed");
  } else if (r.available) {
    if (r.price_unverified) {
      // Never omit this line: a missing price reads as "nothing to say", and an
      // agent would fill the gap with the extension's standard price.
      parts.push("  price not confirmed (may be premium) — check at registrar");
    } else if (r.cheapest_registrar) {
      parts.push(cheapestLine(r.cheapest_registrar));
    } else if (typeof r.price_usd === "number") {
      parts.push(`  price: ${money(r.price_usd)} first year`);
    }
    if (r.buy_url && r.buy_url !== r.search_url) parts.push(`  buy: ${r.buy_url}`);
  } else {
    if (r.for_sale && r.listing_url) {
      parts.push(`  for sale via ${r.for_sale_via ?? "marketplace"}: ${r.listing_url}`);
    }
    if (typeof r.since_year === "number") parts.push(`  registered since: ${r.since_year}`);
  }

  if (r.search_url) parts.push(`  compare: ${r.search_url}`);
  return parts.join("\n");
}

/** One compact line-group per name; the shared comparison link is printed once at the end. */
export function formatSearch(name: string, results: DomainResult[], notes: string[] = []): string {
  const rows = results.map((r) => ({ ...r, search_url: null, buy_url: r.buy_url === r.search_url ? null : r.buy_url }));
  const groups: Array<[string, DomainResult[]]> = [
    ["AVAILABLE", rows.filter((r) => r.available && !r.uncertain)],
    ["TAKEN", rows.filter((r) => !r.available && !r.uncertain)],
  ];
  const blocks = groups
    .filter(([, list]) => list.length > 0)
    .map(([label, list]) => [`${label} (${list.length}):`, ...list.map(formatResult)].join("\n"));

  const unknown = rows.filter((r) => r.uncertain);
  if (unknown.length) {
    blocks.push(
      [`UNKNOWN (${unknown.length}), treat as not available until confirmed:`, ...unknown.map((r) => `${r.domain} — ${unknownReason(r)}`)].join("\n"),
    );
  }
  if (!blocks.length) blocks.push("No conclusive results.");
  if (notes.length) blocks.push(notes.join("\n"));
  blocks.push(`Full comparison: https://digmyname.com/?q=${encodeURIComponent(name)}`);
  return blocks.join("\n\n");
}

export function formatRegistrars(tld: string, rows: RegistrarRow[]): string {
  if (!rows.length) return `No current prices for .${tld}. See https://digmyname.com/pricing`;
  const lines = rows.map((r) => {
    const reg = r.reg_price_usd;
    const renew = r.renew_price_usd;
    const jump = typeof reg === "number" && typeof renew === "number" && reg > 0 ? renew / reg : 0;
    const bits = [
      `${r.name}: ${money(reg)} first year${r.promo_code ? ` with code ${r.promo_code}` : ""}`,
      typeof renew === "number" ? `renews at ${money(renew)}/yr${jump >= RENEWAL_JUMP ? ` (${jump.toFixed(1)}× the first year)` : ""}` : null,
      typeof r.transfer_price_usd === "number" ? `transfer ${money(r.transfer_price_usd)}` : null,
      typeof r.three_year_total_usd === "number" ? `3 years ${money(r.three_year_total_usd)}` : null,
      r.price_verified_at ? `checked ${r.price_verified_at.slice(0, 10)}` : null,
    ].filter(Boolean);
    return `${bits.join(" · ")}${r.register_url ? `\n  ${r.register_url}` : ""}`;
  });
  const totals = rows.filter((r): r is RegistrarRow & { three_year_total_usd: number } => typeof r.three_year_total_usd === "number");
  const best = totals.length > 1 ? totals.reduce((a, b) => (b.three_year_total_usd < a.three_year_total_usd ? b : a)) : null;
  return [
    `.${tld} standard prices, cheapest first year first (a premium name costs more):`,
    ...lines,
    ...(best ? ["", `Cheapest over 3 years: ${best.name}, ${money(best.three_year_total_usd)}`] : []),
    "",
    "Full table: https://digmyname.com/pricing",
  ].join("\n");
}
