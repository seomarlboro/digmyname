/**
 * The hosted MCP server: https://mcp.digmyname.com/mcp, a Cloudflare Worker.
 *
 * The same tools as the npm package (`../../src/server.ts`) over Streamable
 * HTTP, for clients that connect by URL. It is stateless: each POST gets a
 * server of its own, answers in JSON and is gone, so nothing asked here is
 * kept, cached or logged. `caller.ts` decides whom a request is counted
 * against; docs/DIGMYNAME_ARCHITECTURE.md §16 has the reasons and the deploy.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createClient } from "../../src/client.js";
import { createServer, VERSION } from "../../src/server.js";
import {
  MCP_CALLER_HEADER,
  MCP_KEY_HEADER,
  MCP_POOL_HEADER,
  VIA_HEADER,
} from "../../../supabase/functions/_shared/trusted-caller.ts";
import { burstKey, createOpenAiEgress, identify, mintSession, type RemoteCaller } from "./caller.js";

interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  API_ORIGIN: string;
  /** Proves to the API that the caller named in a request was named by us. */
  MCP_KEY?: string;
  CALLER_BURST: RateLimit;
  POOL_BURST: RateLimit;
}

export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const SITE = "https://digmyname.com/mcp";
/** A tool call is a few hundred bytes. */
const MAX_BODY_BYTES = 64 * 1024;
/** The window of both burst limits (wrangler.jsonc). */
const BURST_WINDOW_S = 10;

// Any origin may call: the tools are public, read-only and take no credentials,
// so there is no session of the visitor's for a foreign page to ride on.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-session-id, mcp-protocol-version",
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "86400",
};

function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers: { ...CORS, ...headers } });
}

/** The body as text, or `null` once it passes the limit, without reading the rest. */
async function readBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

const refused = (body: Record<string, unknown>) =>
  Response.json(body, { status: 429, headers: { "retry-after": String(BURST_WINDOW_S) } });

/**
 * The API client's way out: the burst limits, then the API with the caller
 * named. A refusal looks like the edge's own 429, so the client waits its turn
 * exactly as the npm package does.
 */
function countedFetch(env: Env, key: string, caller: RemoteCaller, doFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (caller.id && !(await env.CALLER_BURST.limit({ key: burstKey(caller.id) })).success) return refused({ error: "rate_limited" });
    if (caller.pool && !(await env.POOL_BURST.limit({ key: caller.pool })).success) {
      return refused({
        error: "rate_limited",
        scope: "shared",
        detail: "Too many people are asking through this assistant at the same moment.",
        hint: `Try again in ${BURST_WINDOW_S} s.`,
      });
    }
    const headers = new Headers(init?.headers);
    headers.set(MCP_KEY_HEADER, key);
    if (caller.id) headers.set(MCP_CALLER_HEADER, caller.id);
    if (caller.pool) headers.set(MCP_POOL_HEADER, caller.pool);
    const res = await doFetch(input, { ...init, headers });
    if ((res.ok || res.status === 429) && res.headers.get(VIA_HEADER) !== "mcp") {
      // The API did not accept the key, so it would count everyone here as one
      // address. Better no answer than a day's allowance gone for all by noon.
      await res.body?.cancel();
      console.error("mcp: the API did not accept MCP_KEY; compare it with MCP_KEY_SHA256");
      return Response.json({ hint: "the hosted server is not set up correctly. The npm package domain-check-skills-mcp works meanwhile." }, { status: 424 });
    }
    return res;
  };
}

// Building the first server compiles its schemas. Done here it counts as start-up,
// not against the 10 ms of CPU a request gets on the free plan.
createServer(createClient({ baseUrl: "", userAgent: "" }));

export function createHandler(deps: Deps) {
  const openai = createOpenAiEgress(deps.fetch, deps.now);

  async function answer(request: Request, env: Env, key: string): Promise<Response> {
    const raw = await readBody(request);
    if (raw === null) return rpcError(413, -32600, `Request body over ${MAX_BODY_BYTES / 1024} KB.`);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return rpcError(400, -32700, "Parse error: the body is not JSON.");
    }

    const caller = await identify(request, body, key, openai);
    const api = createClient({
      baseUrl: env.API_ORIGIN,
      userAgent: `domain-check-skills-mcp/${VERSION} (hosted; +${SITE})`,
      countedAs: caller.countedAs,
      now: deps.now,
      sleep: deps.sleep,
      fetch: countedFetch(env, key, caller, deps.fetch),
    });
    const server = createServer(api);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      const answered = await transport.handleRequest(request, { parsedBody: body });
      const response = new Response(answered.body, answered);
      for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
      // A client returns this header with every later request; it is all that tells
      // apart the people of a platform that sends no id of its own.
      const opens = (Array.isArray(body) ? body : [body]).some((m) => (m as { method?: unknown } | null)?.method === "initialize");
      if (opens && response.ok && caller.pool) response.headers.set("mcp-session-id", await mintSession(key));
      return response;
    } finally {
      await server.close();
    }
  }

  return {
    async fetch(request: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
      const path = new URL(request.url).pathname.replace(/\/+$/, "");
      if (path === "") return Response.redirect(SITE, 302);
      if (path !== "/mcp") return new Response("Not found", { status: 404 });
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (request.method !== "POST") {
        return rpcError(405, -32000, `This address is for MCP clients. How to connect one: ${SITE}`, { allow: "POST, OPTIONS" });
      }
      if (!env.MCP_KEY) {
        console.error("mcp: MCP_KEY is not set");
        return rpcError(503, -32603, "The hosted server is not set up yet. Use the npm package: npx -y domain-check-skills-mcp");
      }
      const refresh = openai.refresh();
      if (refresh) ctx.waitUntil(refresh);
      try {
        return await answer(request, env, env.MCP_KEY);
      } catch (err) {
        // The name of the error only: a message could quote what was asked.
        console.error("mcp: request failed", err instanceof Error ? err.name : "unknown");
        return rpcError(500, -32603, "Something broke on our side. Ask again.");
      }
    },
  };
}

export default createHandler({ fetch: (input, init) => fetch(input, init), now: Date.now });
