import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isValidDomain } from "./domain-name.ts";

const verdicts = (names: string[]) => names.map((n) => [n, isValidDomain(n)]);
const all = (names: string[], v: boolean) => assertEquals(verdicts(names), names.map((n) => [n, v]));

Deno.test("isValidDomain: names people register, second-level suffixes and IDN included", () => {
  all(["acme.com", "ACME.io", "a-b.dev", "acme.co.uk", "acme.com.mx", "acme.or.jp", "acme.uk.com", "xn--80ak6aa92e.com", "xn--e1afmkfd.xn--p1ai"], true);
});

Deno.test("isValidDomain: a subdomain is not a name for sale", () => {
  // Live on 2026-12-23: /check?domain=nosuchsub-….google.com answered available: true.
  all(["mail.google.com", "a.b.example.com", "me.shop.io", "co.acme.io", "www.acme.dev"], false);
});

Deno.test("isValidDomain: hyphens in positions 3 and 4 belong to xn--", () => {
  all(["ab--cdq.com", "xx--1.io"], false);
  all(["abc--d.com", "a-b-c.com"], true);
});

Deno.test("isValidDomain: malformed input", () => {
  all(["", "com", ".com", "acme.", "-acme.com", "acme-.com", "ac me.com", "acme.c", "acme.123", `${"a".repeat(64)}.com`, "münchen.de"], false);
});
