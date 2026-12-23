/** Pure rules of the public API, apart from index.ts so they can be tested without a server. */

/** One `/search` answers for at most this many extensions. */
export const MAX_SEARCH_TLDS = 12;
/** One `/age` answers for at most this many names. */
export const MAX_AGE_DOMAINS = 50;

const normalize = (raw: string) => raw.trim().toLowerCase().replace(/^\./, "");
const TLD_RE = /^[a-z]{2,24}(?:\.[a-z]{2,24})?$/;

export function validateTld(raw: string): string | null {
  const t = normalize(raw);
  return TLD_RE.test(t) ? t : null;
}

/**
 * The extensions a `/search` will really check, and whether the caller's list
 * was longer. The daily quota is charged from this list, not from the raw
 * parameter: 50 requested extensions used to cost 50 while 12 were checked.
 */
export function searchTlds(param: string | null, defaults: readonly string[]): { tlds: string[]; truncated: boolean } {
  const raw = (param ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const valid = raw.length ? [...new Set(raw.map(validateTld).filter((t): t is string => !!t))] : [...defaults];
  return { tlds: valid.slice(0, MAX_SEARCH_TLDS), truncated: valid.length > MAX_SEARCH_TLDS };
}

interface PricedResult {
  available?: boolean;
  premium?: boolean;
  likelyPremium?: boolean;
  priceUnverified?: boolean;
  premiumUnverified?: boolean;
  price?: number;
}

/**
 * The price a caller may be shown, or null. A premium SUSPECT has none — the
 * real figure can be a thousand times the standard one. A premium the registrar
 * confirmed carries the registrar's own figure, and that is the one to show
 * (the pipeline marks it `likelyPremium` as well, which used to hide it).
 */
export function publicPrice(r: PricedResult): number | null {
  if (!r.available || r.priceUnverified || typeof r.price !== "number") return null;
  if (r.premium) return r.premiumUnverified ? null : r.price;
  return r.likelyPremium ? null : r.price;
}

export interface PriceRow {
  tld: string;
  registrar: string;
  reg_price: number | string;
  renew_price?: number | string | null;
  promo_code?: string | null;
  affiliate_url?: string | null;
}

export interface CheapestPrice {
  registrar: string;
  regPrice: number;
  renewPrice: number | null;
  promoCode: string | null;
  affiliateUrl: string | null;
}

/**
 * Lowest first-year price per extension. The renewal price and the promo code
 * travel with it: "$4.18" alone is misleading when it needs a code and the
 * second year costs $6.73.
 */
export function cheapestPerTld(rows: readonly PriceRow[]): Map<string, CheapestPrice> {
  const best = new Map<string, CheapestPrice>();
  for (const row of rows) {
    const regPrice = Number(row.reg_price);
    const known = best.get(row.tld);
    if (known && known.regPrice <= regPrice) continue;
    best.set(row.tld, {
      registrar: row.registrar,
      regPrice,
      renewPrice: row.renew_price == null ? null : Number(row.renew_price),
      promoCode: row.promo_code || null,
      affiliateUrl: row.affiliate_url ?? null,
    });
  }
  return best;
}
