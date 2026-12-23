/**
 * Who is behind a request to the hosted MCP server.
 *
 * A coding tool connects from its user's own address, so the address is the
 * caller. claude.ai and ChatGPT connect from their own servers: one address
 * there is many people, and what tells them apart is something the client
 * sends. Anyone can send anything, so:
 *
 *  - an identifier is read only when the request comes from the platform's
 *    published addresses; everyone else is their address, whatever they claim;
 *  - whoever comes through a platform also draws on that platform's pool, so
 *    minting identifiers from inside it buys nothing beyond the pool.
 */
import { ipv4Octets, quotaSubject, sameDigest } from "../../../supabase/functions/_shared/trusted-caller.ts";
import openaiSnapshot from "./openai-egress.json";

export interface RemoteCaller {
  /** Whom to charge: an address, or `<platform>:<opaque id>`. Absent when a platform's request names nobody. */
  id?: string;
  /** The platform's shared allowance. */
  pool?: "claude" | "chatgpt";
  /** How a refusal names the caller. */
  countedAs: string;
}

/** What the burst limit counts: like the API's daily quota, a whole IPv6 /64 is one caller. */
export const burstKey = (id: string) => quotaSubject(id);

type Net = readonly [base: number, mask: number];

function toInt(ip: string): number | null {
  const o = ipv4Octets(ip);
  return o ? ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0 : null;
}

/** `null` for anything that is not an IPv4 block of /16 or smaller: no published list has a reason to hold one. */
export function parseNet(cidr: string): Net | null {
  const [ip, bits] = cidr.split("/");
  const base = toInt(ip);
  const n = Number(bits);
  if (base === null || !Number.isInteger(n) || n < 16 || n > 32) return null;
  const mask = (0xffffffff << (32 - n)) >>> 0;
  return [(base & mask) >>> 0, mask];
}

const parseNets = (list: string[]) => list.map(parseNet).filter((n): n is Net => n !== null);
const within = (ip: number, nets: Net[]) => nets.some(([base, mask]) => ((ip & mask) >>> 0) === base);

/** Connector traffic, from https://platform.claude.com/docs/en/api/ip-addresses (read 2026-12-23). */
const ANTHROPIC = parseNets(["160.79.104.0/21", "153.61.216.0/21"]);

const OPENAI_LIST = "https://openai.com/chatgpt-connectors.json";
const OPENAI_REFRESH_MS = 24 * 60 * 60 * 1000;

/**
 * OpenAI's published addresses. They change without notice, so the list is
 * read again once a day in the background; the committed copy serves until
 * then and whenever the list cannot be read. An address missing from it is not
 * a hole: its requests are counted by address like anyone's.
 */
export function createOpenAiEgress(doFetch: typeof fetch, now: () => number) {
  let nets = parseNets(openaiSnapshot.prefixes);
  let nextRead = 0;
  return {
    has: (ip: number) => within(ip, nets),
    /** The refresh that is due, if one is. */
    refresh(): Promise<void> | null {
      if (now() < nextRead) return null;
      nextRead = now() + OPENAI_REFRESH_MS;
      return (async () => {
        try {
          const res = await doFetch(OPENAI_LIST, { signal: AbortSignal.timeout(5000) });
          const body = (await res.json()) as { prefixes?: Array<{ ipv4Prefix?: string }> };
          const read = parseNets((body.prefixes ?? []).map((p) => p.ipv4Prefix ?? ""));
          if (res.ok && read.length >= 50) nets = read;
        } catch {
          // The list in hand stays.
        }
      })();
    },
  };
}

// ---------- sessions, for a platform that names nobody ----------

const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sign(id: string, key: string): Promise<string> {
  const hmac = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", hmac, encoder.encode(`mcp-session:${id}`))).slice(0, 16));
}

/** A random id with our signature: nothing is stored, and an id we did not issue is not one. */
export async function mintSession(key: string): Promise<string> {
  const id = base64url(crypto.getRandomValues(new Uint8Array(16)));
  return `${id}.${await sign(id, key)}`;
}

async function readSession(header: string | null, key: string): Promise<string | null> {
  const [, id, signature] = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/.exec(header ?? "") ?? [];
  return id && sameDigest(signature, await sign(id, key)) ? id : null;
}

// ---------- the decision ----------

/** `_meta["openai/subject"]` of a call: "Anonymized user id sent to MCP servers for the purposes of rate limiting and identification". */
function openAiSubject(body: unknown): string | null {
  for (const message of Array.isArray(body) ? body : [body]) {
    const subject = (message as { params?: { _meta?: Record<string, unknown> } } | null)?.params?._meta?.["openai/subject"];
    if (typeof subject === "string" && subject) return subject;
  }
  return null;
}

export async function identify(
  request: Request,
  body: unknown,
  key: string,
  openai: { has(ip: number): boolean },
): Promise<RemoteCaller> {
  // Set by Cloudflare on every request it receives; a client cannot choose it.
  const address = request.headers.get("cf-connecting-ip") ?? "";
  const ip = toInt(quotaSubject(address));
  const session = () => readSession(request.headers.get("mcp-session-id"), key);

  if (ip !== null && within(ip, ANTHROPIC)) {
    const id = await session();
    return { pool: "claude", countedAs: "Claude session", ...(id ? { id: `claude:${id}` } : {}) };
  }
  if (ip !== null && openai.has(ip)) {
    const subject = openAiSubject(body);
    // Hashed before it goes anywhere: the API needs to tell people apart, not to hold their id.
    const id = subject
      ? base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(subject))).slice(0, 16))
      : await session();
    return { pool: "chatgpt", countedAs: "ChatGPT user", ...(id ? { id: `chatgpt:${id}` } : {}) };
  }
  return { id: address, countedAs: "IP address" };
}
