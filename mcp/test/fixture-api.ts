/** A stand-in for the public API: fixed answers in the shapes `public-api` returns. */
const free = {
  available: true,
  cheapest_registrar: { name: "Spaceship", reg_price_usd: 4.18, renew_price_usd: 6.73, promo_code: "COM67" },
  price_usd: 4.18,
};
const byTld: Record<string, object> = {
  com: free,
  io: { available: false, since_year: 2010 },
  ai: { available: true, price_unverified: true },
  dev: { available: false, uncertain: true, uncertain_reason: "registry_throttled" },
  tech: { available: false, registry_reserved: true },
  // No year inline: the server asks /age for it.
  org: { available: false, since_year: null },
};
const row = (domain: string) => ({
  domain,
  buy_url: `https://buy.test/${domain}`,
  search_url: `https://digmyname.com/?q=${domain.split(".")[0]}`,
  ...(byTld[domain.split(".").slice(1).join(".")] ?? { available: false, uncertain: true }),
});

export function fixtureApi(url: string): Response {
  const { pathname, searchParams: q } = new URL(url);
  const headers = { "x-dmn-via": "mcp" };
  if (pathname.endsWith("/check")) return Response.json({ result: row(q.get("domain")!) }, { headers });
  if (pathname.endsWith("/search")) {
    const tlds = (q.get("tlds") ?? "com,io,ai").split(",");
    return Response.json({ results: tlds.map((t) => row(`${q.get("q")}.${t}`)) }, { headers });
  }
  if (pathname.endsWith("/registrars")) {
    const registrars =
      q.get("tld") === "xyz"
        ? [
            { name: "GoDaddy", reg_price_usd: 1.69, renew_price_usd: 21.99, three_year_total_usd: 45.67 },
            { name: "Cloudflare", reg_price_usd: 13.5, renew_price_usd: 13.5, three_year_total_usd: 40.5, price_verified_at: "2026-12-20T04:00:00Z" },
          ]
        : [];
    return Response.json({ tld: q.get("tld"), registrars }, { headers });
  }
  if (pathname.endsWith("/age")) {
    const results = q.get("domains")!.split(",").map((domain) => ({ domain, created: "1995-11-14T00:00:00Z", expires: "2031-11-13T00:00:00Z" }));
    return Response.json({ results }, { headers });
  }
  return Response.json({ error: "not_found" }, { status: 404, headers });
}
