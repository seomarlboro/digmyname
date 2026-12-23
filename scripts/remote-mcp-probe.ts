/** The hosted MCP server's address (mcp/remote, docs/DIGMYNAME_ARCHITECTURE.md §16). */
const REMOTE_MCP_URL = "https://mcp.digmyname.com/mcp";

/**
 * The address if the hosted server answers a real question correctly right now,
 * else `null`, and then the site does not mention it. The question goes all the
 * way to the registry; example.com is registered, so it costs nothing.
 */
export async function probeRemoteMcp(doFetch: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await doFetch(REMOTE_MCP_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "check_domain", arguments: { domain: "example.com" } },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const { result } = (await res.json()) as { result?: { isError?: boolean; content?: Array<{ text?: string }> } };
    const text = result?.content?.[0]?.text ?? "";
    return !result?.isError && /example\.com\b.*\bTAKEN\b/.test(text) ? REMOTE_MCP_URL : null;
  } catch {
    return null;
  }
}
