import { assertEquals, assertStrictEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  dollarFigures,
  exactTld,
  mergePrices,
  parseCloudflarePrices,
  parseGodaddyTldPage,
  parseNamecheapMarkdown,
  parseNamecheapTldList,
  parseOvhCatalog,
  parseOvhTldPage,
  parsePorkbunCatalog,
  parseTldListExtensions,
  parseTldSpyMarkdown,
  priceRow,
  rotationSlice,
  stripTags,
  weekIndex,
} from "./parsers.ts";

const fixture = (name: string) => Deno.readTextFile(new URL(`./fixtures/${name}`, import.meta.url));

Deno.test("stripTags drops tags, comments and entities", () => {
  assertEquals(stripTags('<a class="x">.<!-- -->com<sup>*</sup></a> &nbsp; <span>$</span>11.28'), ".com * $ 11.28");
});

Deno.test("Namecheap: first-year sale price, renewal, transfer and ICANN fee per tracked TLD", async () => {
  const html = await fixture("namecheap-full-tld-list.table.html");
  const rows = parseNamecheapTldList(html, new Set(["com", "io", "co", "dev", "me", "agency"]));
  assertEquals(rows.map((r) => r.tld).sort(), ["co", "com", "dev", "io", "me"]);
  const com = rows.find((r) => r.tld === "com")!;
  assertEquals(com, { registrar: "Namecheap", tld: "com", reg_price: 11.28, renew_price: 18.48, transfer_price: 11.48, icann_fee: 0.2 });
  const io = rows.find((r) => r.tld === "io")!;
  assertEquals([io.reg_price, io.renew_price, io.transfer_price, io.icann_fee], [34.98, 75.98, 65.98, null]);
});

Deno.test("Namecheap: untracked TLDs are ignored, garbage is skipped", () => {
  assertEquals(parseNamecheapTldList("<table><tr><td>no tld here</td></tr></table>", new Set(["com"])), []);
});

Deno.test("OVH: installation / renewal / transfer from the embedded tldPrices blob", async () => {
  const agency = parseOvhTldPage(await fixture("ovh-agency.props.txt"), "agency");
  assertEquals(agency, { registrar: "OVHcloud", tld: "agency", reg_price: 6.92, renew_price: 30.09, transfer_price: 29.49 });
  const io = parseOvhTldPage(await fixture("ovh-io.props.txt"), "io");
  assertEquals(io, { registrar: "OVHcloud", tld: "io", reg_price: 35.82, renew_price: 62.69, transfer_price: 50.69 });
});

Deno.test("OVH: a page for another TLD (or a redirect) yields nothing", async () => {
  assertStrictEquals(parseOvhTldPage(await fixture("ovh-io.props.txt"), "agency"), null);
  assertStrictEquals(parseOvhTldPage("<html>Just a moment</html>", "io"), null);
});

Deno.test("GoDaddy: promo first year when it stands alone, regular price for renewals", async () => {
  const agency = parseGodaddyTldPage(await fixture("godaddy-agency.fragment.html"), "agency");
  assertEquals(agency, { registrar: "GoDaddy", tld: "agency", reg_price: 3.99, renew_price: 47.99, transfer_price: null });
});

Deno.test("GoDaddy: a promo that needs a multi-year term is not a first-year price", async () => {
  const art = parseGodaddyTldPage(await fixture("godaddy-art.fragment.html"), "art");
  assertEquals(art, { registrar: "GoDaddy", tld: "art", reg_price: 39.99, renew_price: 39.99, transfer_price: null });
});

Deno.test("GoDaddy: the eyebrow must name the requested TLD (guards against redirects to other pages)", async () => {
  assertStrictEquals(parseGodaddyTldPage(await fixture("godaddy-art.fragment.html"), "agency"), null);
  assertStrictEquals(parseGodaddyTldPage("<html><h1 data-cy=\"eyebrow\">Not found</h1></html>", "art"), null);
});

Deno.test("Namecheap markdown (Firecrawl) uses the fixed column order", () => {
  const md = [
    "| TLD | Type | Country | Description | Register | Renew | Transfer | ICANN Fee | Features |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    "| .com\\* | gTLD | — | The King of domains | $11.28 Sale 25% off 1st year $14.98 | $18.48 | $11.48 Sale 23% OFF $14.98 | $0.20 | Domain Privacy |",
    "| .io | ccTLD | British Indian Ocean Territory | The tech-friendly TLD | $34.98 Sale 47% off 1st year $65.98 | $75.98 | $65.98 |  | Domain Privacy |",
    "| .zzz | gTLD | — | untracked | $1.00 | $2.00 | $3.00 | $0.20 | x |",
  ].join("\n");
  assertEquals(parseNamecheapMarkdown(md, new Set(["com", "io"])), [
    { registrar: "Namecheap", tld: "com", reg_price: 11.28, renew_price: 18.48, transfer_price: 11.48, icann_fee: 0.2 },
    { registrar: "Namecheap", tld: "io", reg_price: 34.98, renew_price: 75.98, transfer_price: 65.98, icann_fee: null },
  ]);
});

