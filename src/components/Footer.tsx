import { Link, useLocation } from "react-router-dom";
import BadgeMarquee from "@/components/BadgeMarquee";
import ShovelLogo from "@/components/ShovelLogo";
import { FOOTER_TLDS } from "@/generated/tld-links";
import { HOME_BADGES } from "@/lib/directoryBadges";

const GITHUB_URL = "https://github.com/seomarlboro/digmyname";
const API_BASE = "https://api.digmyname.com/functions/v1/public-api";

const product = [
  { to: "/", label: "Domains" },
  { to: "/pricing", label: "Pricing" },
  { to: "/how-it-works", label: "How it works" },
  { to: "/speed", label: "Speed" },
  { to: "/mcp", label: "MCP" },
  { to: "/api", label: "API" },
];

const Footer = () => {
  const isHome = useLocation().pathname === "/";
  return (
  // On the home page the filter bar floats over the bottom (hence lg:pb-40); the last rows must clear it.
  <footer className="relative z-10 mt-8 border-t border-border/60 bg-background">
    <div className={`content-wrap py-12 ${isHome ? "lg:pb-40" : ""}`}>
      <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Link to="/" className="flex items-center gap-2.5">
            <ShovelLogo className="h-7 w-7" />
            <span className="logo-text text-foreground">DigMyName</span>
          </Link>
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            Honest domain search. Three availability signals, real registrar prices,
            no guesses shown as facts.
          </p>
        </div>

        <div>
          <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Product
          </h2>
          <ul className="mt-4 space-y-2 text-sm">
            {product.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  className="text-muted-foreground transition-colors hover:text-foreground"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            Developers
          </h2>
          <ul className="mt-4 space-y-2 text-sm">
            <li>
              <Link to="/api" className="text-muted-foreground transition-colors hover:text-foreground">
                API docs
              </Link>
            </li>
            <li>
              <a href="/llms.txt" className="text-muted-foreground transition-colors hover:text-foreground">
                /llms.txt
              </a>
            </li>
            <li>
              <a
                href={`${API_BASE}/openapi.json`}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                /openapi.json
              </a>
            </li>
            <li>
              <a
                href="/.well-known/ai-plugin.json"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                /.well-known/ai-plugin.json
              </a>
            </li>
            <li>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                GitHub
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            About
          </h2>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>Not a registrar</li>
            <li>No hidden markup</li>
            <li>Buy links go straight to the registrar, with no affiliate tag — the price you see is the registrar's own.</li>
            <li className="pt-2">
              <Link to="/privacy" className="transition-colors hover:text-foreground">Privacy</Link>
              <span aria-hidden="true"> · </span>
              <Link to="/terms" className="transition-colors hover:text-foreground">Terms</Link>
              <span aria-hidden="true"> · </span>
              <Link to="/contact" className="transition-colors hover:text-foreground">Contact</Link>
            </li>
          </ul>
        </div>
      </div>

      <nav aria-label="Domain prices by extension" className="mt-10 border-t border-border/60 pt-6">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          Domain prices
        </h2>
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {FOOTER_TLDS.map((tld) => (
            <li key={tld}>
              <Link to={`/tld/${tld}`} className="font-mono text-muted-foreground transition-colors hover:text-foreground">
                .{tld}
              </Link>
            </li>
          ))}
          <li>
            <Link to="/tld" className="font-medium text-foreground transition-colors hover:text-mint">
              All extensions
            </Link>
          </li>
        </ul>
      </nav>

      <div className="mt-10 space-y-5 border-t border-border/60 pt-6">
        <BadgeMarquee />
        {isHome && <BadgeMarquee badges={HOME_BADGES} label="Listed on" reverse />}
      </div>

      <p className="mt-6 border-t border-border/60 pt-6 text-xs text-muted-foreground">
        Built in Ukraine 🇺🇦 · MIT licensed · © 2026 DigMyName
      </p>
    </div>
  </footer>
  );
};

export default Footer;
