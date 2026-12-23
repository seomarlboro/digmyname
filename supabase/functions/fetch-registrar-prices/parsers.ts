// Parsers for every price source, kept pure so they can be unit-tested against
// the HTML fixtures in ./fixtures (captured from the real pages, then trimmed).
//
// Sources and what each one is good for:
//   - tld-list.com API (`extension/get`, needs a subscription keypair): every
//     tracked registrar × TLD in one JSON call, promos, terms and ICANN fees
//     included. The primary source whenever the keys are configured; the
//     scrapers below are the fallback. (tld-list's pages sit behind a bot
//     challenge and its terms forbid scraping — only the API is used.)
//   - tldspy.com per-registrar pages (via Firecrawl markdown): ~17-18 core TLDs
//     per registrar. Its per-TLD pages are members-only, so it cannot fill the
//     long tail.
//   - Porkbun public catalog (JSON, no auth): every TLD.
//   - cfdomainpricing.com (JSON, no auth, rebuilt daily): Cloudflare's at-cost
//     price for every TLD Cloudflare sells.
//   - OVHcloud's public order catalog (its own API, JSON, no auth): every TLD it sells.
//   - Namecheap "full TLD list" page (server-rendered table, 50 TLDs).
//   - OVHcloud per-TLD pages: a schema.org FAQPage block with "Creating / Renewing /
//     Transferring your .tld" answers (since autumn 2026), or the older Astro-island
//     `tldPrices` JSON blob.
//   - GoDaddy per-TLD pages: server-rendered "Starting at <s>$regular</s> $promo /1st yr",
//     sometimes with "N-year purchase required".

import { MIN_TERM_YEARS } from "../_shared/min-term.ts";
import { registrarMoney } from "../_shared/money.ts";

export interface ParsedPrice {
  registrar: string;
  tld: string;
  reg_price: number;
  renew_price: number;
  transfer_price: number | null;
  /** Only some sources publish it; undefined leaves the stored value alone. */
  icann_fee?: number | null;
  /** First-year promo code the price depends on; none clears the stored one. */
  promo_code?: string | null;
  /** Free WHOIS privacy; undefined leaves the stored value alone. */
  whois_privacy?: boolean;
}

/** A price as a registrar writes it: "2,060.25" is two thousand, never 2. */
const price = (s: string | undefined | null): number | null => registrarMoney(s) ?? null;

/** The digits of a price inside a larger pattern, thousands separators included. */
const MONEY = String.raw`\d[\d,]*(?:\.\d+)?`;

export function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Tags and comments out, entities decoded, whitespace collapsed. */
export function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** All "$12.34" figures in a text, in order. */
export function dollarFigures(text: string): number[] {
  return [...text.matchAll(new RegExp(`\\$\\s*(${MONEY})`, "g"))].map((m) => price(m[1])).filter((n): n is number => n != null);
}

/* ── tldspy.com per-registrar page (Firecrawl markdown) ────────────────── */

/**
 * The extension a table cell names, or null when it is not a single label.
 * `.co.uk` is not `.co`: reading only the first label once wrote the .uk
 * family's prices over the real .com, .org, .co and .me rows.
 */
export function exactTld(cell: string): string | null {
  return cell.match(/(?:^|[^\w.-])\.([a-z0-9-]+)(?![\w-]|\.\w)/i)?.[1].toLowerCase() ?? null;
}

/**
 * Where no single year is sold, some registrars quote the whole first term
 * ("$160, renews at $80") and others quote per year. Our columns are per year,
 * so a quote that is exactly the term total is brought back to one.
 */
export function perYearRegistration(tld: string, reg: number, renew: number): number {
  const years = MIN_TERM_YEARS[tld];
  return years && Math.abs(reg - renew * years) < 0.01 ? renew : reg;
}

