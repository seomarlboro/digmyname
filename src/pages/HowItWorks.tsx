import { Link } from "react-router-dom";
import {
  Search,
  ShieldCheck,
  Globe,
  Network,
  Tag,
  AlertCircle,
  Check,
  X,
  Scale,
  Heart,
} from "lucide-react";
import Header from "@/components/Header";
import RouteHead from "@/seo/RouteHead";
import { Button } from "@/components/ui/button";
import VerdictLab from "@/components/VerdictLab";
import { SearchIcon, ShieldIcon, StoreIcon } from "@/components/StatIcons";
import { PageMain, PageHeader, Eyebrow, Stat, StatGrid, FeatureCard, Section, FaqList, CalloutBlock } from "@/components/PageKit";


/** The availability signals — and only those. Two run on every name; the third is the
 *  tie-breaker (supabase/functions/_shared/availability-rules.ts: shouldEscalateToDomainr).
 *  Pricing is a separate step (see the callout below the grid). */
const sources = [
  {
    icon: ShieldCheck,
    name: "IANA RDAP bootstrap",
    always: "Every name",
    detail:
      "Instead of relying on a single public RDAP proxy, we resolve the official IANA bootstrap file to talk directly to each TLD's authoritative registry server, with a verified address table for the popular extensions so the common case skips the lookup — far more reliable for .com, .ai and .xyz. Some zones publish no RDAP server at all (.co and .me among them); there the third signal carries the answer, and we drop extensions where nothing can confirm it.",
  },
  {
    icon: Network,
    name: "DNS-over-HTTPS (3 resolvers)",
    always: "Every name",
    detail:
      "A and NS lookups via Cloudflare, Google and AdGuard, hedged, confirm whether a domain has live infrastructure. Catches parked but resolving names that RDAP alone can miss.",
  },
  {
    icon: Search,
    name: "Fastly Domain Research",
    always: "When the two above are not enough",
    detail:
      "Aggregated registry status across hundreds of TLDs, including DPML and brand-block signals plus premium flags. It is a paid call, so it is not spent on names the first two already settle: it runs on an uncertain answer, a premium suspect, a brand-blocked name, the no-RDAP zones and the name you typed.",
  },
];

const comparison = [
  {
    feature: "Verification sources disclosed",
    us: true,
    instant: false,
    aggregator: false,
    basic: false,
  },
  {
    feature: "Honest \"Unverified\" state (never lies)",
    us: true,
    instant: false,
    aggregator: false,
    basic: false,
  },
  {
    feature: "Real premium prices from registrars",
    us: true,
    instant: true,
    aggregator: true,
    basic: false,
  },
  {
    feature: "6-registrar 3-year cost comparison",
    us: true,
    instant: false,
    aggregator: false,
    basic: false,
  },
  {
    feature: "Smart TLD prioritisation",
    us: true,
    instant: true,
    aggregator: true,
    basic: false,
  },
  {
    feature: "Save favourites (free account)",
    us: true,
    instant: false,
    aggregator: false,
    basic: true,
  },
  {
    feature: "No registrar lock-in / unbiased buy links",
    us: true,
    instant: false,
    aggregator: true,
    basic: false,
  },
];

const faqs = [
  {
    q: "Why do other tools sometimes mark domains incorrectly?",
    a: "Most checkers rely on a single source — usually a public RDAP proxy or a cached zone file. When that source times out (common for .io, .ai, .co) they silently default to either \"Available\" or \"Taken\" instead of admitting uncertainty. We run two independent signals on every name and bring in a third whenever those two are not enough, and we only report a definitive answer when they agree.",
  },
  {
    q: "What does the \"Unverified\" state mean?",
    a: "It means our sources disagreed or one of them failed, so we don't have high confidence. Rather than guess, we surface the uncertainty and give you a Retry button to re-check on demand. None of the tools we tested does this.",
  },
  {
    q: "Are the premium prices real?",
    a: "Yes. When a domain is flagged as premium we query Porkbun's pricing API to return the actual listed price. If we can't verify a price, we label it \"Premium\" without inventing a number.",
  },
  {
    q: "Do you favour a particular registrar?",
    a: "No. The Pricing page compares 6 registrars across 50+ TLDs and surfaces the best 3-year total cost — including renewal traps. Buy links go to whichever registrar you choose.",
  },
  {
    q: "Is DigMyName free?",
    a: "Yes — search, verification, premium pricing and registrar comparison are all free. Buy links go straight to the registrar with no affiliate tag, so we earn nothing when you register a domain.",
  },
  {
    q: "Is it fast, or accurate?",
    a: "Both, these days. We prioritise accuracy — and it's fast too: first answer under 0.5 s at the 95th percentile for a cold visitor (measured from the US and the EU, September 2026), full check with pricing usually within a second — the on-screen timer proves it live. When sources disagree we still say Unverified rather than guess.",
  },
];

