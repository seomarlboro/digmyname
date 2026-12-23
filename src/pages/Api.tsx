import { Link } from "react-router-dom";
import { Terminal, Zap, KeyRound, Bot } from "lucide-react";
import Header from "@/components/Header";
import RouteHead from "@/seo/RouteHead";
import ApiPlayground from "@/components/ApiPlayground";
import { API_BASE } from "@/lib/publicApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/CodeBlock";
import { trackSiteEvent } from "@/lib/siteEvents";
import WaitlistSection from "@/components/WaitlistSection";
import { NetworkIcon, StopwatchIcon, LicenseIcon } from "@/components/StatIcons";
import { PageMain, PageHeader, Section, Eyebrow, Stat, StatGrid, FeatureCard, DataTable } from "@/components/PageKit";

const endpoints = [
  {
    method: "GET",
    path: "/check?domain=acmeforge.io",
    desc: "One domain: availability, premium flag, and the price once it is confirmed for that name.",
  },
  {
    method: "GET",
    path: "/search?q=acme&tlds=com,io,ai",
    desc: "One name across up to 12 extensions in a single call.",
  },
  {
    method: "GET",
    path: "/registrars?tld=io",
    desc: "Cheapest registrars for a TLD, with renewal and 3-year cost.",
  },
  {
    method: "GET",
    path: "/age?domain=stripe.com",
    desc: "Registration and expiry date of a registered domain.",
  },
  {
    method: "GET",
    path: "/openapi.json",
    desc: "Full OpenAPI 3 schema — import into any agent or client generator.",
  },
];