export function parseTldSpyMarkdown(markdown: string, registrar: string, tracked: ReadonlySet<string>): ParsedPrice[] {
  // The first exact row wins: a page that repeats an extension lower down does
  // not get to overwrite it.
  const results = new Map<string, ParsedPrice>();
  // TLDSpy uses markdown tables: | .com | $10.46 | $10.46 | $10.46 | ...
  for (const line of markdown.split("\n")) {
    if (!line.includes("|") || !line.includes("$")) continue;
    const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
    if (cells.length < 4) continue;
    const tld = exactTld(cells[0]);
    if (!tld || !tracked.has(tld) || results.has(tld)) continue;
    const prices = cells.slice(1).map((c) => price(c.match(new RegExp(MONEY))?.[0]));
    const regPrice = prices[0];
    const renewPrice = prices[1];
    const transferPrice = prices[2] ?? null;
    if (regPrice != null && renewPrice != null && regPrice > 0 && renewPrice > 0) {
      results.set(tld, { registrar, tld, reg_price: perYearRegistration(tld, regPrice, renewPrice), renew_price: renewPrice, transfer_price: transferPrice });
    }
  }
  return [...results.values()];
}

/* ── Porkbun public catalog (JSON) ─────────────────────────────────────── */

/**
 * `{ com: { registration: "11.81", renewal: "11.81", transfer: "11.81" }, inc: { renewal: "2,060.25", … } }`.
 * A row without a readable renewal is dropped: the renewal is the number people
 * come here for, and repeating the first-year price in its place invents it.
 */
export function parsePorkbunCatalog(pricing: unknown, tlds: Iterable<string>): ParsedPrice[] {
  const out: ParsedPrice[] = [];
  if (!pricing || typeof pricing !== "object") return out;
  for (const tld of tlds) {
    const v = (pricing as Record<string, Record<string, unknown> | undefined>)[tld];
    const reg = registrarMoney(v?.registration);
    const renew = registrarMoney(v?.renewal);
    if (!reg || !renew) continue;
    out.push({ registrar: "Porkbun", tld, reg_price: reg, renew_price: renew, transfer_price: registrarMoney(v?.transfer) ?? null });
  }
  return out;
}

/* ── Namecheap full TLD list (server-rendered HTML table) ──────────────── */

/**
 * Rows look like
 *   <td><a class="gb-tld-name …">.<!-- -->com<sup>*</sup></a></td>
 *   <td data-table-title="Register">…$11.28 Sale 25% off 1st year $14.98…</td>
 *   <td data-table-title="Renew">$18.48</td> <td data-table-title="Transfer">$11.48 …</td>
 *   <td data-table-title="ICANN Fee">$0.20</td>
 * The FIRST figure in a cell is the price you pay today (the sale price when
 * there is one; the struck regular price follows it).
 */
export function parseNamecheapTldList(html: string, tracked: ReadonlySet<string>): ParsedPrice[] {
  const out: ParsedPrice[] = [];
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
  for (const row of rows) {
    const nameHtml = row.match(/class="[^"]*gb-tld-name[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1];
    if (!nameHtml) continue;
    const tld = stripTags(nameHtml).replace(/[\s*]/g, "").replace(/^\./, "").toLowerCase();
    if (!tld || !tracked.has(tld)) continue;
    const cell = (title: string) => {
      const m = row.match(new RegExp(`<td[^>]*data-table-title="${title}"[^>]*>([\\s\\S]*?)<\\/td>`, "i"));
      return m ? stripTags(m[1]) : "";
    };
    const reg = dollarFigures(cell("Register"))[0];
    const renew = dollarFigures(cell("Renew"))[0];
    const transfer = dollarFigures(cell("Transfer"))[0] ?? null;
    const icann = dollarFigures(cell("ICANN Fee"))[0];
    if (reg == null || renew == null || reg <= 0 || renew <= 0) continue;
    out.push({ registrar: "Namecheap", tld, reg_price: reg, renew_price: renew, transfer_price: transfer, icann_fee: icann ?? null });
  }
  return out;
}

/**
 * The same Namecheap table as Firecrawl renders it in markdown:
 *   | .com* | gTLD | — | The King of domains | $11.28 Sale 25% off 1st year $14.98 | $18.48 | $11.48 Sale … | $0.20 | … |
 * Column order is fixed by the page: TLD, Type, Country, Description, Register, Renew, Transfer, ICANN Fee, Features.
 */
