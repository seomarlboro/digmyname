import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, isUnsettled } from "../../mcp/src/client";
import {
  formatRegistrars,
  formatResult,
  formatSearch,
  normalizeDomain,
  parseTlds,
  requireDomain,
  requireName,
  yearFromIso,
  type DomainResult,
} from "../../mcp/src/format";

/** A clock that only moves when someone sleeps, and an API that answers from a script. */
function harness(answer: (path: string, at: number, n: number) => Response, options = {}) {
  let t = 0;
  const sleepers: Array<{ at: number; wake: () => void }> = [];
  const calls: Array<{ path: string; at: number }> = [];
  const client = createClient({
    baseUrl: "https://api.test",
    userAgent: "test",
    now: () => t,
    sleep: (ms) => new Promise<void>((wake) => sleepers.push({ at: t + ms, wake })),
    fetch: (async (url: string) => {
      const path = String(url).replace("https://api.test", "");
      calls.push({ path, at: t });
      return answer(path, t, calls.length);
    }) as unknown as typeof fetch,
    ...options,
  });
  /** Run until the promise settles, jumping the clock to the next sleeper whenever everyone waits. */
  async function run<T>(p: Promise<T>): Promise<T> {
    let done = false;
    const mark = () => { done = true; };
    p.then(mark, mark);
    for (let guard = 0; !done && guard < 10_000; guard++) {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      await new Promise((r) => setImmediate(r));
      if (done || !sleepers.length) continue;
      sleepers.sort((a, b) => a.at - b.at);
      const next = sleepers.shift()!;
      t = Math.max(t, next.at);
      next.wake();
    }
    return p;
  }
  return { client, calls, run, now: () => t };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const refused = () => new Response("error code: 1015", { status: 429, headers: { "retry-after": "10" } });

describe("MCP client: living with the edge limit", () => {
  it("never starts more than 10 requests in any 10 seconds, and a burst of 20 all get answers", async () => {
    // The same rule Cloudflare enforces in front of the API.
    const seen: number[] = [];
    const h = harness((path, at) => {
      if (seen.filter((s) => at - s < 10_000).length >= 10) return refused();
      seen.push(at);
      return ok({ result: { domain: path } });
    });
    const answers = await h.run(Promise.all(Array.from({ length: 20 }, (_, i) => h.client.get(`/check?domain=n${i}.com`))));
    expect(answers).toHaveLength(20);
    expect(h.calls).toHaveLength(20); // nobody was refused, so nothing was retried
    expect(h.now()).toBeLessThanOrEqual(20_000);
  });

  it("waits as long as Retry-After asks, then succeeds", async () => {
    const h = harness((_p, _at, n) => (n === 1 ? refused() : ok({ result: {} })));
    await h.run(h.client.get("/check?domain=a.com"));
    expect(h.calls.map((c) => c.at)).toEqual([0, 10_000]);
  });

  it("gives up after one such wait and says which limit was hit", async () => {
    const h = harness(() => refused());
    await expect(h.run(h.client.get("/check?domain=a.com"))).rejects.toThrow(/10 per 10 seconds.*Try again in 10 s/);
    expect(h.calls).toHaveLength(2);
  });

  it("does not retry a spent daily quota", async () => {
    const h = harness(() => new Response(JSON.stringify({ error: "daily_quota" }), { status: 429, headers: { "retry-after": "3600" } }));
    await expect(h.run(h.client.get("/check?domain=a.com"))).rejects.toThrow(/5,000 domains/);
    expect(h.calls).toHaveLength(1);
  });

  it("refuses an endless queue at once instead of hanging the conversation", async () => {
    const h = harness(() => ok({ result: {} }));
    const settled = await h.run(Promise.allSettled(Array.from({ length: 80 }, (_, i) => h.client.get(`/check?domain=n${i}.com`))));
    const failed = settled.filter((s): s is PromiseRejectedResult => s.status === "rejected");
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((f) => f.reason instanceof ApiError && /search_domains/.test(f.reason.message))).toBe(true);
    expect(h.now()).toBeLessThanOrEqual(45_000);
  });

  it("asks once more after a timeout, and gives up after the second", async () => {
    const timeout = () => Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const slow = (timeouts: number) => {
      let t = 0;
      let calls = 0;
      const client = createClient({
        baseUrl: "https://api.test",
        userAgent: "test",
        now: () => t,
        sleep: async (ms) => { t += ms; },
        fetch: (async () => {
          if (++calls > timeouts) return ok({ result: { domain: "acme.com" } });
          t += 1700;
          throw timeout();
        }) as unknown as typeof fetch,
      });
      return { client, calls: () => calls, elapsed: () => t };
    };
    const once = slow(1);
    await expect(once.client.get("/check?domain=acme.com")).resolves.toMatchObject({ result: { domain: "acme.com" } });
    const never = slow(99);
    await expect(never.client.get("/check?domain=acme.com")).rejects.toThrow("did not answer in time");
    expect(never.calls()).toBe(2);
    expect(never.elapsed()).toBeLessThan(4000);
  });

  it("retries a server error quickly, but not a bad request", async () => {
    const flaky = harness((_p, _at, n) => (n === 1 ? new Response("", { status: 502 }) : ok({ result: {} })));
    await flaky.run(flaky.client.get("/check?domain=a.com"));
    expect(flaky.calls.map((c) => c.at)).toEqual([0, 300]);

    const bad = harness(() => new Response(JSON.stringify({ error: "invalid_domain", hint: "Subdomains cannot be registered." }), { status: 400 }));
    await expect(bad.run(bad.client.get("/check?domain=x"))).rejects.toThrow("Subdomains cannot be registered.");
    expect(bad.calls).toHaveLength(1);
  });

  it("shares identical calls and caches settled answers only", async () => {
    const settled = harness(() => ok({ result: { uncertain: false } }));
    await settled.run(Promise.all([settled.client.get("/check?domain=a.com"), settled.client.get("/check?domain=a.com")]));
    await settled.run(settled.client.get("/check?domain=a.com"));
    expect(settled.calls).toHaveLength(1);

    const open = harness(() => ok({ results: [{ uncertain: false }, { uncertain: true }] }));
    await open.run(open.client.get("/search?q=a"));
    await open.run(open.client.get("/search?q=a"));
    expect(open.calls).toHaveLength(2);
    expect(isUnsettled({ results: [{ created: null }] })).toBe(true);
    expect(isUnsettled({ result: { price_unverified: true } })).toBe(true);
  });
});