Deno.test("rotationSlice spreads a list over N runs and covers everything", () => {
  const items = ["a", "b", "c", "d", "e", "f", "g"];
  const parts = [0, 1, 2].map((i) => rotationSlice(items, i, 3));
  assertEquals(parts, [["a", "d", "g"], ["b", "e"], ["c", "f"]]);
  assertEquals(parts.flat().sort(), items);
  assertEquals(rotationSlice(items, 5, 3), rotationSlice(items, 2, 3));
  assertEquals(rotationSlice(items, 9, 1), items);
  assertEquals(weekIndex(new Date("2026-09-10T00:00:00Z")) - weekIndex(new Date("2026-09-03T00:00:00Z")), 1);
});

Deno.test("tldspy markdown rows keep working", () => {
  const md = "| TLD | Register | Renew | Transfer |\n| .com | $10.46 | $10.46 | $10.46 |\n| .zzz | $1 | $2 | $3 |";
  assertEquals(parseTldSpyMarkdown(md, "Cloudflare", new Set(["com"])), [
    { registrar: "Cloudflare", tld: "com", reg_price: 10.46, renew_price: 10.46, transfer_price: 10.46 },
  ]);
});

Deno.test("tldspy: a second-level zone never overwrites the extension it starts with", () => {
  // Live from mid-November to December 2026: `.co.uk` was read as `.co`, `.org.uk` as `.org`,
  // `.com.mx` as `.com`, and the last row won — /tld/com said "register $4.18".
  const md = [
    "| .com | $10.46 | $10.46 | $10.46 |",
    "| .co | $23.99 | $25.99 | $25.99 |",
    "| .org | $7.50 | $10.11 | $10.11 |",
    "| .co.uk | $5.30 | $5.42 | $0.00 |",
    "| .org.uk | $5.30 | $5.42 | $0.00 |",
    "| .com.mx | $4.18 | $6.73 | $4.18 |",
    "| .com | $99.00 | $99.00 | $99.00 |",
  ].join("\n");
  const rows = parseTldSpyMarkdown(md, "Spaceship", new Set(["com", "co", "org"]));
  assertEquals(rows.map((r) => [r.tld, r.reg_price, r.renew_price]), [["com", 10.46, 10.46], ["co", 23.99, 25.99], ["org", 7.5, 10.11]]);
});

Deno.test("exactTld: one label, linked or not; nothing else", () => {
  assertEquals([".com", "[.io](https://tldspy.com/tld/io)", "**.agency**", ".COM*"].map(exactTld), ["com", "io", "agency", "com"]);
  assertEquals([".co.uk", "[.org.uk](https://tldspy.com/tld/org.uk)", "[com](https://tldspy.com/tld/com)", "TLD"].map(exactTld), [null, null, null, null]);
});

Deno.test("a comma is a thousands separator in every source", () => {
  assertEquals(dollarFigures("was $2,060.25 now $257.98"), [2060.25, 257.98]);
  const [inc] = parseTldSpyMarkdown("| .inc | $299.99 | $3,000.20 | - |", "GoDaddy", new Set(["inc"]));
  assertEquals([inc.reg_price, inc.renew_price, inc.transfer_price], [299.99, 3000.2, null]);
});

Deno.test("a quote for the whole minimum term is stored per year", () => {
  const read = (row: string, tld: string) => parseTldSpyMarkdown(row, "Cloudflare", new Set([tld])).map((r) => [r.reg_price, r.renew_price])[0];
  assertEquals(read("| .ai | $160.00 | $80.00 | $80.00 |", "ai"), [80, 80]);
  assertEquals(read("| .ai | $104.99 | $159.99 | $159.99 |", "ai"), [104.99, 159.99]); // already per year
  assertEquals(read("| .xyz | $20.00 | $10.00 | $10.00 |", "xyz"), [20, 10]); // no minimum term there
});