export function parseNamecheapMarkdown(markdown: string, tracked: ReadonlySet<string>): ParsedPrice[] {
  const out: ParsedPrice[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.replace(/\\\*/g, "*").trim());
    if (cells.length < 8) continue;
    const tld = cells[0].replace(/[\s*]/g, "").replace(/^\./, "").toLowerCase();
    if (!/^[a-z.]+$/.test(tld) || !tracked.has(tld)) continue;
    const reg = dollarFigures(cells[4])[0];
    const renew = dollarFigures(cells[5])[0];
    const transfer = dollarFigures(cells[6])[0] ?? null;
    const icann = dollarFigures(cells[7])[0];
    if (reg == null || renew == null || reg <= 0 || renew <= 0) continue;
    out.push({ registrar: "Namecheap", tld, reg_price: reg, renew_price: renew, transfer_price: transfer, icann_fee: icann ?? null });
  }
  return out;
}

/**
 * Which slice of `tlds` a rotating source scrapes this run. A source that costs
 * a paid call per TLD is spread over `parts` weekly runs; every TLD is still
 * re-verified well inside the 21-day quarantine window.
 */
export function rotationSlice<T>(items: readonly T[], runIndex: number, parts: number): T[] {
  if (parts <= 1) return [...items];
  const part = ((runIndex % parts) + parts) % parts;
  return items.filter((_, i) => i % parts === part);
}

/** ISO-week-ish counter that changes once per calendar week (UTC). */
export function weekIndex(now = new Date()): number {
  return Math.floor(now.getTime() / (7 * 24 * 60 * 60 * 1000));
}

/* ── OVHcloud per-TLD page ─────────────────────────────────────────────── */

/** Every schema.org Question on a page: name → answer text without tags. */
function faqAnswers(html: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const text = (o.acceptedAnswer as { text?: unknown } | undefined)?.text;
    if (o["@type"] === "Question" && typeof o.name === "string" && typeof text === "string") out.set(o.name.trim(), stripTags(text));
    Object.values(o).forEach(walk);
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      walk(JSON.parse(m[1]));
    } catch {
      /* one broken block does not hide the others */
    }
  }
  return out;
}

/**
 * Current pages answer in structured data:
 *   "Creating your .io domain name"     → "… Price : $62.99 $35.82"   (struck regular price, then today's)
 *   "Renewing your .io domain name"     → "… Price : $62.69 /year"
 *   "Transferring your .io domain name" → "Price : $50.69 …"
 * The question names the extension, so a redirect to another page yields nothing.
 */
function parseOvhFaq(html: string, tld: string): ParsedPrice | null {
  const faq = faqAnswers(html);
  const figure = (verb: string) => dollarFigures((faq.get(`${verb} your .${tld} domain name`) ?? "").split(/Price\s*:/)[1] ?? "").at(-1) ?? null;
  const reg = figure("Creating");
  const renew = figure("Renewing");
  if (!reg || !renew) return null;
  return { registrar: "OVHcloud", tld, reg_price: reg, renew_price: renew, transfer_price: figure("Transferring") };
}

/**
 * The older layout embeds, HTML-encoded, an Astro-island prop blob:
 *   "tld":[0,"agency"],"tldPrices":[0,{"installation":[0,{"formatted":[0,"$6.92"],"raw":[0,"6.92"],…}],
 *   "renewal":[0,{…"raw":[0,"30.09"]}],"transfer":[0,{…"raw":[0,"29.49"]}],…
 * `installation` is the first-year price with the current promotion applied.
 */
export function parseOvhTldPage(html: string, tld: string): ParsedPrice | null {
  const fromFaq = parseOvhFaq(html, tld);
  if (fromFaq) return fromFaq;
  const decoded = decodeHtmlEntities(html);
  const anchor = decoded.indexOf(`"tld":[0,"${tld}"],"tldPrices":[0,{`);
  if (anchor === -1) return null;
  const seg = decoded.slice(anchor, anchor + 8000);
  const raw = (key: string) => price(seg.match(new RegExp(`"${key}":\\[0,\\{"formatted":\\[0,"[^"]*"\\],"raw":\\[0,"([\\d.]+)"\\]`))?.[1]);
  const reg = raw("installation");
  const renew = raw("renewal");
  const transfer = raw("transfer");
  if (reg == null || renew == null || reg <= 0 || renew <= 0) return null;
  return { registrar: "OVHcloud", tld, reg_price: reg, renew_price: renew, transfer_price: transfer };
}

