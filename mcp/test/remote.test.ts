/**
 * The hosted server against the npm one, and its limits (docs/DIGMYNAME_ARCHITECTURE.md §16).
 * The npm side is the real thing: the built package in a process of its own.
 */
import { createServer as createHttpServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createBudget } from "../../supabase/functions/_shared/rate-limit.ts";
import { type Caller, resolveCaller, sha256Hex, VIA_HEADER } from "../../supabase/functions/_shared/trusted-caller.ts";
import { createOpenAiEgress, parseNet } from "../remote/src/caller.js";
import { createHandler, type Env } from "../remote/src/worker.js";
import { fixtureApi } from "./fixture-api.js";

const ENDPOINT = "https://mcp.digmyname.com/mcp";
const ORIGIN = "https://origin.test/public-api";
const HOME = "203.0.113.9";
const ANTHROPIC = "160.79.104.10";
const OPENAI = "104.208.184.193"; // inside the committed list's 104.208.184.192/28
const OPENAI_2 = "104.210.139.193";
const noCtx = { waitUntil: () => {} };

/** Both burst limits with the numbers from wrangler.jsonc, on a clock of our choosing. */
function limits(now: () => number) {
  const config = readFileSync("remote/wrangler.jsonc", "utf8");
  const binding = (name: string) => {
    const [, limit, period] = new RegExp(`"${name}".*"limit": (\\d+), "period": (\\d+)`).exec(config)!;
    const spend = createBudget({ windowMs: Number(period) * 1000, maxRequests: Number(limit), maxCost: Infinity });
    return { limit: async ({ key }: { key: string }) => ({ success: spend(key, 1, now()).ok }) };
  };
  return { CALLER_BURST: binding("CALLER_BURST"), POOL_BURST: binding("POOL_BURST") };
}

const post = (body: unknown, ip: string, headers: Record<string, string> = {}) =>
  new Request(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": ip, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const call = (domain: string, meta?: object) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "check_domain", arguments: { domain }, ...(meta ? { _meta: meta } : {}) },
});
const initialize = {
  jsonrpc: "2.0",
  id: 0,
  method: "initialize",
  params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

/** The Worker on a clock that moves only when told to. */
function hosted(respond: (url: string) => Response = fixtureApi) {
  let t = 0;
  const sleepers: Array<{ at: number; wake: () => void }> = [];
  /** Each request to the API, with whom the API itself would charge for it. */
  const upstream: Array<{ url: string; caller: Caller }> = [];
  const handler = createHandler({
    now: () => t,
    sleep: (ms) => new Promise<void>((wake) => sleepers.push({ at: t + ms, wake })),
    fetch: (async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith(ORIGIN)) throw new Error("offline");
      const digests = { edge: "", internal: "", mcp: await sha256Hex("test-key") };
      const caller = await resolveCaller(new Request(url, { headers: init?.headers }), "anon", digests);
      upstream.push({ url: String(url), caller });
      const answer = respond(String(url));
      if (caller.via !== "mcp") answer.headers.delete(VIA_HEADER);
      return answer;
    }) as typeof fetch,
  });
  const env: Env = { API_ORIGIN: ORIGIN, MCP_KEY: "test-key", ...limits(() => t) };
  let open = 0;
  /** Until every request is either answered or waiting for the clock. */
  const settle = async () => {
    do await new Promise((r) => setImmediate(r));
    while (open > sleepers.length);
  };
  return {
    env,
    upstream,
    settle,
    send(request: Request) {
      open++;
      return handler.fetch(request, env, noCtx).finally(() => open--);
    },
    async advance(ms: number) {
      t += ms;
      for (const s of sleepers.splice(0)) {
        if (s.at <= t) s.wake();
        else sleepers.push(s);
      }
      await settle();
    },
  };
}

async function textOf(res: Response): Promise<string> {
  const { result } = (await res.json()) as { result: { content: Array<{ text: string }> } };
  return result.content[0].text;
}

