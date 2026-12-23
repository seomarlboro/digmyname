import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { probeRemoteMcp } from "../../scripts/remote-mcp-probe";

const answer = (text: string, status = 200, isError = false) =>
  (async () => Response.json({ jsonrpc: "2.0", id: 1, result: { isError, content: [{ type: "text", text }] } }, { status })) as unknown as typeof fetch;

describe("the site names the hosted MCP server only when it works", () => {
  it("takes a correct answer to a real question as proof", async () => {
    expect(await probeRemoteMcp(answer("example.com — TAKEN\nregistered since: 1995"))).toBe("https://mcp.digmyname.com/mcp");
  });

  it.each([
    ["no DNS record or a timeout", (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch],
    ["the Worker without its key", answer("", 503)],
    ["a key the API does not accept", answer("Could not check example.com: the hosted server is not set up correctly.")],
    ["an uncertain answer", answer("example.com — UNKNOWN")],
    ["an error result", answer("example.com — TAKEN", 200, true)],
    ["a page that is not MCP", (async () => new Response("<html>")) as unknown as typeof fetch],
  ])("not on %s", async (_, doFetch) => {
    expect(await probeRemoteMcp(doFetch)).toBeNull();
  });

  it("the limits on /mcp are the ones the code applies", () => {
    const page = readFileSync("src/pages/Mcp.tsx", "utf8").replace(/\s+/g, " ");
    const wrangler = readFileSync("mcp/remote/wrangler.jsonc", "utf8");
    const quota = readFileSync("supabase/functions/_shared/api-quota.ts", "utf8");
    const cap = (name: string) => Number(new RegExp(`${name} = ([\\d_]+)`).exec(quota)![1].replace(/_/g, "")).toLocaleString("en-US");
    expect(wrangler).toMatch(/"CALLER_BURST".*"limit": 10, "period": 10/);
    expect(page).toContain("10 requests in 10 seconds");
    expect(page).toContain(`${cap("DEFAULT_DAILY_DOMAIN_CAP")} domains a day per caller`);
    expect(page).toContain(`shares ${cap("DEFAULT_DAILY_POOL_CAP")} domains a day`);
  });
});