Deno.test("Porkbun: renewal over $1,000 is read, a missing renewal is never invented", () => {
  const catalog = {
    com: { registration: "11.81", renewal: "11.81", transfer: "11.81" },
    inc: { registration: "257.98", renewal: "2,060.25", transfer: "2,060.25" },
    buy: { registration: "9.00" },
  };
  assertEquals(parsePorkbunCatalog(catalog, ["com", "inc", "buy", "zzz"]), [
    { registrar: "Porkbun", tld: "com", reg_price: 11.81, renew_price: 11.81, transfer_price: 11.81 },
    { registrar: "Porkbun", tld: "inc", reg_price: 257.98, renew_price: 2060.25, transfer_price: 2060.25 },
  ]);
  assertEquals(parsePorkbunCatalog(null, ["com"]), []);
});

Deno.test("OVH: prices from the page's structured FAQ (layout since autumn 2026)", async () => {
  assertEquals(parseOvhTldPage(await fixture("ovh-io.faq.html"), "io"), { registrar: "OVHcloud", tld: "io", reg_price: 35.82, renew_price: 62.69, transfer_price: 50.69 });
  assertEquals(parseOvhTldPage(await fixture("ovh-ai.faq.html"), "ai"), { registrar: "OVHcloud", tld: "ai", reg_price: 77.39, renew_price: 130.79, transfer_price: 143.56 });
  assertStrictEquals(parseOvhTldPage(await fixture("ovh-io.faq.html"), "agency"), null);
});

Deno.test("priceRow: a price that arrives without a promo code clears the old code, fee and privacy survive", () => {
  const base = { registrar: "Spaceship", tld: "com", reg_price: 9.08, renew_price: 10.18, transfer_price: 9.08 };
  const row = priceRow(base, "2026-12-23T00:00:00Z");
  assertStrictEquals(row.promo_code, null);
  assertEquals(["icann_fee" in row, "whois_privacy" in row], [false, false]);
  assertStrictEquals(priceRow({ ...base, promo_code: "COM67" }, "x").promo_code, "COM67");
});

Deno.test("mergePrices: the registrar's own page overrides the aggregator, ICANN fee survives", () => {
  const merged = mergePrices(
    [{ registrar: "Namecheap", tld: "com", reg_price: 1, renew_price: 2, transfer_price: null, icann_fee: 0.2 }],
    [{ registrar: "Namecheap", tld: "com", reg_price: 11.28, renew_price: 18.48, transfer_price: 11.48 }],
    [{ registrar: "OVHcloud", tld: "com", reg_price: 9.2, renew_price: 14.69, transfer_price: 9.2 }],
  );
  assertEquals(merged.length, 2);
  assertEquals(merged.find((p) => p.registrar === "Namecheap"), {
    registrar: "Namecheap", tld: "com", reg_price: 11.28, renew_price: 18.48, transfer_price: 11.48, icann_fee: 0.2,
  });
});

/* ── tld-list.com API ──────────────────────────────────────────────────── */

// The fixture's `.com` block is the response example from https://tld-list.com/docs-api
// (extension/get); `.agency` adds the documented edge cases (multi-year promo,
// ICANN fee added to the final price, a registrar we don't track, a registrar
// without a renewal price).
const tldListFixture = async () => JSON.parse(await fixture("tld-list-extension-get.json")).data;

Deno.test("tld-list: one row per tracked registrar, promo price with its code, ICANN fee taken back out", async () => {
  const rows = parseTldListExtensions(await tldListFixture(), new Set(["com"]));
  assertEquals(rows.map((r) => r.registrar), ["GoDaddy", "Porkbun"]); // Epik is not a registrar we track
  assertEquals(rows[0], {
    registrar: "GoDaddy", tld: "com", reg_price: 2.99, renew_price: 19.99, transfer_price: 7.99,
    icann_fee: 0.18, promo_code: "GDD2dom", whois_privacy: true,
  });
  assertEquals(rows[1], {
    registrar: "Porkbun", tld: "com", reg_price: 8.73, renew_price: 9.73, transfer_price: 9.73,
    icann_fee: 0, promo_code: "AWESOMENESS", whois_privacy: true,
  });
});

Deno.test("tld-list: a promo that needs a multi-year term is not the first-year price", async () => {
  const rows = parseTldListExtensions(await tldListFixture(), new Set(["agency"]));
  const spaceship = rows.find((r) => r.registrar === "Spaceship")!;
  assertEquals([spaceship.reg_price, spaceship.renew_price, spaceship.transfer_price, spaceship.promo_code], [4.34, 25.04, 17.98, null]);
});

