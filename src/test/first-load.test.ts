import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { mayHaveSession } from "@/hooks/useAuth";
import { freshRows } from "@/lib/pricing";

/** Files reachable from `entry` through static imports only — what the first page load pays for. */
function eagerGraph(entry: string): Map<string, string> {
  const seen = new Map<string, string>();
  const packages = new Map<string, string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    const code = readFileSync(file, "utf8");
    seen.set(file, code);
    for (const m of code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)) {
      const spec = m[1];
      if (!spec.startsWith(".") && !spec.startsWith("@/")) {
        packages.set(spec, file);
        continue;
      }
      const base = spec.startsWith("@/") ? resolve("src", spec.slice(2)) : resolve(dirname(file), spec);
      const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => /\.tsx?$/.test(p) && existsSync(p));
      if (hit) visit(hit);
    }
  };
  visit(resolve(entry));
  return packages;
}

describe("first load", () => {
  it("does not bring the auth client or the dialog primitives: an anonymous search needs neither", () => {
    const packages = eagerGraph("src/main.tsx");
    expect(packages.has("react")).toBe(true); // the walk works
    const heavy = [...packages].filter(([p]) => p.startsWith("@supabase/") || /^@radix-ui\/react-(?!slot)/.test(p) || p === "vaul");
    expect(heavy).toEqual([]);
  });
});

describe("mayHaveSession", () => {
  const win = (over: { hash?: string; search?: string; keys?: string[]; framed?: boolean } = {}) => {
    const keys = over.keys ?? [];
    const w = { location: { hash: over.hash ?? "", search: over.search ?? "" }, localStorage: { length: keys.length, key: (i: number) => keys[i] } } as unknown as Window;
    (w as { parent: unknown }).parent = over.framed ? {} : w;
    return w;
  };

  it("is false for an anonymous visitor, also mid-search", () => {
    expect(mayHaveSession(win({ keys: ["theme"] }))).toBe(false);
    expect(mayHaveSession(win({ search: "?q=acme" }))).toBe(false);
  });

  it("is true for a stored session, a return from sign-in and a framed preview", () => {
    expect(mayHaveSession(win({ keys: ["sb-abc-auth-token"] }))).toBe(true);
    expect(mayHaveSession(win({ hash: "#access_token=x&refresh_token=y" }))).toBe(true);
    expect(mayHaveSession(win({ search: "?code=x" }))).toBe(true);
    expect(mayHaveSession(win({ framed: true }))).toBe(true);
  });
});

describe("freshRows", () => {
  it("drops prices older than the API's 60-day limit", () => {
    const now = Date.parse("2026-12-23T00:00:00Z");
    const rows = [{ updated_at: "2026-12-20T00:00:00Z" }, { updated_at: "2026-10-01T00:00:00Z" }];
    expect(freshRows(rows, now)).toEqual([rows[0]]);
  });
});