const Api = () => {
  return (
    <div className="min-h-screen bg-background">
      <RouteHead path="/api">
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebAPI",
          name: "DigMyName Public API",
          url: "https://digmyname.com/api",
          documentation: "https://digmyname.com/api",
          termsOfService: "https://digmyname.com/terms",
          provider: { "@type": "Organization", name: "DigMyName", url: "https://digmyname.com/" },
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        })}</script>
      </RouteHead>

      <Header />

      <PageMain>
        <PageHeader
          eyebrow={<Eyebrow live>Free · no auth · no key</Eyebrow>}
          title={
            <>
              A domain API built for{" "}
              <span className="text-aurora-gradient">agents and humans.</span>
            </>
          }
          lede="One HTTP GET tells you whether a domain is free, what a standard registration costs, and which registrar is cheapest. No signup, no API key, no scraping — ChatGPT, Claude, Perplexity and your own scripts can call it directly."
          actions={
            <>
              <Button asChild size="lg">
                <a href="#try-it">
                  <Terminal className="h-5 w-5" />
                  Try a live request
                </a>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/mcp">Use it inside your LLM</Link>
              </Button>
            </>
          }
        >
          <StatGrid cols={3}>
            <Stat value="60/min" label="Requests per IP" accent="mint" icon={NetworkIcon} />
            <Stat value="≈0.5s" label="First-time check, median" icon={StopwatchIcon} />
            <Stat value="$0" label="No key, no auth" accent="violet" icon={LicenseIcon} />
          </StatGrid>
        </PageHeader>

        <div id="try-it" className="scroll-mt-24" />
        <Section title="Try it here" lede="A real request from your browser. The time next to the answer is yours, not ours.">
          <ApiPlayground />
        </Section>

        <Section
          title="Quick start"
          lede="Copy, paste, ship. Same endpoint from a terminal, a browser or an agent. Requests go through a global Cloudflare edge cache — a repeat lookup for the same domain within 60 seconds comes back in about 0.1 s, while a first-time lookup runs the full live check (about half a second)."
        >
          <CodeBlock
            onCopy={(label) => trackSiteEvent("api_copy", { target: label })}
            tabs={[
              {
                label: "cURL",
                language: "bash",
                code: `curl "${API_BASE}/check?domain=acmeforge.io"`,
              },
              {
                label: "JavaScript",
                language: "javascript",
                code: `const res = await fetch(
  "${API_BASE}/check?domain=acmeforge.io"
);
const { result } = await res.json();
console.log(result.available, result.price_usd, result.cheapest_registrar?.name);`,
              },
              {
                label: "Python",
                language: "python",
                code: `import requests

url = "${API_BASE}/check"
res = requests.get(url, params={"domain": "acmeforge.io"})
print(res.json()["result"]["available"])`,
              },
              {
                label: "Response",
                language: "json",
                code: `{
  "result": {
    "domain": "acmeforge.io",
    "available": true,
    "uncertain": false,
    "premium": false,
    "likely_premium": false,
    "price_usd": 28.12,
    "for_sale": false,
    "for_sale_via": null,
    "listing_url": null,
    "cheapest_registrar": {
      "name": "Porkbun",
      "reg_price_usd": 28.12,
      "renew_price_usd": 51.8,
      "promo_code": null,
      "affiliate_url": null,
      "register_url": "https://porkbun.com/checkout/search?q=acmeforge.io"
    },
    "buy_url": "https://porkbun.com/checkout/search?q=acmeforge.io",
    "search_url": "https://digmyname.com/?q=acmeforge&utm_source=mcp&utm_medium=api&utm_campaign=domain-check-skills"
  }
}`,
              },
            ]}
          />
        </Section>

        <Section title="Endpoints" lede="Five routes, all GET, all JSON.">
          <DataTable
            columns={[
              {
                header: "Method",
                width: "90px",
                cell: (e) => (
                  <Badge variant="outline" className="w-fit font-mono text-[11px]">
                    {e.method}
                  </Badge>
                ),
              },
              {
                header: "Endpoint",
                width: "1fr",
                cell: (e) => (
                  <code className="font-mono text-sm font-semibold text-foreground">{e.path}</code>
                ),
              },
              {
                header: "Description",
                width: "1.2fr",
                cell: (e) => <span className="text-sm text-muted-foreground">{e.desc}</span>,
              },
            ]}
            rows={endpoints}
            rowKey={(e) => e.path}
            minWidth="640px"
          />
        </Section>

        <Section
          title="Agent discovery"
          lede="Machine-readable entry points, so an agent never has to scrape the site."
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <FeatureCard
              as="a"
              href="/.well-known/ai-plugin.json"
              icon={() => <Bot className="text-mint" />}
              mono
              title="/.well-known/ai-plugin.json"
            >
              Plugin manifest for ChatGPT-style tool discovery.
            </FeatureCard>
            <FeatureCard
              as="a"
              href={`${API_BASE}/openapi.json`}
              icon={() => <KeyRound className="text-violet" />}
              mono
              title="/openapi.json"
            >
              Full OpenAPI 3 schema for client and agent generation.
            </FeatureCard>
            <FeatureCard
              as="a"
              href="/llms.txt"
              icon={() => <Zap className="text-warning" />}
              mono
              title="/llms.txt"
            >
              Plain-text summary of what this site knows, for LLM crawlers.
            </FeatureCard>
          </div>
        </Section>

        <Section
          title="Limits & fair use"
          lede="No key, no account — just fair limits so the free tier stays fast for everyone."
        >
          <div className="surface-card p-6">
            <ul className="list-body">
              <li>
                60 requests per minute per IP, and no more than 10 in any 10 seconds. A burst beyond that gets{" "}
                <code className="font-mono text-xs">429</code> with{" "}
                <code className="font-mono text-xs">Retry-After</code>; one{" "}
                <code className="font-mono text-xs">/search</code> covers 12 extensions in a single request.
              </li>
              <li>
                5,000 domains per UTC day per IP. Past that the API answers{" "}
                <code className="font-mono text-xs">429 daily_quota</code> until midnight UTC. Enumerating a zone
                hits this; normal scripting and agent use does not. Need more? Write to us and say what you're
                building — it's free, and we raise it.
              </li>
              <li>No key, no account, no tracking of API callers beyond rate-limit counters.</li>
              <li>
                Outside .com, .net and .org a registry can price one name far above its neighbours, so a price is
                returned only once a registrar has quoted that very name. Until then the answer carries{" "}
                <code className="font-mono text-xs">price_unverified: true</code> and{" "}
                <code className="font-mono text-xs">price_usd: null</code>; the quote is requested after the response,
                and a later call returns the price — or <code className="font-mono text-xs">premium: true</code> with
                the registrar's figure. No number is the honest answer; the extension's standard price would be a guess.
                A registrar only prices names for us: if it refuses a name the registry lists as free, the answer is{" "}
                <code className="font-mono text-xs">uncertain</code> with{" "}
                <code className="font-mono text-xs">uncertain_reason: "not_sold_at_registrar"</code>, never "taken".
              </li>
              <li>
                <code className="font-mono text-xs">registry_reserved: true</code> (always with{" "}
                <code className="font-mono text-xs">available: false</code>) means the registry holds the name back:
                nobody has registered it, and nobody can.
              </li>
              <li>
                Repeat lookups within 60 seconds are served from a Cloudflare edge cache (~0.1 s);
                first-time lookups run the full live check (about half a second, under 0.9 s at p95 —
                measured from the US and the EU, September 2026).
              </li>
              <li>
                Please link back to{" "}
                <a href="https://digmyname.com/" className="text-aurora hover:underline">
                  digmyname.com
                </a>{" "}
                when you surface our data to users.
              </li>
              <li>
                The <Link to="/terms" className="text-aurora hover:underline">terms of use</Link> and{" "}
                <Link to="/privacy" className="text-aurora hover:underline">privacy policy</Link> cover the API too — in short: results as-is, no scraping around the limit, no reselling the feed.
              </li>
            </ul>
          </div>
        </Section>

        <WaitlistSection />
      </PageMain>
    </div>
  );
};

export default Api;
