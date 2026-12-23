import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { earlyHeadline, isPremiumSuspectSld, PRICE_QUOTE_CHUNK, quoteChunks, sldOf } from "@/lib/searchLanes";

describe("searchLanes", () => {
  it("a label of 1–5 characters is a premium suspect (mirrors the pipeline)", () => {
    expect(isPremiumSuspectSld("acme")).toBe(true);
    expect(isPremiumSuspectSld("acmef")).toBe(true);
    expect(isPremiumSuspectSld("acmefo")).toBe(false);
    expect(sldOf("acmeforge.com")).toBe("acmeforge");
    expect(sldOf("acmeforge")).toBe("acmeforge");
  });

  it("the price follow-up asks only for waiting names, in on-screen order, 25 per request", () => {
    const onScreen = Array.from({ length: 60 }, (_, i) => `name${i}.store`);
    const waiting = new Set(onScreen.filter((_, i) => i % 2 === 0)); // 30 of them
    const chunks = quoteChunks(onScreen, waiting);
    expect(PRICE_QUOTE_CHUNK).toBe(25);
    expect(chunks.map((c) => c.length)).toEqual([25, 5]);
    expect(chunks.flat()).toEqual(onScreen.filter((d) => waiting.has(d)));
    expect(quoteChunks(onScreen, new Set())).toEqual([]);
    expect(quoteChunks(["a.store"], new Set(["b.store"]))).toEqual([]);
  });

  it("the headline goes early only when it cannot trigger the paid third signal", () => {
    expect(earlyHeadline(["acmeforge.com", "acmeforge.io"])).toBe("acmeforge.com");
    expect(earlyHeadline(["acme.com", "acme.io"])).toBeNull();
    expect(earlyHeadline([])).toBeNull();
  });
});

/**
 * The regression that mattered on prod: the stopwatch used to be React state
 * updated every animation frame, which re-rendered the 53-card list 60× a
 * second and pushed the fast lane from +80 ms to ~+970 ms. This drives the real
 * component with fake timers and asserts the lanes leave on schedule.
 */
const invoke = vi.fn(async (..._args: unknown[]) => ({ data: { results: [] }, error: null }));
vi.mock("@/lib/backend", () => ({
  invokeFunction: (...args: unknown[]) => invoke(...args),
  selectRows: async () => [],
}));