/** Sends `n` different checks at once; counts how many were answered before anyone had to wait. */
async function burst(h: ReturnType<typeof hosted>, n: number, request: (i: number) => Request) {
  const answers: string[] = [];
  const all = Array.from({ length: n }, (_, i) => h.send(request(i)).then(textOf).then((t) => answers.push(t)));
  await h.settle();
  return { atOnce: answers.length, answers, all: Promise.all(all) };
}

async function openSession(h: ReturnType<typeof hosted>, ip: string): Promise<string> {
  const res = await h.send(post(initialize, ip));
  return res.headers.get("mcp-session-id")!;
}

describe.concurrent("the same server as the npm package", () => {
  let api: Server;
  let base: string;
  let address = 0;

  beforeAll(async () => {
    api = createHttpServer(async (req, res) => {
      const answer = fixtureApi(`http://localhost${req.url}`);
      res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
    });
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(api.address() as AddressInfo).port}/public-api`;
  });
  afterAll(() => void api?.close());

  /** Both servers, new for each case: they pace themselves, and one case must not wait for another's turn. */
  async function both<T>(compare: (remote: Client, npm: Client) => Promise<T>): Promise<T> {
    const npm = new Client({ name: "test", version: "1" });
    const remote = new Client({ name: "test", version: "1" });
    const ip = `203.0.113.${++address}`;
    const handler = createHandler({ fetch, now: Date.now });
    const env: Env = { API_ORIGIN: base, MCP_KEY: "test-key", ...limits(Date.now) };
    try {
      await Promise.all([
        npm.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: { DIGMYNAME_API_BASE: base }, stderr: "ignore" })),
        remote.connect(
          new StreamableHTTPClientTransport(new URL(ENDPOINT), {
            fetch: (url, init) => {
              const request = new Request(url, init);
              request.headers.set("cf-connecting-ip", ip);
              return handler.fetch(request, env, noCtx);
            },
          }),
        ),
      ]);
      return await compare(remote, npm);
    } finally {
      await Promise.all([npm.close(), remote.close()]);
    }
  }

  const sameAnswer = (name: string, args: Record<string, unknown>, sample: string) =>
    both(async (remote, npm) => {
      const [hostedAnswer, npmAnswer] = await Promise.all([remote.callTool({ name, arguments: args }), npm.callTool({ name, arguments: args })]);
      expect(hostedAnswer).toEqual(npmAnswer);
      expect(JSON.stringify(npmAnswer)).toContain(sample);
    });

  it("introduces itself the same way and lists the same four tools", ({ expect }) =>
    both(async (remote, npm) => {
      expect(remote.getServerVersion()).toEqual(npm.getServerVersion());
      expect(remote.getInstructions()).toBe(npm.getInstructions());
      const { tools } = await remote.listTools();
      expect(tools).toEqual((await npm.listTools()).tools);
      expect(tools.map((t) => t.name)).toEqual(["check_domain", "search_domains", "compare_registrars", "get_domain_age"]);
    }));

  it.each([
    ["check_domain", { domain: "https://www.acme.com/x" }, "AVAILABLE"],
    ["check_domain", { domain: "acme.dev" }, "UNKNOWN"],
    ["check_domain", { domain: "münchen.io" }, "xn--mnchen-3ya.io"],
    ["check_domain", { domain: "acme" }, "search_domains"],
    ["check_domain", {}, "domain"],
    ["search_domains", { query: "My Idea" }, "price not confirmed"],
    ["search_domains", { query: "acme", tlds: "com,io,ai,dev,tech,org,a1,a2,a3,a4,a5,a6,a7" }, "RESERVED BY THE REGISTRY"],
    ["compare_registrars", { tld: ".xyz" }, "Cheapest over 3 years"],
    ["compare_registrars", { tld: "zz" }, "No current prices"],
    ["get_domain_age", { domain: "acme.com" }, "1995-11-14"],
  ])("%s %j answers word for word the same", (name, args, sample) => sameAnswer(name, args, sample));

  // The year of a taken name is left out when it takes over 200 ms, which a busy
  // machine can exceed on either side. So this case runs alone and may try again.
  it.sequential("check_domain adds the year of a taken name on both", { retry: 4 }, () =>
    sameAnswer("check_domain", { domain: "acme.org" }, "registered since: 1995"));
});

describe("limits count people, not the platform's address", () => {
  it("holds one address to 10 requests in 10 seconds while others go on", async () => {
    const h = hosted();
    const flood = await burst(h, 30, (i) => post(call(`n${i}.com`), HOME));
    expect(flood.atOnce).toBe(10);
    expect((await burst(h, 5, (i) => post(call(`m${i}.com`), "198.51.100.4"))).atOnce).toBe(5);

    // The rest waited for the window like the npm client does; whoever missed it twice is told why.
    await h.advance(10_000);
    await flood.all;
    expect(flood.answers.filter((a) => a.includes("AVAILABLE"))).toHaveLength(20);
    expect(flood.answers.filter((a) => a.includes("Too many requests from this IP address"))).toHaveLength(10);
  });

  it("cannot be dodged by stepping through one IPv6 block or by claiming to be somebody", async () => {
    const h = hosted();
    const block = await burst(h, 20, (i) => post(call(`n${i}.com`), `2001:db8:1:2::${i + 1}`));
    expect(block.atOnce).toBe(10);
    expect(block.answers.every((a) => a.includes("AVAILABLE"))).toBe(true);
    const forged = await burst(h, 20, (i) =>
      post(call(`n${i}.com`, { "openai/subject": `u${i}` }), HOME, {
        "x-forwarded-for": `10.0.0.${i}`,
        "x-dmn-mcp-caller": `chatgpt:somebody${i}`,
        "mcp-session-id": `session-${i}`,
      }),
    );
    expect(forged.atOnce).toBe(10);
    for (const { caller } of h.upstream.slice(-10)) expect(caller).toEqual({ ip: HOME, via: "mcp", internal: false });
  });

  it("tells ChatGPT users apart behind one address, and knows one user behind two", async () => {
    const h = hosted();
    const as = (user: string, ip = OPENAI) => (i: number) => post(call(`n${i}.com`, { "openai/subject": user }), ip);
    expect((await burst(h, 20, as("alice"))).atOnce).toBe(10);
    expect((await burst(h, 5, as("bob"))).atOnce).toBe(5);
    expect((await burst(h, 5, as("alice", OPENAI_2))).atOnce).toBe(0);
    expect(h.upstream[0].caller).toEqual({ ip: expect.stringMatching(/^chatgpt:[A-Za-z0-9_-]{22}$/), via: "mcp", internal: false, pool: "chatgpt" });
  });

  it("tells Claude sessions apart, and takes only the ones it issued", async () => {
    const h = hosted();
    const [one, two] = [await openSession(h, ANTHROPIC), await openSession(h, ANTHROPIC)];
    const as = (session: string) => (i: number) => post(call(`n${i}.com`), ANTHROPIC, { "mcp-session-id": session });
    expect((await burst(h, 20, as(one))).atOnce).toBe(10);
    expect((await burst(h, 5, as(two))).atOnce).toBe(5);

    await h.send(as(`${one.slice(0, 22)}.${"A".repeat(22)}`)(0));
    expect(h.upstream.at(-1)!.caller).toMatchObject({ pool: "claude", unnamed: true });
    // Someone at home gets no session: their address already says who they are.
    expect(await openSession(h, HOME)).toBeNull();
  });

  it("minting users inside a platform ends at that platform's pool", async () => {
    const h = hosted();
    const flood = await burst(h, 150, (i) => post(call(`n${i}.com`, { "openai/subject": `u${i}` }), OPENAI));
    expect(flood.atOnce).toBe(100);
    expect((await burst(h, 3, (i) => post(call(`m${i}.com`), ANTHROPIC))).atOnce).toBe(3);
    await h.advance(10_000);
    await flood.all;
    expect(flood.answers.every((a) => a.includes("AVAILABLE"))).toBe(true);
  });

  it("passes on the API's own refusals in the caller's terms", async () => {
    const spent = (extra: object) => () => Response.json({ error: "daily_quota", ...extra }, { status: 429, headers: { "retry-after": "3600", "x-dmn-via": "mcp" } });
    const own = hosted(spent({}));
    expect(await textOf(await own.send(post(call("a.com", { "openai/subject": "alice" }), OPENAI)))).toContain("5,000 domains per ChatGPT user per UTC day");
    const pool = hosted(spent({ scope: "shared", detail: "Everyone shares 50000 domains a day.", hint: "It resets at 00:00 UTC." }));
    expect(await textOf(await pool.send(post(call("a.com"), ANTHROPIC)))).toBe("Everyone shares 50000 domains a day. It resets at 00:00 UTC.");
    expect(pool.upstream).toHaveLength(1);
  });

  it("reads OpenAI's list again once a day and keeps the old one when the new one is no list", async () => {
    let t = 0;
    let body: unknown = { prefixes: Array.from({ length: 60 }, (_, i) => ({ ipv4Prefix: `198.51.${i}.0/24` })) };
    const list = createOpenAiEgress((async () => Response.json(body)) as unknown as typeof fetch, () => t);
    const ip = (198 * 2 ** 24) + (51 * 2 ** 16) + 7;
    expect(list.has(ip)).toBe(false);
    await list.refresh();
    expect(list.has(ip)).toBe(true);
    expect(list.refresh()).toBeNull();
    t += 24 * 60 * 60 * 1000;
    body = { prefixes: [{ ipv4Prefix: "0.0.0.0/0" }] };
    await list.refresh();
    expect(list.has(ip)).toBe(true);
    expect(list.has(1)).toBe(false);
    expect(parseNet("0.0.0.0/0")).toBeNull();
  });
});

describe("the hosted endpoint", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps and logs no name", async () => {
    const said = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m as "log").mockImplementation(() => {}));
    const answers = [fixtureApi, () => new Response("boom", { status: 400 }), () => { throw new Error("secretname.com"); }, () => Response.json({})];
    for (const respond of answers) {
      const h = hosted(respond);
      let done = false;
      const answered = h.send(post(call("secretname.com"), HOME)).then((r) => r.text()).then(() => { done = true; });
      while (!done) await h.advance(1000);
      await answered;
    }
    expect(JSON.stringify(said.flatMap((s) => s.mock.calls))).not.toContain("secretname");
    expect(readFileSync("remote/wrangler.jsonc", "utf8")).toContain('"observability": { "enabled": false }');

    // Nothing is remembered between requests either: the same question goes to the API twice.
    const h = hosted();
    await h.send(post(call("secretname.com"), HOME));
    await h.send(post(call("secretname.com"), HOME));
    expect(h.upstream).toHaveLength(2);
  });

  it("answers nobody when the API does not accept its key", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = hosted(() => Response.json({ result: { domain: "a.com", available: true } }));
    const answer = await textOf(await h.send(post(call("a.com"), HOME)));
    expect(answer).toContain("not set up correctly");
    expect(answer).not.toContain("AVAILABLE");

    h.env.MCP_KEY = undefined;
    expect((await h.send(post(call("a.com"), HOME))).status).toBe(503);
  });

  it("speaks Streamable HTTP", async () => {
    const h = hosted();
    const get = await h.send(new Request(ENDPOINT, { headers: { accept: "text/event-stream" } }));
    expect([get.status, get.headers.get("allow")]).toEqual([405, "POST, OPTIONS"]);
    expect((await h.send(new Request("https://mcp.digmyname.com/"))).headers.get("location")).toBe("https://digmyname.com/mcp");
    expect((await h.send(new Request("https://mcp.digmyname.com/.well-known/oauth-protected-resource/mcp"))).status).toBe(404);
    expect((await h.send(post({ jsonrpc: "2.0", method: "notifications/initialized" }, HOME))).status).toBe(202);
    expect((await h.send(post("{", HOME))).status).toBe(400);
    expect((await h.send(post(call("a".repeat(70_000)), HOME))).status).toBe(413);
    expect((await h.send(new Request(ENDPOINT, { method: "OPTIONS" }))).headers.get("access-control-allow-origin")).toBe("*");
    // A client of the 2026-07-28 revision gets the 400 that sends it back to `initialize`.
    expect((await h.send(post(call("a.com"), HOME, { "mcp-protocol-version": "2026-07-28" }))).status).toBe(400);
  });
});