const HowItWorks = () => {
  return (
    <div className="min-h-screen bg-background pb-20">
      <RouteHead path="/how-it-works">
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        })}</script>
      </RouteHead>

      <Header />

      <PageMain>
        <PageHeader
          eyebrow={<Eyebrow>Why DigMyName</Eyebrow>}
          title={
            <>
              Built for <span className="text-aurora-gradient">honesty,</span> not just speed.
            </>
          }
          lede="Most domain checkers rely on a single data source and quietly guess when it fails. DigMyName cross-checks two independent availability signals on every name, escalates to a third whenever those two fall short, and tells you when it still isn't sure — so you never buy a domain that turns out to be taken, or skip one that was actually free."
        >
          {/* Counts, not slogans: each number here is something you can verify on the site. */}
          <StatGrid cols={3}>
            <Stat value="2+1" label="Signals per name" accent="mint" icon={SearchIcon} />
            <Stat value="6" label="Registrars compared" accent="violet" icon={StoreIcon} />
            <Stat value="0" label="Guesses shown as facts" accent="warning" icon={ShieldIcon} />
          </StatGrid>

        </PageHeader>


        {/* Sources */}
        <Section
          title="Two signals always, a third when they are not enough"
          lede="RDAP and DNS run in parallel on every name. The third is a paid call, so it is spent where it decides the answer: when those two disagree or time out, on a premium suspect, on a brand-blocked name, on the zones that publish no RDAP (.co, .me), and on the one name you typed. We only commit to an answer when the signals agree."
        >
          <div className="grid gap-4 lg:grid-cols-3">
            {sources.map((s, i) => (
              <FeatureCard
                key={s.name}
                icon={s.icon}
                index={String(i + 1).padStart(2, "0")}
                title={s.name}
              >
                <span className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{s.always}</span>
                {s.detail}
              </FeatureCard>
            ))}
          </div>
          {/* Pricing is a different question with a different source; it never votes on availability. */}
          <CalloutBlock
            variant="accent"
            className="!mt-4"
            icon={Tag}
            title="Then, separately: the price"
            body="For likely-premium names we query Porkbun's live catalog for the real listed price — no guessing, no fake markup. Pricing never influences the availability verdict above; it only decides what the buy button says."
          />
        </Section>

        <Section title="Try to make us guess" lede="Set what the two sources answer and see what the card would say.">
          <VerdictLab />
        </Section>

        {/* Unverified state */}
        <Section title={'The "Unverified" state'}>
          <div className="surface-card p-8">
            <div className="icon-frame icon-frame-warning mb-5 h-14 w-14 [&>svg]:h-7 [&>svg]:w-7">
              <AlertCircle />
            </div>
            <p className="mb-4 text-muted-foreground leading-relaxed">
              When our sources disagree, or a registry server times out, every
              other tool we tested defaults to either{" "}
              <span className="font-semibold text-foreground">Available</span>{" "}
              or <span className="font-semibold text-foreground">Taken</span>{" "}
              — and you have no way of knowing which one was a guess.
            </p>
            <p className="text-muted-foreground leading-relaxed">
              DigMyName labels those results{" "}
              <span className="font-semibold text-warning">Unverified</span> and
              gives you a Retry button. It's the difference between a tool that
              sells confidence and one that earns it.
            </p>
          </div>
        </Section>

        {/* Comparison */}
        <Section
          title="How we compare"
          lede="Honest take after using each tool ourselves."
        >
          <div className="surface-card-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/50 text-left">
                    <th className="px-4 py-3 font-semibold text-foreground">
                      Feature
                    </th>
                    <th className="px-3 py-3 text-center font-semibold text-mint bg-mint/5">
                      DigMyName
                    </th>
                    <th className="px-3 py-3 text-center font-medium text-muted-foreground">
                      Typical instant checker
                    </th>
                    <th className="px-3 py-3 text-center font-medium text-muted-foreground">
                      Aggregator
                    </th>
                    <th className="px-3 py-3 text-center font-medium text-muted-foreground">
                      Basic checker
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr
                      key={row.feature}
                      className="border-b border-border/40 transition-colors last:border-0 hover:bg-muted/10"
                    >
                      <td className="px-4 py-3 text-foreground">
                        {row.feature}
                      </td>
                      {[row.us, row.instant, row.aggregator, row.basic].map(
                        (v, i) => (
                          <td key={i} className={`px-3 py-3.5 text-center ${i === 0 ? "bg-mint/5" : ""}`}>
                            {v ? (
                              <Check
                                className={`mx-auto h-4 w-4 ${
                                  i === 0 ? "text-mint" : "text-available"
                                }`}
                              />
                            ) : (
                              <X className="mx-auto h-4 w-4 text-muted-foreground/60" />
                            )}
                          </td>
                        )
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Based on public testing in 2026. Features change — let us know if
            something here is out of date.
          </p>
        </Section>

        {/* What we don't claim */}
        <Section
          title={<>What we're <span className="text-muted-foreground">not</span></>}
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <FeatureCard icon={() => <Globe className="text-muted-foreground" />} title="Not 800+ TLDs">
              We curate a focused set of extensions instead of listing every obscure ccTLD. Quality
              over noise.
            </FeatureCard>
            <FeatureCard icon={() => <Scale className="text-muted-foreground" />} title="Not a registrar">
              We don't sell domains. We help you find the right one and buy it from whichever
              registrar you prefer.
            </FeatureCard>
            <FeatureCard icon={() => <Heart className="text-muted-foreground" />} title="Not an affiliate farm">
              Buy links carry no affiliate tag and pay us nothing. Registrars are ranked by
              their price alone.
            </FeatureCard>
          </div>
        </Section>

        {/* FAQ */}
        <Section title="Frequently asked">
          <FaqList items={faqs.map((f) => ({ q: f.q, a: f.a }))} />
        </Section>

        {/* Developers */}
        <CalloutBlock
          variant="inline"
          title="For developers & AI agents"
          body="Free, no-auth JSON API — 60 requests / 60 s per IP, no key."
          action={
            <Button asChild variant="outline" className="shrink-0">
              <Link to="/api">Read the API docs →</Link>
            </Button>
          }
        />



        <Section
          title="Try an honest search."
          lede="Type any name and see cross-checked verification in action."
          align="center"
          className="text-center"
        >
          <Button asChild size="lg" variant="gradient">
            <Link to="/">Start searching</Link>
          </Button>
        </Section>
      </PageMain>
    </div>
  );
};

export default HowItWorks;