describe("DomainSearch lanes", () => {
  // Registry / DoH calls of the browser lane answer 500 (→ "unknown") unless a
  // test routes them, so the lane cannot decide anything by accident here.
  const isRegistry = (url: string) => /rdap\.|dns-query|dns\.google/.test(url);
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) =>
    isRegistry(String(input)) ? new Response("", { status: 500 }) : new Response(JSON.stringify({ results: [] }), { status: 200 }),
  );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
    invoke.mockClear();
    Object.defineProperty(window, "IntersectionObserver", { writable: true, value: class { observe() {} disconnect() {} } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("fires the DNS pre-check ~80 ms after the last keystroke and the headline .com check with it", async () => {
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    // React's onChange listens to the native input event via the value tracker.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acmeforge");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const fastCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes("/public-api/fast?")).length;
    const authCalls = () => invoke.mock.calls.filter((c) => c[0] === "check-domains").length;

    // Before the fast debounce: nothing on the wire.
    await act(async () => { vi.advanceTimersByTime(60); });
    expect(fastCalls()).toBe(0);
    expect(authCalls()).toBe(0);

    // At +80 ms: the DNS pre-check chunks AND the early .com authoritative check.
    await act(async () => { vi.advanceTimersByTime(40); });
    expect(fastCalls()).toBeGreaterThan(0);
    expect(authCalls()).toBe(1);
    expect((invoke.mock.calls[0] as unknown[])[1]).toMatchObject({ body: { domains: ["acmeforge.com"] } });

    // The rest of the authoritative wave waits for the 250 ms lane.
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(authCalls()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(authCalls()).toBeGreaterThan(1);
  });

  it("a late answer for the previous prefix never stops the new query's stopwatch", async () => {
    // Every authoritative call is held until released, so the test controls
    // which answer lands when. The first keystroke's headline answer arrives
    // only after the user has typed more; the new query's clock must keep running.
    type Resolver = (v: { data: { results: { domain: string; available: boolean }[] }; error: null }) => void;
    const pending: Resolver[] = [];
    invoke.mockImplementation(() => new Promise((resolve) => { pending.push(resolve as Resolver); }));
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = async (text: string) => {
      await act(async () => {
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type("acmeforge");
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(pending).toHaveLength(1); // headline acmeforge.com

    await type("acmeforgex");
    // Stale answer lands 20 ms after the new keystroke — inside the old 80 ms window.
    await act(async () => {
      vi.advanceTimersByTime(20);
      pending[0]({ data: { results: [{ domain: "acmeforge.com", available: true }] }, error: null });
      await Promise.resolve();
    });
    // The new run starts at +80 ms and issues its own headline check.
    await act(async () => { vi.advanceTimersByTime(80); });
    expect(pending.length).toBeGreaterThanOrEqual(2);
    const pill = () => container.querySelector('a[title^="How we measure"]');
    expect(pill()).not.toBeNull();
    expect(pill()!.getAttribute("aria-live")).toBe("off"); // still running: the stale answer was ignored

    // The new query's own headline answer stops it.
    await act(async () => {
      pending[1]({ data: { results: [{ domain: "acmeforgex.com", available: true }] }, error: null });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(pill()!.getAttribute("aria-live")).toBe("polite");
    invoke.mockImplementation(async (..._args: unknown[]) => ({ data: { results: [] }, error: null }));
  });

  it("a short (premium-suspect) label waits for the authoritative lane", async () => {
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acme");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { vi.advanceTimersByTime(120); });
    expect(invoke.mock.calls.filter((c) => c[0] === "check-domains")).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(invoke.mock.calls.filter((c) => c[0] === "check-domains").length).toBeGreaterThan(0);
  });

  it("the browser lane answers the headline card from the registry before the server does", async () => {
    // Server lane held forever; the registry (RDAP 404) and DoH (NXDOMAIN) answer at once.
    invoke.mockImplementation(() => new Promise(() => {}));
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("rdap.verisign.com/com/v1/domain/acmeforge.com")) return new Response("", { status: 404 });
      if (url.includes("dns-query") || url.includes("dns.google")) return new Response(JSON.stringify({ Status: 3, Answer: [] }), { status: 200 });
      if (isRegistry(url)) return new Response("", { status: 500 });
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acmeforge");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const pill = () => container.querySelector('a[title^="How we measure"]');
    const headlineCard = () => [...container.querySelectorAll("h3")].find((h) => h.textContent === "acmeforge.com")!.closest(".card-hover")!;

    // At +80 ms the registry query leaves with the fast lane.
    await act(async () => { vi.advanceTimersByTime(80); });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("rdap.verisign.com/com/v1/domain/acmeforge.com"))).toBe(true);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("dns-query?name=acmeforge.com"))).toBe(true);

    // Its answer lands: the card leaves Checking and the stopwatch stops — the server has not answered.
    await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
    expect(headlineCard().querySelector(".animate-spin")).toBeNull();
    expect(pill()!.getAttribute("aria-live")).toBe("polite");
    expect(invoke.mock.calls.length).toBeGreaterThan(0); // the server lane was still asked, as the authority
  });

  it("when the registry refuses the edge, the answer it gave the visitor stands; without one the card stays honest", async () => {
    invoke.mockImplementation(async (...args: unknown[]) => {
      const { domains } = (args[1] as { body: { domains: string[] } }).body;
      return { data: { results: domains.map((domain) => ({ domain, available: false, uncertain: true, uncertainReason: "registry_throttled" })) }, error: null };
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/domain/acmeforge.studio")) return new Response("", { status: 404 });
      if (url.includes("/domain/acmeforge.media")) return new Response("{}", { status: 200 });
      if (url.includes("dns-query") || url.includes("dns.google")) return new Response(JSON.stringify({ Status: 3, Answer: [] }), { status: 200 });
      if (isRegistry(url)) return new Response("", { status: 500 });
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acmeforge");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    const card = (name: string) => [...container.querySelectorAll("h3")].find((h) => h.textContent === name)?.closest(".card-hover");
    expect(card("acmeforge.studio")!.textContent).toContain("Check price");
    expect(card("acmeforge.studio")!.textContent).not.toContain("Couldn't verify");
    expect(card("acmeforge.com")!.textContent).toContain("this registry limits our checks");
    expect(card("acmeforge.media")?.textContent ?? "").not.toContain("Couldn't verify");
  });

  it("a registry answer the browser cannot trust leaves the card checking and the clock running", async () => {
    invoke.mockImplementation(() => new Promise(() => {}));
    // RDAP 404 for a premium-suspect label: the browser may not call it available.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("rdap.verisign.com")) return new Response("", { status: 404 });
      if (url.includes("dns-query") || url.includes("dns.google")) return new Response(JSON.stringify({ Status: 3, Answer: [] }), { status: 200 });
      if (isRegistry(url)) return new Response("", { status: 500 });
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acme");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { vi.advanceTimersByTime(80); for (let i = 0; i < 6; i++) await Promise.resolve(); });
    // The browser did ask (a "taken" would have been fine to show) …
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("rdap.verisign.com/com/v1/domain/acme.com"))).toBe(true);
    // … but an "available" for a premium suspect is not its call: still checking, clock still running.
    const card = [...container.querySelectorAll("h3")].find((h) => h.textContent === "acme.com")!.closest(".card-hover")!;
    expect(card.querySelector(".animate-spin")).not.toBeNull();
    expect(container.querySelector('a[title^="How we measure"]')!.getAttribute("aria-live")).toBe("off");
  });

  it("a typed TLD outside the top list is still the headline: server lane and browser lane both leave at +80 ms", async () => {
    invoke.mockImplementation(() => new Promise(() => {}));
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "acmeforge.tech");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { vi.advanceTimersByTime(80); });
    expect((invoke.mock.calls[0] as unknown[])[1]).toMatchObject({ body: { domains: ["acmeforge.tech"] } });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("rdap.radix.host/rdap/domain/acmeforge.tech"))).toBe(true);
  });

  it("after the wave settles, the typed card gets one premium-verify request; suspects and taken names don't", async () => {
    invoke.mockImplementation(async (_name: unknown, options: unknown) => {
      const body = (options as { body: { domains: string[]; verifyPremium?: boolean } }).body;
      // A batch that holds .co never answers: the verify must not wait for the whole wave.
      if (body.domains.some((d) => d.endsWith(".co"))) return new Promise(() => {});
      return { data: { results: body.domains.map((d) => ({ domain: d, available: !d.startsWith("takenname") })) }, error: null };
    });
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = async (text: string) => {
      await act(async () => {
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const verifyCalls = () => invoke.mock.calls.filter((c) => (c[1] as { body: { verifyPremium?: boolean } }).body.verifyPremium === true);
    const settle = async () => {
      // fast debounce, authoritative wave, then the verify delay — flushing promises between timer hops
      for (const step of [80, 170, 50, 800, 50]) await act(async () => { vi.advanceTimersByTime(step); for (let i = 0; i < 8; i++) await Promise.resolve(); });
    };

    await type("reputation");
    await settle();
    expect(verifyCalls()).toHaveLength(1);
    expect((verifyCalls()[0][1] as { body: unknown }).body).toEqual({ domains: ["reputation.com"], verifyPremium: true });

    invoke.mockClear();
    await type("acme"); // a premium suspect: the wave already escalated it, no second ask
    await settle();
    expect(verifyCalls()).toHaveLength(0);

    invoke.mockClear();
    await type("takenname"); // taken: nothing to price
    await settle();
    expect(verifyCalls()).toHaveLength(0);
  });

  // 2026-11-21: a registrar quote costs 0.5–1 s, so the wave answers without it
  // and the names that still need a price go out together afterwards.
  it("names answered without a price get one bulk follow-up per group of cards; a failed follow-up leaves the verdicts alone", async () => {
    const flat = (d: string) => /\.(com|net|org)$/.test(d);
    let failQuotes = false;
    invoke.mockImplementation(async (_name: unknown, options: unknown) => {
      const body = (options as { body: { domains: string[]; verifyPremium?: boolean; quotePrices?: boolean } }).body;
      if (body.quotePrices) {
        if (failQuotes) return { data: null, error: new Error("edge unavailable") };
        return { data: { results: body.domains.map((d) => ({ domain: d, available: true })) }, error: null };
      }
      // The wave: everything is available; outside .com/.net/.org no price is known yet.
      return { data: { results: body.domains.map((d) => ({ domain: d, available: true, priceUnverified: flat(d) ? undefined : true })) }, error: null };
    });
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = async (text: string) => {
      await act(async () => {
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const settle = async () => {
      for (const step of [80, 170, 50, 800, 50]) await act(async () => { vi.advanceTimersByTime(step); for (let i = 0; i < 40; i++) await Promise.resolve(); });
    };
    type Body = { domains: string[]; verifyPremium?: boolean; quotePrices?: boolean };
    const bodies = () => invoke.mock.calls.filter((c) => c[0] === "check-domains").map((c) => (c[1] as { body: Body }).body);

    // The typed name carries its own extension, so the headline is one of the waiting names.
    await type("reputation.store");
    await settle();
    const wave = bodies().filter((b) => !b.quotePrices && !b.verifyPremium);
    const quotes = bodies().filter((b) => b.quotePrices);
    const asked = wave.flatMap((b) => b.domains).filter((d) => !flat(d));

    // Every waiting name is quoted exactly once, 25 per request at most…
    expect(quotes.flatMap((b) => b.domains).sort()).toEqual([...asked].sort());
    expect(quotes.every((b) => b.domains.length <= PRICE_QUOTE_CHUNK)).toBe(true);
    // …in few requests: one for the top row, the rest of the grid in chunks — not one per card.
    expect(quotes.length).toBeLessThanOrEqual(1 + Math.ceil(asked.length / PRICE_QUOTE_CHUNK));
    expect(quotes.length).toBeLessThan(wave.length);
    // The headline is quoted first, and is not asked about a second time through the premium-verify request.
    expect(quotes[0].domains[0]).toBe("reputation.store");
    expect(bodies().filter((b) => b.verifyPremium)).toHaveLength(0);
    // Nothing is left saying "Checking price…".
    expect(container.textContent).not.toContain("Checking price…");

    // A follow-up that fails must not turn confirmed verdicts into "couldn't reach".
    failQuotes = true;
    invoke.mockClear();
    await type("reputations.store");
    await settle();
    expect(bodies().some((b) => b.quotePrices)).toBe(true);
    expect(container.textContent).not.toContain("Checking price…");
    expect(container.textContent).not.toContain("Couldn't reach our server");
    expect(container.textContent).not.toContain("No connection");
    expect(container.textContent).toContain("Check price");
  });

  // ---- 2026-12-23 -------------------------------------------------------

  const mount = async () => {
    const { default: DomainSearch } = await import("@/components/DomainSearch");
    const { DEFAULT_FILTERS } = await import("@/lib/resultFilters");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <DomainSearch selectedTlds={new Set()} filters={DEFAULT_FILTERS} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const input = container.querySelector('input[aria-label="Search domain name"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = (text: string) =>
      act(async () => {
        setter.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const settle = async () => {
      for (const step of [80, 170, 50, 800, 50]) await act(async () => { vi.advanceTimersByTime(step); for (let i = 0; i < 20; i++) await Promise.resolve(); });
    };
    const names = () => [...container.querySelectorAll("h3")].map((h) => h.textContent);
    return { container, type, settle, names };
  };
  /** Every name in one state, for every authoritative request. */
  const answerAll = (available: boolean) =>
    invoke.mockImplementation(async (name: unknown, options: unknown) => {
      if (name !== "check-domains") return { data: { results: [] }, error: null };
      const { domains } = (options as { body: { domains: string[] } }).body;
      return { data: { results: domains.map((domain) => ({ domain, available })) }, error: null } as never;
    });
  const askedNames = () => invoke.mock.calls.filter((c) => c[0] === "check-domains").flatMap((c) => (c[1] as { body: { domains: string[] } }).body.domains);

  it("coming back to a name answered minutes ago asks nothing again and leaves no clock running", async () => {
    answerAll(false);
    const { container, type, settle } = await mount();
    await type("acmeforge");
    await settle();
    expect(askedNames().length).toBeGreaterThan(40);
    await type("acmeforgex");
    await settle();

    invoke.mockClear();
    fetchMock.mockClear();
    await type("acmeforge");
    await settle();
    expect(askedNames()).toEqual([]);
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("/public-api/fast?"))).toHaveLength(0);
    expect(container.querySelector('a[title^="How we measure"]')).toBeNull();
  });

  it("the Taken list opens short, says how many rows it holds back, and shows them all", async () => {
    answerAll(false);
    const { container, type, settle, names } = await mount();
    await type("acmeforge");
    await settle();
    expect(names()).toHaveLength(10);
    const more = [...container.querySelectorAll("button")].find((b) => /^Show all \d+$/.test(b.textContent ?? ""))!;
    const total = Number(more.textContent!.replace(/\D/g, ""));
    await act(async () => { more.click(); });
    expect(names()).toHaveLength(total);
  });

  it("the next keystroke keeps the current cards on screen until the new ones exist", async () => {
    answerAll(true);
    const { container, type, settle, names } = await mount();
    await type("acmeforge");
    await settle();
    await type("acmeforges");
    expect(names()).toContain("acmeforge.com");
    expect(container.querySelector('[aria-busy="true"]')!.className).toContain("pointer-events-none");
    await act(async () => { vi.advanceTimersByTime(80); });
    expect(names()).toContain("acmeforges.com");
    expect(names()).not.toContain("acmeforge.com");
  });

  it("a name in another script says why nothing is searched", async () => {
    const { container, type, settle, names } = await mount();
    await type("пример");
    await settle();
    expect(names()).toEqual([]);
    expect(container.textContent).toContain("try the name in Latin letters");
  });
});
