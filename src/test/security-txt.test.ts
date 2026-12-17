import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * RFC 9116 security.txt, served from public/.well-known/ like ai-plugin.json.
 *
 * It lives in the app and not in Cloudflare's security.txt setting because the
 * apex is DNS-only to the host: Cloudflare never sees those requests, so a file
 * configured there would not be served on digmyname.com.
 *
 * The file goes invalid on its Expires date. This test fails 30 days before
 * that, so the renewal shows up as a red test instead of a silent lapse.
 */
const TXT = readFileSync(resolve(__dirname, "../..", "public/.well-known/security.txt"), "utf8");

function field(name: string): string[] {
  return TXT.split("\n")
    .filter((l) => l.toLowerCase().startsWith(name.toLowerCase() + ":"))
    .map((l) => l.slice(name.length + 1).trim());
}

describe("security.txt", () => {
  it("has a contact that is the site's public address", () => {
    expect(field("Contact")).toEqual(["mailto:hello@digmyname.com"]);
  });

  it("has exactly one Expires, more than 30 days and at most a year away", () => {
    const expires = field("Expires");
    expect(expires).toHaveLength(1);
    const at = Date.parse(expires[0]);
    expect(Number.isNaN(at)).toBe(false);
    const days = (at - Date.now()) / 86_400_000;
    expect(days, "security.txt expires within 30 days: move Expires forward").toBeGreaterThan(30);
    expect(days).toBeLessThanOrEqual(366);
  });

  it("names its canonical URL on the apex", () => {
    expect(field("Canonical")).toEqual(["https://digmyname.com/.well-known/security.txt"]);
  });
});
