import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Heart, Search, Trash2, User } from "lucide-react";
import Header from "@/components/Header";
import AuthDialog from "@/components/LazyAuthDialog";
import { Eyebrow, PageHeader, PageMain } from "@/components/PageKit";
import RouteHead from "@/seo/RouteHead";
import { useAuth } from "@/hooks/useAuth";
import { useFavorites } from "@/hooks/useFavorites";
import { Button } from "@/components/ui/button";

const Empty = ({ title, body, children }: { title: string; body: string; children: React.ReactNode }) => (
  <div className="surface-card top-hairline flex flex-col items-center px-6 py-16 text-center">
    <div className="icon-frame icon-frame-accent">
      <Heart />
    </div>
    <h2 className="section-title mt-6">{title}</h2>
    <p className="mt-2 max-w-md text-muted-foreground">{body}</p>
    <div className="mt-7 flex flex-wrap justify-center gap-3">{children}</div>
  </div>
);

const Favorites = () => {
  const { user, loading } = useAuth();
  const { favorites, isLoading, toggleFavorite } = useFavorites();
  const [authOpen, setAuthOpen] = useState(false);
  const names = [...favorites].sort();

  return (
    <div className="min-h-screen bg-background">
      <RouteHead path="/favorites" />
      <Header />
      <PageMain>
        <PageHeader
          eyebrow={<Eyebrow>Saved</Eyebrow>}
          title={
            <>
              Your <span className="text-aurora-gradient">shortlist.</span>
            </>
          }
          lede="Names you marked with a heart in the search results."
        />

        {!loading && !user && (
          <Empty title="Sign in to see your names" body="The list is kept in your free account, so it is the same on every device.">
            <Button size="lg" onClick={() => setAuthOpen(true)}>
              <User className="h-4 w-4" />
              Sign in
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/">Search a domain</Link>
            </Button>
          </Empty>
        )}

        {user && !isLoading && names.length === 0 && (
          <Empty title="Nothing saved yet" body="Press the heart on a search result and the name lands here.">
            <Button asChild size="lg">
              <Link to="/">
                <Search className="h-4 w-4" />
                Search a domain
              </Link>
            </Button>
          </Empty>
        )}

        {user && names.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {names.map((domain) => {
              const dot = domain.indexOf(".");
              return (
                <li key={domain} className="surface-card card-hover flex items-center gap-2 py-3 pl-5 pr-3">
                  <Link
                    to={`/?q=${encodeURIComponent(domain)}`}
                    aria-label={`Check ${domain} again`}
                    className="group flex min-w-0 flex-1 items-center gap-3 py-1 font-display text-lg font-bold tracking-tight"
                  >
                    <span className="truncate">
                      {domain.slice(0, dot)}
                      <span className="text-mint">{domain.slice(dot)}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" />
                  </Link>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => toggleFavorite(domain)}
                    aria-label={`Remove ${domain} from favorites`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </PageMain>
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
    </div>
  );
};

export default Favorites;
