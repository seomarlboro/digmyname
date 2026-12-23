import { MCP_VERSION } from "@/generated/mcp-version";
import { REMOTE_MCP_URL } from "@/generated/remote-mcp";
import RouteHead from "@/seo/RouteHead";
import { Link } from "react-router-dom";
import {
  Github,
  Puzzle,
  Sparkles,
  Bot,
  ArrowUpRight,
  Plus,
} from "lucide-react";
import { useEffect } from "react";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { trackSiteEvent } from "@/lib/siteEvents";
import WaitlistSection from "@/components/WaitlistSection";
import McpDemo from "@/components/McpDemo";
import { CodeBlock } from "@/components/CodeBlock";
import { NetworkIcon, StoreIcon, StopwatchIcon, LicenseIcon } from "@/components/StatIcons";
import { PageMain, PageHeader, Eyebrow, Stat, StatGrid, FeatureCard, Section, CalloutBlock } from "@/components/PageKit";



const GITHUB_URL = "https://github.com/seomarlboro/digmyname";
const NPM_URL = "https://www.npmjs.com/package/domain-check-skills-mcp";

const formats = [
  {
    n: "01",
    icon: Puzzle,
    title: "MCP Server",
    for: "Claude Code · Claude Desktop · Cursor · Windsurf · VS Code · Zed",
    href: `${GITHUB_URL}/tree/main/mcp`,
    badge: "Open standard",
  },
  {
    n: "02",
    icon: Sparkles,
    title: "Claude Skill",
    for: "Claude.ai web & desktop (Skills)",
    href: `${GITHUB_URL}/tree/main/skill`,
    badge: "One file",
  },
  {
    n: "03",
    icon: Bot,
    title: "Custom GPT",
    for: "Build your own in ChatGPT",
    href: `${GITHUB_URL}/tree/main/gpt`,
    badge: "Instructions + action",
  },
];

const tools = [
  {
    name: "check_domain",
    sig: "(domain: string)",
    icon: Sparkles,
    desc: "Live availability, premium flags, cheapest registrar and buy link for one domain. Shows registration year when taken, and says so when a price is not confirmed yet.",
  },
  {
    name: "search_domains",
    sig: "(query: string, tlds?: string)",
    icon: Puzzle,
    desc: "Check one name across 11 popular TLDs in parallel (or the ones you pass). Returns availability, the price once a registrar has confirmed it, and registration year for taken results.",
  },
  {
    name: "compare_registrars",
    sig: "(tld: string)",
    icon: StoreIcon,
    desc: "Registration, renewal, transfer and 3-year cost at 6 registrars, with the promo code when a price needs one.",
  },
  {
    name: "get_domain_age",
    sig: "(domain: string)",
    icon: StopwatchIcon,
    desc: "Registration year and expiration date for a taken domain via RDAP.",
  },
];

const configSnippet = `{
  "mcpServers": {
    "domain-check": {
      "command": "npx",
      "args": ["-y", "domain-check-skills-mcp"]
    }
  }
}`;

const vscodeSnippet = `{
  "servers": {
    "domain-check": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "domain-check-skills-mcp"]
    }
  }
}`;

const oneLineCommand = `claude mcp add domain-check -- npx -y domain-check-skills-mcp`;

