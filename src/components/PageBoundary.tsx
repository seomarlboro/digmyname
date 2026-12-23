import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Keeps a page that failed to load or render from blanking the whole site. */
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center" role="alert">
        <h1 className="section-title">This page did not load</h1>
        <p className="mt-3 max-w-md text-muted-foreground">
          The connection dropped or the site was just updated. Reloading usually fixes it.
        </p>
        <Button size="lg" className="mt-7" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </main>
    );
  }
}

export default PageBoundary;