/* ── OVHcloud public order catalog (its own API) ───────────────────────── */

interface OvhPromotion { startDate?: string | null; endDate?: string | null; total?: { value?: number } | null }
interface OvhPricing { mode?: string; capacities?: string[]; interval?: number; price?: number; promotions?: OvhPromotion[] }

/** The JSON object that starts at `open`, by brace depth; strings are skipped. Null when it never closes. */
function jsonObjectAt(text: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) {
      for (i++; i < text.length && text.charCodeAt(i) !== 34; i++) if (text.charCodeAt(i) === 92) i++;
    } else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) return text.slice(open, i + 1);
  }
  return null;
}

/**
 * `GET /order/catalog/public/domain`: one plan per extension, prices in 1e-8 of
 * the catalog's currency. `create-default` is a standard name (premium names
 * have their own mode, with a placeholder price): the pricing that can be
 * installed is the first year, the renew-only one is every year after it. A
 * promotion counts only between its own dates.
 *
 * The answer is ~30 MB of JSON, so only the plans we track are parsed.
 */
export function parseOvhCatalog(text: string, tracked: ReadonlySet<string>, now = new Date()): ParsedPrice[] {
  const out = new Map<string, ParsedPrice>();
  if (!/"currencyCode":\s*"USD"/.test(text)) return [];
  const active = (p: OvhPromotion) =>
    (!p.startDate || new Date(p.startDate) <= now) && (!p.endDate || new Date(p.endDate) >= now) && typeof p.total?.value === "number";
  const amount = (p: OvhPricing | undefined): number | null => {
    if (!p || p.interval !== 12 || typeof p.price !== "number") return null;
    const promo = p.promotions?.find(active);
    return Math.round((promo?.total?.value ?? p.price) / 1e6) / 100;
  };
  for (const m of text.matchAll(/\{\s*"planCode":\s*"([a-z0-9-]+)"/g)) {
    const tld = m[1];
    if (!tracked.has(tld) || out.has(tld)) continue;
    let pricings: OvhPricing[] | undefined;
    try {
      pricings = JSON.parse(jsonObjectAt(text, m.index) ?? "null")?.pricings;
    } catch {
      continue;
    }
    if (!Array.isArray(pricings)) continue;
    const find = (mode: string, first: boolean) => pricings.find((p) => p.mode === mode && (p.capacities?.includes("installation") ?? false) === first);
    const reg = amount(find("create-default", true));
    const renew = amount(find("create-default", false));
    if (!reg || !renew) continue;
    out.set(tld, { registrar: "OVHcloud", tld, reg_price: reg, renew_price: renew, transfer_price: amount(find("transfer-default", true)) || null });
  }
  return [...out.values()];
}

/* ── Cloudflare at-cost prices (cfdomainpricing.com/prices.json) ───────── */

/** A row its publisher has not refreshed for this long is not a price we can date today. */
const CLOUDFLARE_MAX_AGE_DAYS = 14;

/** `{ com: { registration: 11.17, renewal: 11.17, updatedAt: "2026-12-22" }, … }`. */
export function parseCloudflarePrices(data: unknown, tracked: ReadonlySet<string>, now = new Date()): ParsedPrice[] {
  const out: ParsedPrice[] = [];
  if (!data || typeof data !== "object") return out;
  for (const [tld, v] of Object.entries(data as Record<string, Record<string, unknown> | null>)) {
    if (!tracked.has(tld)) continue;
    const reg = registrarMoney(v?.registration);
    const renew = registrarMoney(v?.renewal);
    const ageDays = (now.getTime() - new Date(String(v?.updatedAt)).getTime()) / 86_400_000;
    if (!reg || !renew || !(ageDays <= CLOUDFLARE_MAX_AGE_DAYS)) continue;
    out.push({ registrar: "Cloudflare", tld, reg_price: perYearRegistration(tld, reg, renew), renew_price: renew, transfer_price: null });
  }
  return out;
}

/* ── GoDaddy per-TLD page ──────────────────────────────────────────────── */

/**
 * Server-rendered marquee:
 *   <h1 data-cy="eyebrow">.agency Domain Names</h1> …
 *   Starting at <s>$47.99</s> $3.99 /1st yr            → reg 3.99, renew 47.99
 *   Starting at <s>$39.99</s> $0.01 /1st yr 3-year purchase required. Additional year(s) $39.99
 *                                                       → the promo needs a 3-year term, so the
 *                                                         standalone first-year price is the regular one
 * The struck figure is the regular price and what renewals cost.
 */
export function parseGodaddyTldPage(html: string, tld: string): ParsedPrice | null {
  const eyebrow = html.match(/data-cy="eyebrow"[^>]*>([\s\S]*?)<\/h1>/)?.[1];
  if (!eyebrow || stripTags(eyebrow).toLowerCase() !== `.${tld} domain names`) return null;
  const start = html.indexOf("Starting at");
  if (start === -1) return null;
  const block = html.slice(start, start + 2500);
  const struck = price(block.match(/<s>[\s\S]*?\$\s*([\d.,]+)[\s\S]*?<\/s>/)?.[1]);
  const promo = price(block.match(/text-purchase[\s\S]*?\$\s*([\d.,]+)/)?.[1]);
  const text = stripTags(block);
  const regular = struck ?? price(text.match(/Additional year\(s\)\s*\$\s*([\d.,]+)/)?.[1]) ?? promo ?? dollarFigures(text)[0] ?? null;
  if (regular == null || regular <= 0) return null;
  const termRequired = /purchase required/i.test(text);
  const firstYear = promo != null && !termRequired ? promo : regular;
  return { registrar: "GoDaddy", tld, reg_price: firstYear, renew_price: regular, transfer_price: null };
}

/* ── Merge ─────────────────────────────────────────────────────────────── */

/** Later sources override earlier ones for the same (registrar, tld): pass the registrar's own page after the aggregator. */
export function mergePrices(...lists: ParsedPrice[][]): ParsedPrice[] {
  const byKey = new Map<string, ParsedPrice>();
  for (const list of lists) {
    for (const p of list) {
      const key = `${p.registrar}|${p.tld}`;
      const prev = byKey.get(key);
      const merged: ParsedPrice = { ...p };
      // Keep what we already know (transfer price, ICANN fee, promo code, privacy) when the newer source doesn't say.
      if (prev) {
        if (merged.transfer_price === null) merged.transfer_price = prev.transfer_price;
        if (merged.icann_fee === undefined && prev.icann_fee !== undefined) merged.icann_fee = prev.icann_fee;
        if (merged.promo_code === undefined && prev.promo_code !== undefined) merged.promo_code = prev.promo_code;
        if (merged.whois_privacy === undefined && prev.whois_privacy !== undefined) merged.whois_privacy = prev.whois_privacy;
      }
      byKey.set(key, merged);
    }
  }
  return [...byKey.values()];
}

/**
 * The `registrar_prices` row for a freshly read price. The fee and the privacy
 * flag are facts about the registrar and survive a source that does not mention
 * them. A promo code belongs to the price it was published with, so a price that
 * arrives without one clears it — codes outlived their promotions for months.
 */
export function priceRow(p: ParsedPrice, now: string): Record<string, unknown> {
  const row: Record<string, unknown> = {
    registrar: p.registrar,
    tld: p.tld,
    reg_price: p.reg_price,
    renew_price: p.renew_price,
    transfer_price: p.transfer_price,
    promo_code: p.promo_code ?? null,
    supported: true,
    verified_at: now,
    updated_at: now,
  };
  if (p.icann_fee !== undefined) row.icann_fee = p.icann_fee;
  if (p.whois_privacy !== undefined) row.whois_privacy = p.whois_privacy;
  return row;
}

/* ── tld-list.com API: POST https://api.tld-list.com/v1/extension/get ──── */

/** tld-list registrar ids (their URL slugs, e.g. /registrars/ovh) → the names our table uses. */
export const TLDLIST_REGISTRARS: Readonly<Record<string, string>> = {
  porkbun: "Porkbun",
  namecheap: "Namecheap",
  godaddy: "GoDaddy",
  cloudflare: "Cloudflare",
  ovh: "OVHcloud",
  spaceship: "Spaceship",
};

type PriceType = "register" | "renewal" | "transfer";
const PRICE_TYPES: readonly PriceType[] = ["register", "renewal", "transfer"];

/** The documented `RegistrarPricing` object (https://tld-list.com/docs-api), the parts we read. */
export interface TldListRegistrar {
  id?: string;
  name?: string;
  /** Final retail prices, promos applied, as numeric strings. */
  prices?: Partial<Record<string, string>>;
  /** Regular prices; only present when a promo is active. */
  pricesOriginal?: Partial<Record<string, string>>;
  promos?: { code?: string; pricetype?: string[]; type?: string; amount?: string }[];
  /** Special terms keyed by id; `pricetype` says which prices they apply to. */
  terms?: Partial<Record<string, { pricetype?: string[]; count?: number }>>;
  notes?: { feeIcann?: { amount?: string; addedToListPrice?: boolean; pricetype?: string[] } };
  freeFeatures?: { name?: string }[];
}
export interface TldListExtension {
  name?: string;
  punycode?: string;
  registrars?: TldListRegistrar[];
  pricingUpdated?: string;
}

const appliesTo = (pricetype: string[] | undefined, type: PriceType) => !pricetype || pricetype.includes(type);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One row per (registrar we track, extension we track). Rules that keep the
 * stored numbers comparable with the registrars' own pages:
 *   - `prices.*` already have the promo applied; a promo that needs a
 *     multi-year term is not a first-year price, so `pricesOriginal.register`
 *     is stored instead (same rule as the GoDaddy page parser).
 *   - When tld-list added an ICANN fee to the final price, it is taken back out
 *     and stored in `icann_fee` (our table keeps the fee separate, like
 *     Namecheap's own list does). No fee note → `icann_fee` 0.
 *   - `promo_code` is the code of the promo that applies to registration, when
 *     the promo price is what we store.
 */
export function parseTldListExtensions(
  data: unknown,
  tracked: ReadonlySet<string>,
  registrars: Readonly<Record<string, string>> = TLDLIST_REGISTRARS,
): ParsedPrice[] {
  const out: ParsedPrice[] = [];
  if (!Array.isArray(data)) return out;
  for (const ext of data as TldListExtension[]) {
    const tld = String(ext?.punycode ?? ext?.name ?? "").toLowerCase();
    if (!tld || !tracked.has(tld) || !Array.isArray(ext.registrars)) continue;
    for (const r of ext.registrars) {
      const registrar = r?.id ? registrars[r.id] : undefined;
      if (!registrar || !r.prices) continue;
      const fee = r.notes?.feeIcann;
      const feeAmount = fee ? price(fee.amount) : null;
      const final: Partial<Record<PriceType, number | null>> = {};
      for (const t of PRICE_TYPES) {
        let v = price(r.prices[t]);
        if (v != null && feeAmount != null && fee?.addedToListPrice && appliesTo(fee.pricetype, t)) v = round2(v - feeAmount);
        final[t] = v;
      }
      const multiYear = r.terms?.multiYearPurchaseRequired;
      const promoNeedsTerm = multiYear != null && appliesTo(multiYear.pricetype, "register");
      let reg = final.register ?? null;
      let promoCode: string | null = null;
      if (promoNeedsTerm) {
        let regular = price(r.pricesOriginal?.register);
        if (regular != null && feeAmount != null && fee?.addedToListPrice && appliesTo(fee.pricetype, "register")) regular = round2(regular - feeAmount);
        reg = regular ?? final.renewal ?? reg;
      } else if (r.pricesOriginal?.register != null) {
        promoCode = r.promos?.find((p) => p.code && appliesTo(p.pricetype, "register"))?.code ?? null;
      }
      const renew = final.renewal ?? null;
      if (reg == null || renew == null || reg <= 0 || renew <= 0) continue;
      out.push({
        registrar,
        tld,
        reg_price: reg,
        renew_price: renew,
        transfer_price: final.transfer ?? null,
        icann_fee: feeAmount ?? 0,
        promo_code: promoCode,
        whois_privacy: Array.isArray(r.freeFeatures) ? r.freeFeatures.some((f) => f?.name === "whois-privacy") : undefined,
      });
    }
  }
  return out;
}
