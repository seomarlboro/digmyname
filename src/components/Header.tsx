import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Heart, Menu, Moon, Sun, LogOut, User } from "lucide-react";
import ShovelLogo from "@/components/ShovelLogo";
import { Link, useLocation } from "react-router-dom";
import { useTheme } from "next-themes";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import AuthDialog from "@/components/LazyAuthDialog";
import { isActive, navItems } from "@/lib/navItems";
import { revealTheme } from "@/lib/themeReveal";

// The drawer brings the dialog primitives; it loads on the first press of the menu button.
const loadMobileNav = () => import("@/components/MobileNav");
const MobileNav = lazy(loadMobileNav);

const Header = () => {
  const { theme, setTheme } = useTheme();
  const { user, signOut } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [searchPinned, setSearchPinned] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onSearchStickyChange = (event: Event) => {
      setSearchPinned(event instanceof CustomEvent && event.detail === true);
    };
    window.addEventListener("search-sticky-change", onSearchStickyChange);
    return () => window.removeEventListener("search-sticky-change", onSearchStickyChange);
  }, []);

  const usesSharedSearchBackdrop = pathname === "/" && searchPinned;
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <>
      <header
        className={`sticky top-0 z-50 w-full transition-colors duration-300 ${
          scrolled && !usesSharedSearchBackdrop
            ? "border-b border-border/40 bg-background/80 backdrop-blur-xl"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="content-wrap flex h-16 items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5" aria-label="DigMyName home">
            <ShovelLogo className="h-8 w-8" />
            <span className="logo-text text-foreground">DigMyName</span>
          </Link>

          <nav className="hidden items-center gap-3 md:flex lg:gap-6" aria-label="Primary">
            {navItems.map((item) => {
              const active = isActive(item, pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={`whitespace-nowrap text-sm font-medium transition-colors hover:text-foreground lg:text-base ${
                    active ? "text-foreground underline decoration-mint/70 decoration-2 underline-offset-8" : "text-muted-foreground"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Button
              ref={menuButtonRef}
              variant="ghost"
              size="icon"
              className="text-muted-foreground md:hidden"
              aria-label="Open navigation"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onPointerDown={() => void loadMobileNav()}
              onClick={() => { setMenuMounted(true); setMenuOpen(true); }}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              onClick={(e) => (pathname === "/" ? setTheme(nextTheme) : revealTheme(e.currentTarget, () => setTheme(nextTheme)))}
              aria-label={`Switch to ${nextTheme} theme`}
              title={`Switch to ${nextTheme} theme`}
            >
              <Sun className="h-5 w-5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-5 w-5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>

            {user ? (
              <>
                <Button variant="ghost" size="icon" className="text-muted-foreground" asChild>
                  <Link to="/favorites" aria-label="Saved domains">
                    <Heart className="h-5 w-5" />
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground"
                  onClick={signOut}
                  aria-label="Sign out"
                >
                  <LogOut className="h-5 w-5" />
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-muted-foreground"
                onClick={() => setAuthOpen(true)}
                aria-label="Sign in"
              >
                <User className="h-4 w-4" />
                <span className="hidden sm:inline">Sign in</span>
              </Button>
            )}
          </div>
        </div>
      </header>
      {menuMounted && (
        <Suspense fallback={null}>
          <MobileNav open={menuOpen} onOpenChange={setMenuOpen} pathname={pathname} returnFocusTo={menuButtonRef} />
        </Suspense>
      )}
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
    </>
  );
};

export default Header;
