#!/usr/bin/env node
/**
 * domain-check-skills-mcp
 * MCP server exposing DigMyName's public domain API to AI agents.
 *
 * Tools:
 *  - check_domain      : availability + price + age for one exact domain
 *  - search_domains    : check one name across many TLDs
 *  - compare_registrars: cheapest registrars for a TLD
 *  - get_domain_age    : registration year for a taken domain
 *
 * `client.ts` talks to the API, `format.ts` turns answers into text; both are
 * tested from the repository root (`src/test/mcp-server.test.ts`).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createClient } from "./client.js";
import {
  chunk,
  formatRegistrars,
  formatResult,
  formatSearch,
  MAX_TLDS,
  parseTlds,
  requireDomain,
  requireName,
  TLDS_PER_REQUEST,
  yearFromIso,
  type DomainResult,
  type RegistrarRow,
} from "./format.js";

const VERSION = "1.3.0";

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
  requestTimeoutMs: envNumber("DIGMYNAME_REQUEST_TIMEOUT_MS", 1700),
  deadlineMs: envNumber("DIGMYNAME_DEADLINE_MS", 1700),
});
// Registration-year enrichment is optional — never let it dominate the answer.
const AGE_ENRICH_BUDGET_MS = envNumber("DIGMYNAME_AGE_BUDGET_MS", 200);

type AgeBatch = {
  count: number;
  results: Array<{ domain: string; created: string | null; expires: string | null }>;
};

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

/** Fill in registration years the API did not return inline, within a small time budget. */
async function withYears(results: DomainResult[]): Promise<DomainResult[]> {
  const missing = results.filter((r) => !r.available && !r.uncertain && !r.registry_reserved && typeof r.since_year !== "number");
  if (!missing.length || !api.hasRoom()) return results;
  const ages = await Promise.race([
    api.get<AgeBatch>(`/age?domains=${encodeURIComponent(missing.slice(0, 50).map((r) => r.domain).join(","))}`).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), AGE_ENRICH_BUDGET_MS)),
  ]);
  const created = new Map((ages?.results ?? []).map((a) => [a.domain, a.created]));
  return results.map((r) => (created.has(r.domain) ? { ...r, since_year: yearFromIso(created.get(r.domain)) } : r));
}

const server = new McpServer(
  { name: "domain-check-skills", title: "Domain check by DigMyName", version: VERSION, websiteUrl: "https://digmyname.com/mcp" },
  {
    instructions:
      "Live domain availability and registrar prices. For one word across extensions make a single search_domains call instead of many check_domain calls. " +
      "UNKNOWN means not confirmed: never present it as available. Quote a price only when the result states one, and mention the renewal price next to a first-year price.",
  },
);

