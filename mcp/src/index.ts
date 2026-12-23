#!/usr/bin/env node
/**
 * domain-check-skills-mcp over stdio: the npm package.
 *
 * The tools live in `server.ts`, shared with the hosted server; `client.ts`
 * talks to the API, `format.ts` turns answers into text. The last two are
 * tested from the repository root (`src/test/mcp-server.test.ts`).
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient, DEADLINE_MS, REQUEST_TIMEOUT_MS } from "./client.js";
import { createServer, VERSION } from "./server.js";

/** A number from the environment; an unset or unreadable value keeps the default. */
function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : fallback;
}

// Cloudflare edge cache (60s TTL) in front of the same Supabase functions.
// Set DIGMYNAME_API_BASE to another base URL to bypass it.
const api = createClient({
  baseUrl: process.env.DIGMYNAME_API_BASE || "https://api.digmyname.com/functions/v1/public-api",
  userAgent: `domain-check-skills-mcp/${VERSION} (+https://digmyname.com/mcp)`,
  cacheTtlMs: envNumber("DIGMYNAME_CACHE_TTL_MS", 30_000),
  maxRetries: envNumber("DIGMYNAME_MAX_RETRIES", 2),
  requestTimeoutMs: envNumber("DIGMYNAME_REQUEST_TIMEOUT_MS", REQUEST_TIMEOUT_MS),
  deadlineMs: envNumber("DIGMYNAME_DEADLINE_MS", DEADLINE_MS),
});

const server = createServer(api, { ageBudgetMs: envNumber("DIGMYNAME_AGE_BUDGET_MS", 200) });

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`domain-check-skills-mcp v${VERSION} ready (stdio)`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
