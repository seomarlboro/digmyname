import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cheapestPerTld, MAX_SEARCH_TLDS, publicPrice, searchTlds } from "./rules.ts";

Deno.test("publicPrice: a confirmed premium shows the registrar's figure, a suspect shows none", () => {
  assertEquals(publicPrice({ available: true, premium: true, likelyPremium: true, price: 6823.39 }), 6823.39);
  assertEquals(publicPrice({ available: true, likelyPremium: true, price: 10 }), null);
  assertEquals(publicPrice({ available: true, premium: true, premiumUnverified: true, price: 10 }), null);
  assertEquals(publicPrice({ available: true, price: 11.81 }), 11.81);
  assertEquals(publicPrice({ available: true, priceUnverified: true, price: 11.81 }), null);
  assertEquals(publicPrice({ available: false, price: 11.81 }), null);
});

Deno.test("searchTlds: what is charged is what is checked", () => {
  const defaults = ["com", "io"];
  assertEquals(searchTlds(null, defaults), { tlds: defaults, truncated: false });
  assertEquals(searchTlds(".COM, io,com,!!", defaults), { tlds: ["com", "io"], truncated: false });
  assertEquals(searchTlds("!!", defaults), { tlds: [], truncated: false });
  const many = Array.from({ length: 50 }, (_, i) => `a${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(",");
  assertEquals([searchTlds(many, defaults).tlds.length, searchTlds(many, defaults).truncated], [MAX_SEARCH_TLDS, true]);
});

Deno.test("cheapestPerTld: the lowest first year, with its renewal price and promo code", () => {
  const best = cheapestPerTld([
    { tld: "com", registrar: "Porkbun", reg_price: 11.81, renew_price: 11.81, promo_code: null, affiliate_url: null },
    { tld: "com", registrar: "Spaceship", reg_price: "4.18", renew_price: "6.73", promo_code: "COM67", affiliate_url: null },
    { tld: "io", registrar: "Porkbun", reg_price: 28.12, renew_price: null },
  ]);
  assertEquals(best.get("com"), { registrar: "Spaceship", regPrice: 4.18, renewPrice: 6.73, promoCode: "COM67", affiliateUrl: null });
  assertEquals(best.get("io"), { registrar: "Porkbun", regPrice: 28.12, renewPrice: null, promoCode: null, affiliateUrl: null });
  assertEquals(best.get("dev"), undefined);
});