// Work around MCP SDK's deep type inference by registering tools via an any-typed wrapper.
function registerTool(
  name: string,
  title: string,
  description: string,
  inputSchema: Record<string, z.ZodTypeAny>,
  handler: (...args: any[]) => any,
) {
  // Every tool only reads public data, so a client may run it without asking each time.
  const annotations = { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
  (server as any).registerTool(name, { title, description, inputSchema, annotations }, handler);
}

registerTool(
  "check_domain",
  "Check one domain",
  "Check if ONE specific domain (e.g. acme.io) is registrable right now. Use for a single fully-qualified name; to test one word across many extensions, use search_domains instead. Returns an availability verdict, the cheapest registrar and its buy link, the first-year price, and \u2014 for taken names \u2014 the registration year. Outside .com/.net/.org a registry may price a single name as premium, so a price is given only once a registrar has quoted that very name; until then the result says 'price not confirmed (may be premium) \u2014 check at registrar'. Never quote the extension's standard price for such a name; asking again later may return the confirmed price. A name the registry holds back is reported as RESERVED BY THE REGISTRY: nobody owns it and nobody can register it. Availability is confirmed by RDAP + DNS-over-HTTPS, authoritative for most TLDs; ambiguous names (premium suspects, trademark-blocked names, and zones with no reliable RDAP such as .co/.me) are additionally cross-checked against a third signal (Fastly Domain Research). When no source is authoritative or they disagree, the verdict comes back as uncertain rather than guessed \u2014 treat uncertain as 'unknown, NOT available', and note that price may be absent for such names.",
  { domain: z.string().describe("A single fully-qualified domain including its TLD, e.g. 'acme.io'. URLs and 'www.' prefixes are stripped automatically; international names such as 'münchen.de' are accepted. Not a bare word \u2014 use search_domains to test a word across multiple TLDs.") },
  async ({ domain }) => {
    const clean = requireDomain(domain);
    const { result } = await api.get<{ result: DomainResult }>(`/check?domain=${encodeURIComponent(clean)}`);
    const [enriched] = await withYears([result]);
    return text(formatResult(enriched));
  },
);

registerTool(
  "search_domains",
  "Check a name across extensions",
  "Check ONE name across MANY TLDs in a single call (e.g. 'acme' \u2192 com, io, ai \u2026). Use when comparing extensions for the same word; for a single known domain use check_domain instead. Results are grouped AVAILABLE / TAKEN / UNKNOWN, each carrying a buy link, the cheapest price when a registrar has confirmed it for that name ('price not confirmed (may be premium)' otherwise \u2014 never assume the extension's standard price), and (for taken names) the registration year. Names the registry holds back are listed under TAKEN as RESERVED BY THE REGISTRY. Names whose availability cannot be confirmed appear under UNKNOWN and must NOT be treated as available (honest 'unverified' state, never a guess).",
  {
    query: z.string().describe("The name WITHOUT any TLD, e.g. 'acme' (not 'acme.com'). Spaces are removed ('my idea' is checked as 'myidea'). This single word is tested against each TLD in the tlds list."),
    tlds: z
      .string()
      .optional()
      .describe(`Optional comma-separated TLDs, e.g. 'com,io,ai' (up to ${MAX_TLDS}). Omit to use a curated default set of 11 popular TLDs.`),
  },
  async ({ query, tlds }) => {
    const name = requireName(query);
    const { tlds: list, dropped } = parseTlds(tlds);
    const paths = (list.length ? chunk(list, TLDS_PER_REQUEST) : [[]]).map((part) => {
      const qs = new URLSearchParams({ q: name });
      if (part.length) qs.set("tlds", part.join(","));
      return `/search?${qs.toString()}`;
    });
    const settled = await Promise.allSettled(paths.map((p) => api.get<{ results: DomainResult[] }>(p)));
    const results = settled.flatMap((s) => (s.status === "fulfilled" ? s.value.results ?? [] : []));
    const failed = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    if (failed && !results.length) throw failed.reason;

    const answered = new Set(results.map((r) => r.domain));
    const missing = [...list.filter((t) => !answered.has(`${name}.${t}`)), ...dropped];
    const notes = missing.length
      ? [`Not checked: ${missing.map((t) => `.${t}`).join(", ")}${failed ? ` (${failed.reason instanceof Error ? failed.reason.message : failed.reason})` : ""}`]
      : [];
    return text(formatSearch(name, await withYears(results), notes));
  },
);

registerTool(
  "compare_registrars",
  "Compare registrar prices",
  "Compare what 6 registrars (Namecheap, Cloudflare, Porkbun, GoDaddy, Spaceship, OVHcloud) charge for a given TLD \u2014 first-year registration, renewal, and 3-year total \u2014 exposing the renewal traps that cheap first-year promos hide, and naming the promo code when the first-year price needs one. Use for pricing a TLD you already intend to buy; this does NOT check whether a specific domain is free (use check_domain for that). Returns per-registrar rows with buy links, or a notice if no fresh cached pricing exists for that TLD.",
  { tld: z.string().describe("A single TLD, e.g. 'com', 'io', 'ai'. A leading dot is stripped if present.") },
  async ({ tld }) => {
    const clean = tld.trim().toLowerCase().replace(/^\.+/, "");
    const data = await api.get<{ tld: string; registrars: RegistrarRow[] }>(`/registrars?tld=${encodeURIComponent(clean)}`);
    return text(formatRegistrars(clean, data.registrars ?? []));
  },
);

registerTool(
  "get_domain_age",
  "Look up a domain's age",
  "Return the registration (creation) year and expiration date of a TAKEN domain, via RDAP. Use to gauge how long a name has been held or when it may expire; it does NOT report availability (use check_domain for that). Returns a 'could not determine' notice for names with no RDAP creation record (some ccTLDs, e.g. .co).",
  { domain: z.string().describe("A fully-qualified domain including its TLD, e.g. 'acme.com'. Meaningful only for taken/registered domains; available names have no registration date.") },
  async ({ domain }) => {
    const clean = requireDomain(domain);
    const data = await api.get<AgeBatch>(`/age?domains=${encodeURIComponent(clean)}`);
    const info = data.results.find((a) => a.domain === clean);
    if (!info?.created) {
      return text(`Could not determine a registration date for ${clean}: it may be unregistered, or its registry publishes none. check_domain tells which.`);
    }
    const day = (iso: string) => iso.slice(0, 10);
    return text(`${clean} — registered ${day(info.created)}${info.expires ? `, expires ${day(info.expires)}` : ""}`);
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`domain-check-skills-mcp v${VERSION} ready (stdio)`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