describe("MCP input", () => {
  it.each([
    ["https://www.Stripe.com/pricing?x=1", "stripe.com"],
    ["www.com", "www.com"],
    ["münchen.de", "xn--mnchen-3ya.de"],
    ["bbc.co.uk.", "bbc.co.uk"],
  ])("%s → %s", (input, expected) => expect(normalizeDomain(input)).toBe(expected));

  it("explains a bare word instead of forwarding it", () => {
    expect(() => requireDomain("acme")).toThrow(/acme\.com, or use search_domains/);
    expect(requireName("My Idea")).toBe("myidea");
    expect(requireName("acme.com")).toBe("acme");
  });

  it("reads any reasonable list of extensions and reports what it cuts", () => {
    expect(parseTlds(".com, .io dev,com")).toEqual({ tlds: ["com", "io", "dev"], dropped: [] });
    expect(parseTlds(undefined).tlds).toEqual([]);
    const many = Array.from({ length: 61 }, (_, i) => `t${i}`);
    expect(parseTlds(many.join(",")).dropped).toEqual(["t60"]);
  });

  it("knows the 1980s", () => expect(yearFromIso("1985-03-15T05:00:00Z")).toBe(1985));
});

describe("MCP output", () => {
  const free: DomainResult = {
    domain: "acme.com",
    available: true,
    cheapest_registrar: { name: "Spaceship", reg_price_usd: 4.18, renew_price_usd: 6.73, promo_code: "COM67" },
    buy_url: "https://buy",
    search_url: "https://compare",
  };

  it("states the renewal and the promo code next to a first-year price", () => {
    expect(formatResult(free)).toContain("cheapest: Spaceship $4.18 first year with code COM67, then $6.73/yr");
    // An API that does not send them yet: no invented yearly price.
    expect(formatResult({ ...free, cheapest_registrar: { name: "Porkbun", reg_price_usd: 11.81 } })).toContain("cheapest: Porkbun $11.81 first year\n");
  });

  it("never prints a price for an unconfirmed or unknown name", () => {
    expect(formatResult({ ...free, price_unverified: true })).toContain("price not confirmed");
    const unknown = formatResult({ ...free, available: false, uncertain: true, uncertain_reason: "registry_throttled" });
    expect(unknown).toMatch(/UNKNOWN \(the registry is refusing.*\)\n {2}treat as not available/);
    expect(unknown).not.toContain("$");
  });

  it("groups a search, says why a name is unknown and what was not checked", () => {
    const out = formatSearch(
      "acme",
      [free, { domain: "acme.io", available: false, since_year: 2010 }, { domain: "acme.dev", available: false, uncertain: true, uncertain_reason: "budget_timeout" }],
      ["Not checked: .zz"],
    );
    expect(out).toContain("AVAILABLE (1):\nacme.com");
    expect(out).toContain("TAKEN (1):\nacme.io — TAKEN\n  registered since: 2010");
    expect(out).toContain("acme.dev — the check ran out of time");
    expect(out).toContain("Not checked: .zz");
    expect(out.match(/digmyname\.com/g)).toHaveLength(1);
  });

  it("marks a renewal jump and names the cheapest over three years", () => {
    const out = formatRegistrars("xyz", [
      { name: "GoDaddy", reg_price_usd: 1.69, renew_price_usd: 21.99, three_year_total_usd: 45.67 },
      { name: "Cloudflare", reg_price_usd: 13.5, renew_price_usd: 13.5, three_year_total_usd: 40.5, price_verified_at: "2026-12-20T04:00:00Z" },
    ]);
    expect(out).toContain("renews at $21.99/yr (13.0× the first year)");
    expect(out).toContain("checked 2026-12-20");
    expect(out).toContain("Cheapest over 3 years: Cloudflare, $40.50");
    expect(formatRegistrars("zz", [])).toContain("No current prices for .zz");
  });
});

describe("MCP package", () => {
  it("states one version everywhere", () => {
    const read = (f: string) => readFileSync(`mcp/${f}`, "utf8");
    const { version } = JSON.parse(read("package.json"));
    const manifest = JSON.parse(read("server.json"));
    expect([manifest.version, manifest.packages[0].version]).toEqual([version, version]);
    expect(read("src/server.ts")).toContain(`const VERSION = "${version}"`);
    expect(read("CHANGELOG.md")).toContain(`## [${version}]`);
  });
});