Deno.test("tld-list: registrar ids map to our names; no renewal price → no row; untracked extensions ignored", async () => {
  const rows = parseTldListExtensions(await tldListFixture(), new Set(["agency", "com"]));
  const agency = rows.filter((r) => r.tld === "agency");
  assertEquals(agency.map((r) => r.registrar).sort(), ["Namecheap", "OVHcloud", "Spaceship"]); // Cloudflare lacks renewal, Dynadot untracked
  assertEquals(agency.find((r) => r.registrar === "Namecheap"), {
    registrar: "Namecheap", tld: "agency", reg_price: 4.98, renew_price: 38.98, transfer_price: 37.98, icann_fee: 0.2, promo_code: null, whois_privacy: false,
  });
  assertEquals(agency.find((r) => r.registrar === "OVHcloud"), {
    registrar: "OVHcloud", tld: "agency", reg_price: 6.92, renew_price: 30.09, transfer_price: 29.49, icann_fee: 0, promo_code: null, whois_privacy: undefined,
  });
  assertEquals(rows.some((r) => r.tld === "zzz"), false);
});

Deno.test("tld-list: garbage payloads yield nothing", () => {
  assertEquals(parseTldListExtensions(null, new Set(["com"])), []);
  assertEquals(parseTldListExtensions([{ name: "com" }, { name: "com", registrars: [{ id: "godaddy" }] }], new Set(["com"])), []);
});

Deno.test("mergePrices keeps a known promo code and privacy flag when the newer source is silent", () => {
  const merged = mergePrices(
    [{ registrar: "GoDaddy", tld: "com", reg_price: 2.99, renew_price: 19.99, transfer_price: 7.99, icann_fee: 0.18, promo_code: "GDD2dom", whois_privacy: true }],
    [{ registrar: "GoDaddy", tld: "com", reg_price: 3.99, renew_price: 21.99, transfer_price: null }],
  );
  assertEquals(merged, [{ registrar: "GoDaddy", tld: "com", reg_price: 3.99, renew_price: 21.99, transfer_price: 7.99, icann_fee: 0.18, promo_code: "GDD2dom", whois_privacy: true }]);
});

Deno.test("OVH catalog: today's first year, the renewal and the transfer of a standard name", async () => {
  const text = await fixture("ovh-catalog.json");
  const rows = parseOvhCatalog(text, new Set(["com", "agency", "inc"]), new Date("2026-12-23T00:00:00Z"));
  assertEquals(rows.find((r) => r.tld === "com"), { registrar: "OVHcloud", tld: "com", reg_price: 9.99, renew_price: 16.49, transfer_price: 9.99 });
  // .agency is on promotion: $6.92 today, $28.80 without it.
  assertEquals(rows.find((r) => r.tld === "agency"), { registrar: "OVHcloud", tld: "agency", reg_price: 6.92, renew_price: 30.09, transfer_price: 29.49 });
  assertEquals(rows.length, 2);
});

Deno.test("OVH catalog: a promotion outside its dates is not today's price", async () => {
  const rows = parseOvhCatalog(await fixture("ovh-catalog.json"), new Set(["agency"]), new Date("2027-01-02T00:00:00Z"));
  assertEquals(rows[0].reg_price, 28.8);
});

Deno.test("OVH catalog: another currency or a broken answer yields nothing", async () => {
  const text = await fixture("ovh-catalog.json");
  assertEquals(parseOvhCatalog(text.replace('"USD"', '"EUR"'), new Set(["com"])), []);
  assertEquals(parseOvhCatalog("Just a moment", new Set(["com"])), []);
});

Deno.test("Cloudflare JSON: at-cost prices, and nothing its publisher stopped refreshing", async () => {
  const data = JSON.parse(await fixture("cloudflare-prices.json"));
  const tracked = new Set(["com", "org", "co", "ai"]);
  const rows = parseCloudflarePrices(data, tracked, new Date("2026-12-23T00:00:00Z"));
  assertEquals(rows.map((r) => [r.tld, r.reg_price, r.renew_price]), [["com", 11.17, 11.17], ["org", 8.5, 11.2], ["co", 30, 30], ["ai", 80, 80]]);
  assertEquals(parseCloudflarePrices(data, tracked, new Date("2027-02-01T00:00:00Z")), []);
});

Deno.test("mergePrices keeps a transfer price the newer source does not state", () => {
  const older = { registrar: "Cloudflare", tld: "xyz", reg_price: 1, renew_price: 1, transfer_price: 13.5 };
  assertEquals(mergePrices([older], [{ ...older, reg_price: 13.5, renew_price: 13.5, transfer_price: null }])[0], { ...older, reg_price: 13.5, renew_price: 13.5 });
});

Deno.test("the job calls Firecrawl's live API version", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertEquals(source.includes("api.firecrawl.dev/v1/"), false);
});
