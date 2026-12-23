import { describe, it, expect } from "vitest";
import { parseQuery, generateDomainList, TLD_LIST } from "@/lib/domainData";

/**
 * Honesty guard. Typing `acme.zone` searches `acme` and checks nothing for
 * `.zone`; the UI must be able to say so, so the parse has to report the
 * dropped extension instead of swallowing it. A regression here puts the
 * visitor's exact name back into a summary that never looked it up.
 */
describe("parseQuery", () => {
  it("returns the bare label untouched", () => {
    expect(parseQuery("acme")).toEqual({ base: "acme", typedTld: null, unsupportedTld: null });
  });

  it("splits a tracked extension off and keeps it", () => {
    const p = parseQuery("acme.io");
    expect(p.base).toBe("acme");
    expect(p.typedTld?.extension).toBe("io");
    expect(p.unsupportedTld).toBeNull();
  });

  it("reports an extension we do not track instead of dropping it silently", () => {
    const p = parseQuery("acme.zone");
    expect(p.base).toBe("acme");
    expect(p.typedTld).toBeNull();
    expect(p.unsupportedTld).toBe("zone");
  });

  it("reports extensions removed from the curated list (.gg, .so) as unsupported", () => {
    // Both were dropped 2026-08-15: no RDAP server, so availability is unverifiable.
    for (const ext of ["gg", "so"]) {
      expect(TLD_LIST.some((t) => t.extension === ext)).toBe(false);
      expect(parseQuery(`acme.${ext}`).unsupportedTld).toBe(ext);
    }
  });

  it("handles multi-label input and casing", () => {
    expect(parseQuery("  ACME.CO.UK ")).toMatchObject({ base: "acme", unsupportedTld: "co.uk" });
  });

  it("is empty for input with no usable label", () => {
    expect(parseQuery("   ")).toEqual({ base: "", typedTld: null, unsupportedTld: null });
    expect(parseQuery("...")).toEqual({ base: "", typedTld: null, unsupportedTld: null });
  });

  it("never produces a card for an extension we do not track", () => {
    const rows = generateDomainList("acme.zone");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.tld.extension !== "zone")).toBe(true);
    expect(rows.every((r) => r.domain.startsWith("acme."))).toBe(true);
  });

  it("still pins a tracked typed extension to the front", () => {
    expect(generateDomainList("acme.io")[0].tld.extension).toBe("io");
  });
});

/** 2026-12-23: a pasted address used to be glued into one label ("httpswww"), and "www" or "mail" searched instead of the name. */
describe("parseQuery: what people actually paste", () => {
  it.each([
    ["https://www.example.com/path?x=1#top", "example", "com"],
    ["http://user@example.io:8080/", "example", "io"],
    ["www.example.com", "example", "com"],
    ["mail.google.com", "google", "com"],
    ["example.com/", "example", "com"],
  ])("%s → %s", (input, base, tld) => {
    expect(parseQuery(input)).toMatchObject({ base, unsupportedTld: null });
    expect(parseQuery(input).typedTld?.extension).toBe(tld);
  });

  it("www is a name of its own when nothing else is there", () => {
    expect(parseQuery("www.com").base).toBe("www");
    expect(parseQuery("shop.acme.co.uk")).toMatchObject({ base: "acme", unsupportedTld: "co.uk" });
  });

  it("folds accents and says the label was rewritten", () => {
    expect(parseQuery("münchen.com")).toMatchObject({ base: "munchen", rewritten: true });
    expect(parseQuery("acme")).not.toHaveProperty("rewritten");
  });

  it("a name with no Latin letters is not turned into its extension", () => {
    expect(parseQuery("пример.com")).toMatchObject({ base: "", problem: "no_letters" });
    expect(parseQuery("acme.рф")).toMatchObject({ base: "acme", unsupportedTld: "рф" });
  });

  it("labels no registry accepts are not searched", () => {
    expect(parseQuery("my-").base).toBe("my");
    expect(parseQuery("a".repeat(64)).problem).toBe("too_long");
    expect(parseQuery("ab--cd").problem).toBe("reserved_hyphens");
    expect(parseQuery("xn--mnchen-3ya").base).toBe("xn--mnchen-3ya");
  });
});
