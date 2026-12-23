import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Three real calls and what the server printed for them on DEMO_DATE.
 * Prices move, so the caption carries the date; nothing here is invented.
 */
const DEMO_DATE = "23 December 2026";

const demos = [
  {
    ask: "Is acmeforge.io free, and what will it cost me?",
    call: 'check_domain { "domain": "acmeforge.io" }',
    lines: ["acmeforge.io — AVAILABLE", "  cheapest: Porkbun $28.12 first year, then $51.80/yr", "  buy: https://porkbun.com/checkout/search?q=acmeforge.io"],
  },
  {
    ask: "Where can I still get acmeforge?",
    call: 'search_domains { "query": "acmeforge", "tlds": "com,io" }',
    lines: ["AVAILABLE (1):", "acmeforge.io — AVAILABLE", "  cheapest: Porkbun $28.12 first year, then $51.80/yr", "", "TAKEN (1):", "acmeforge.com — TAKEN", "  registered since: 2015"],
  },
  {
    ask: "How old is github.com?",
    call: 'get_domain_age { "domain": "github.com" }',
    lines: ["github.com — registered 2007-10-09, expires 2028-10-09"],
  },
];

const toneOf = (line: string) =>
  /AVAILABLE/.test(line) ? "text-available" : /TAKEN/.test(line) ? "text-taken" : line.startsWith("  ") ? "text-muted-foreground" : "text-foreground";

/** What a question turns into: the prompt, the tool call, the answer the assistant reads. */
const McpDemo = () => {
  const [active, setActive] = useState(0);
  const demo = demos[active];

  return (
    <figure>
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="flex flex-col gap-2">
          {demos.map((d, i) => (
            <button
              key={d.ask}
              type="button"
              aria-pressed={i === active}
              onClick={() => setActive(i)}
              className={cn(
                "surface-card flex-1 px-5 py-4 text-left text-base transition-colors",
                i === active ? "!border-aurora/60 text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              “{d.ask}”
            </button>
          ))}
        </div>
        <div className="surface-card top-hairline min-w-0 overflow-x-auto p-5 font-mono text-sm leading-relaxed sm:p-6 lg:min-h-[17rem]" aria-live="polite">
          <div key={active}>
            <p className="reveal-line whitespace-pre text-violet">
              <span aria-hidden="true">→ </span>
              {demo.call}
            </p>
            <div className="mt-4">
              {demo.lines.map((line, i) => (
                <p key={i} className={cn("reveal-line min-h-[1.6em] whitespace-pre", toneOf(line))} style={{ animationDelay: `${250 + i * 60}ms` }}>
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-muted-foreground">Recorded answers from {DEMO_DATE}; prices change. Yours are live.</figcaption>
    </figure>
  );
};

export default McpDemo;
