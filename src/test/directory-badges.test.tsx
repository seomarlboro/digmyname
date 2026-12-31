import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import BadgeMarquee from "@/components/BadgeMarquee";
import Footer from "@/components/Footer";
import { BADGE_GAP, DIRECTORY_BADGES, HOME_BADGES, badgeRel, badgesFor, badgeWidth, lapRepeats } from "@/lib/directoryBadges";
import { renderRouteHtml } from "@/seo/prerender";
import { ROUTES } from "@/seo/routes";

const template = readFileSync(resolve(__dirname, "../../index.html"), "utf8");

afterEach(() => vi.unstubAllGlobals());

describe("directory badges", () => {
  it("every built page carries its badges in the raw HTML: a plain link, and link + image in <noscript>", () => {
    for (const route of ROUTES) {
      const html = renderRouteHtml(template, route);
      const block = html.slice(html.indexOf("<!-- badges:start -->"), html.indexOf("<!-- badges:end -->"));
      const [plain, noscript] = block.split("<noscript>");
      expect(plain, route.path).not.toContain("<img"); // it would load for every visitor
      const links = [...new DOMParser().parseFromString(plain, "text/html").querySelectorAll("a")];
      expect(links.map((a) => [a.getAttribute("href"), a.getAttribute("rel"), a.getAttribute("tabindex")]), route.path)
        .toEqual(badgesFor(route.path).map((b) => [b.href, badgeRel(b), "-1"]));
      const doc = new DOMParser().parseFromString(noscript.replace("</noscript>", ""), "text/html");
      for (const b of badgesFor(route.path)) {
        const link = [...doc.querySelectorAll("a")].find((a) => a.getAttribute("href") === b.href);
        expect(link, `${route.path} ${b.name}`).toBeTruthy();
        expect(link!.querySelector("img")?.getAttribute("src")).toBe(b.dark);
        expect(link!.getAttribute("rel")).toBe(badgeRel(b));
      }
    }
  });

  it("a directory that needs a followed link gets no nofollow, the others do", () => {
    for (const b of DIRECTORY_BADGES) expect(badgeRel(b).includes("nofollow"), b.name).toBe(!b.follow);
  });

  it("the network's badges are on the home page only, in the raw HTML and in the footer", () => {
    expect(badgesFor("/")).toEqual([...DIRECTORY_BADGES, ...HOME_BADGES]);
    expect(badgesFor("/pricing")).toEqual(DIRECTORY_BADGES);
    const hrefs = (path: string) => {
      const { container, unmount } = render(<MemoryRouter initialEntries={[path]}><Footer /></MemoryRouter>);
      const all = new Set([...container.querySelectorAll("a")].map((a) => a.getAttribute("href")));
      unmount();
      return HOME_BADGES.filter((b) => all.has(b.href)).length;
    };
    expect(hrefs("/")).toBe(HOME_BADGES.length);
    expect(hrefs("/pricing")).toBe(0);
  });

  it("no badge is listed twice", () => {
    const hrefs = badgesFor("/").map((b) => b.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("uses Twelve Tools' neutral badge, not the ones that claim an award", () => {
    const urls = DIRECTORY_BADGES.flatMap((b) => [b.light, b.dark]).join(" ");
    expect(urls).not.toMatch(/twelve\.tools\/badge[123]-/);
  });

  it("shows every badge 36px high, whatever size the directory serves", () => {
    const { container } = render(<BadgeMarquee />);
    const images = [...container.querySelectorAll("img")];
    expect(images.length).toBeGreaterThanOrEqual(DIRECTORY_BADGES.length * 2);
    for (const img of images) expect(img.getAttribute("height")).toBe("36");
  });

  it("only one copy of each badge is a link for keyboards and screen readers", () => {
    render(<BadgeMarquee />);
    const row = screen.getByRole("region", { name: "Featured on" });
    const links = within(row).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(DIRECTORY_BADGES.map((b) => b.href));
    for (const l of links) expect(l).not.toHaveAttribute("tabindex", "-1");
  });

  it("requests no badge image until the footer is near the screen", () => {
    let fire: (e: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: typeof fire) { fire = cb; }
      observe() {}
      disconnect() {}
    });
    const { container } = render(<BadgeMarquee />);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    act(() => fire([{ isIntersecting: true }]));
    expect(container.querySelectorAll("img").length).toBeGreaterThan(0);
  });

  it("one lap is wider than the row, so the loop never shows a gap", () => {
    for (const list of [DIRECTORY_BADGES, DIRECTORY_BADGES.slice(0, 1)]) {
      const width = list.reduce((sum, b) => sum + badgeWidth(b) + BADGE_GAP, 0);
      expect(lapRepeats(list) * width).toBeGreaterThanOrEqual(1280);
    }
  });
});
