import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PageBoundary from "@/components/PageBoundary";
import { reloadOnStaleChunk } from "@/lib/staleChunk";

describe("a tab that was open during a deploy", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("reloads once, not in a loop", () => {
    const reload = vi.fn();
    let now = 1_000_000;
    const stop = reloadOnStaleChunk(reload, () => now);
    const fail = () => window.dispatchEvent(new Event("vite:preloadError"));
    fail();
    fail();
    expect(reload).toHaveBeenCalledTimes(1);
    now += 61_000;
    fail();
    expect(reload).toHaveBeenCalledTimes(2);
    stop();
  });

  it("shows a message instead of a blank page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = () => {
      throw new TypeError("Failed to fetch dynamically imported module");
    };
    render(<PageBoundary><Broken /></PageBoundary>);
    expect(screen.getByRole("alert")).toHaveTextContent("This page did not load");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });
});
