import type { RefObject } from "react";
import { Link } from "react-router-dom";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { isActive, navItems } from "@/lib/navItems";

interface MobileNavProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pathname: string;
  /** The menu button: it lives outside this lazy chunk, so focus is handed back by hand. */
  returnFocusTo: RefObject<HTMLButtonElement>;
}

const MobileNav = ({ open, onOpenChange, pathname, returnFocusTo }: MobileNavProps) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent
      className="w-[82vw] max-w-xs border-border bg-background p-6"
      aria-describedby={undefined}
      onCloseAutoFocus={() => returnFocusTo.current?.focus()}
    >
      <SheetTitle className="pr-8 text-left text-xl">Navigate</SheetTitle>
      <nav className="mt-8 flex flex-col" aria-label="Primary">
        {navItems.map((item) => {
          const active = isActive(item, pathname);
          return (
            <SheetClose asChild key={item.to}>
              <Link
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={`border-b border-border/60 py-4 text-lg font-semibold transition-colors hover:text-foreground ${
                  active ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {item.label}
              </Link>
            </SheetClose>
          );
        })}
      </nav>
    </SheetContent>
  </Sheet>
);

export default MobileNav;
