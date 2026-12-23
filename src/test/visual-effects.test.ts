import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initPointerGlow } from "@/lib/pointerGlow";
import { revealTheme } from "@/lib/themeReveal";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const media = (matches: (q: string) => boolean) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: matches(q), addEventListener() {}, removeEventListener() {} }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("card edge light", () => {
  it("adds no listener on a touch screen", () => {
    media(() => false);
    const add = vi.spyOn(document, "addEventListener");
    initPointerGlow();
    expect(add).not.toHaveBeenCalled();
  });

  it("writes the cursor position on the card under it", () => {
    media(() => true);
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => { cb(); return 0; });
    document.body.innerHTML = `<div class="card-hover"><b>x</b></div>`;
    initPointerGlow();
    document.querySelector("b")!.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 40, clientY: 12 }));
    expect(document.querySelector<HTMLElement>(".card-hover")!.style.getPropertyValue("--px")).toBe("40px");
  });
});

describe("theme reveal", () => {
  it("switches at once for visitors who asked for less motion", () => {
    media((q) => q.includes("reduce"));
    const start = vi.fn();
    (document as unknown as { startViewTransition?: unknown }).startViewTransition = start;
    const apply = vi.fn();
    revealTheme(document.body, apply);
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    expect(apply).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
  });
});

describe("pre-hydration shell", () => {
  // The shell is painted before React; a class that differs makes the header jump.
  it("draws the header navigation and the search field with React's classes", () => {
    const shell = read("index.html");
    const header = read("src/components/Header.tsx");
    const nav = /<nav class(?:Name)?="([^"]+)" aria-label="Primary">/;
    expect(shell.match(nav)?.[1]).toBeTruthy();
    expect(shell.match(nav)?.[1]).toBe(header.match(nav)?.[1]);
    const field = /"(flex w-full min-w-0 flex-1 items-center gap-0\.5 rounded-\[100px\][^"]*)"/;
    expect(shell.match(field)?.[1]).toBeTruthy();
    expect(shell.match(field)?.[1]).toBe(read("src/components/DomainSearch.tsx").match(field)?.[1]);
  });
});

describe("the home page keeps its own look (owner's decision, 2026-12-23)", () => {
  it("the new effects are scoped to the info pages", () => {
    const css = read("src/index.css");
    for (const effect of [".card-hover::before", ".btn-gradient::after", ".btn-gradient:hover::after"]) {
      for (const line of css.split("\n").filter((l) => l.includes(`${effect} {`))) expect(line.trim().startsWith(".page-surface ")).toBe(true);
    }
    expect(read("src/pages/Index.tsx")).not.toContain("page-surface");
  });
});