/** Install links the editors register themselves: a click opens the editor, which asks before adding anything. */
const launch = { command: "npx", args: ["-y", "domain-check-skills-mcp"] };
const editorLinks = [
  { label: "Add to Cursor", href: `cursor://anysphere.cursor-deeplink/mcp/install?name=domain-check&config=${encodeURIComponent(btoa(JSON.stringify(launch)))}` },
  { label: "Add to VS Code", href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "domain-check", ...launch }))}` },
];

const Mcp = () => {
  useEffect(() => {
    // The referring site is recorded only as a category from a fixed list (siteEvents.ts sourceOf).
    trackSiteEvent("mcp_page_view");
  }, []);



  return (
    <>
      <RouteHead path="/mcp">
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "domain-check-skills-mcp",
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Cross-platform",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          softwareVersion: MCP_VERSION,
          downloadUrl: NPM_URL,
          codeRepository: GITHUB_URL,
          license: "https://opensource.org/licenses/MIT",
          description: "The fastest domain availability MCP server we've measured — dispute it at digmyname.com/speed. Checks in about half a second, ~0.1 s cached, from any LLM: Claude, Cursor, Windsurf, Continue. 6 registrars, 50+ TLDs.",
        })}</script>
      </RouteHead>

      <div className="min-h-screen bg-background relative overflow-hidden">
        <Header />

        <PageMain>
          <PageHeader
            eyebrow={
              <a
                href={NPM_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackSiteEvent("mcp_click", { target: "npm_pill" })}
                className="eyebrow transition-colors hover:bg-aurora/20"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-aurora opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-aurora" />
                </span>
                Live on npm · v{MCP_VERSION}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            }
            title={
              <>
                Domain availability,{" "}
                <span className="text-aurora-gradient">inside every LLM.</span>
              </>
            }
            lede={
              <>
                One install. Live answers in about half a second from DNS → RDAP → registrar APIs — straight into
                Claude, Cursor, ChatGPT and any MCP-compatible client. Fastest on the internet —{" "}
                <Link to="/speed" className="text-aurora hover:underline">dispute it</Link>. The server
                now calls <code className="font-mono text-foreground/80">api.digmyname.com</code>, a
                Cloudflare edge cache: repeat domain lookups return in about 0.1 s, first-time lookups run
                the full live check (about half a second, under 0.9 s at p95 — measured from the US and the EU, September 2026).
              </>
            }
            actions={
              <>
                <Button asChild size="lg">
                  <a
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackSiteEvent("mcp_click", { target: "github_hero" })}
                  >
                    <Github className="h-5 w-5" />
                    View on GitHub
                  </a>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link to="/?q=example.com" onClick={() => trackSiteEvent("mcp_click", { target: "try_live_search" })}>
                    Try a live search
                  </Link>
                </Button>
              </>
            }
          >
            <StatGrid>
              <Stat value="50+" label="TLDs covered" accent="mint" icon={NetworkIcon} />
              <Stat value="6" label="Registrars compared" accent="violet" icon={StoreIcon} />
              <Stat value="≈0.5s" label="First-time check, median" icon={StopwatchIcon} />
              <Stat value="MIT" label="Open source" icon={LicenseIcon} />
            </StatGrid>

          </PageHeader>


          {/* Three formats */}
          <Section title="Three drop-in formats">
            <div className="grid gap-4 lg:grid-cols-3">
              {formats.map((f) => (
                <FeatureCard
                  key={f.title}
                  as="a"
                  icon={f.icon}
                  index={f.n}
                  title={f.title}
                  href={f.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    trackSiteEvent("mcp_click", { target: `format_${f.title.toLowerCase().replace(/\s+/g, "_")}` })
                  }
                  footer={
                    <>
                      <Badge variant="outline" className="text-xs">
                        {f.badge}
                      </Badge>
                      <span className="text-sm text-primary dark:text-violet inline-flex items-center gap-1 group-hover:gap-2 transition-all font-medium">
                        Install <ArrowUpRight className="w-4 h-4" />
                      </span>
                    </>
                  }
                >
                  {f.for}
                </FeatureCard>
              ))}
            </div>
          </Section>

          {/* Quick start */}
          <Section
            title="Up & running in 30 seconds"
            lede={
              <>
                One command in Claude Code, one click in Cursor or VS Code. Anywhere else, add the JSON to the
                client's MCP config and restart it.
              </>
            }
          >
            {/* Install snippets */}
            <CodeBlock
              tabs={[
                { label: "Claude Code", language: "bash", code: oneLineCommand },
                { label: "Claude Desktop · Cursor · Windsurf", language: "json", code: configSnippet },
                { label: "VS Code", language: "json", code: vscodeSnippet },
              ]}
              onCopy={(label) => trackSiteEvent("mcp_copy", { target: label === "Claude Code" ? "claude_code" : label === "VS Code" ? "other" : "claude_desktop_config_json" })}
            />


            <div className="mt-4 flex flex-wrap gap-3">
              {editorLinks.map((l) => (
                <Button key={l.label} asChild variant="outline">
                  <a href={l.href} onClick={() => trackSiteEvent("mcp_click", { target: "other" })}>
                    <Plus className="h-4 w-4" />
                    {l.label}
                  </a>
                </Button>
              ))}
            </div>
          </Section>

          {/* Present only in a build during which the hosted server answered (scripts/remote-mcp-probe.ts). */}
          {REMOTE_MCP_URL && (
            <Section
              title="Or connect by URL"
              lede="For assistants on the web: the same four tools with the same answers, nothing to install and no sign-in."
            >
              <CodeBlock
                tabs={[
                  { label: "Server URL", language: "bash", code: REMOTE_MCP_URL },
                  { label: "Claude Code", language: "bash", code: `claude mcp add --transport http domain-check ${REMOTE_MCP_URL}` },
                ]}
                onCopy={() => trackSiteEvent("mcp_copy", { target: "other" })}
              />
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <FeatureCard icon={Sparkles} title="Claude">
                  Customize → Connectors → Add custom connector. Paste the URL and choose “No sign-in”.
                </FeatureCard>
                <FeatureCard icon={Bot} title="ChatGPT">
                  Plugins → + → Add custom MCP server. Paste the URL and choose no authentication. OpenAI offers this
                  to Business, Enterprise and Edu workspaces, on the web.
                </FeatureCard>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                Limits: 10 requests in 10 seconds and 5,000 domains a day per caller. Everyone who connects through
                Claude also shares 50,000 domains a day, and so does everyone on ChatGPT.
              </p>
            </Section>
          )}

          <Section title="Then just ask" lede="Pick a question to see the call your assistant makes and the answer it reads.">
            <McpDemo />
          </Section>

          {/* Tools */}
          <Section title="Tools exposed">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tools.map((t, i) => (
                <FeatureCard
                  key={t.name}
                  icon={t.icon}
                  index={`0${i + 1}`}
                  mono
                  title={
                    <span className="flex flex-wrap items-baseline gap-2">
                      {t.name}
                      <span className="text-sm font-normal text-muted-foreground">{t.sig}</span>
                    </span>
                  }
                >
                  {t.desc}
                </FeatureCard>
              ))}
            </div>
          </Section>

          {/* Waitlist */}
          <WaitlistSection />

          {/* Footer CTA */}
          <CalloutBlock
            variant="centered"
            eyebrow="MIT licensed · Built in Ukraine 🇺🇦"
            title="PRs welcome. Stars appreciated."
            body="Open issues, ship features, or fork it for your own registrar."
            action={
              <Button asChild size="lg">
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackSiteEvent("mcp_click", { target: "github_footer" })}
                >
                  <Github className="w-5 h-5" />
                  Star on GitHub
                </a>
              </Button>
            }
          />

        </PageMain>
      </div>
    </>
  );
};

export default Mcp;
