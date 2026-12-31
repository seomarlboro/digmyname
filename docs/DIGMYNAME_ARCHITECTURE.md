# DigMyName — Architecture & State Protocol

> **This is the living source-of-truth for DigMyName.** It must be kept current: any architectural change, new decision, or shift in what we're building gets reflected here in the SAME commit. Read it in full at the start of any work session. It is written so a human OR an AI agent with zero prior knowledge can understand how the system works, why it's built this way, what's live, and where the weak spots are — enough that a fresh chat can run a full review from this document alone. Last verified: 2026-12-23.

## 1. What the product is

**DigMyName** (digmyname.com) is a domain-availability + registrar-pricing SaaS. It answers two questions for any domain name:

1. **Is it available?** — verified against two independent signals on every name plus a third where those two are not enough, with an honest *Unverified* state when they disagree instead of guessing.
2. **Where is it cheapest?** — price comparison across 6 registrars, exposing the renewal traps that cheap first-year promos hide.

It ships three surfaces: the **website**, a free **no-auth JSON API** (for scripts/agents), and an **MCP server** on npm (so any LLM — Claude, Cursor, Windsurf, Continue, Zed — can check domains directly).

**Owner:** Kir. Solo operator. Terse, technical. Prefers decisive action over clarifying questions.

## 2. The stack (physical layout)

| Layer | Tech | Where |
|---|---|---|
| Frontend | Vite + React + TypeScript + Tailwind + shadcn/ui | Lovable-managed (project in the owner's Lovable workspace) |
| Backend logic | Supabase Edge Functions (Deno) | the owner's Supabase project (via Lovable Cloud) |
| Database | Supabase Postgres + RLS | same project |
| Edge cache | Cloudflare Worker (60s TTL) | api.digmyname.com fronts the Supabase functions |
| MCP package | domain-check-skills-mcp (npm, stdio) | published from mcp/ subfolder |
| Hosted MCP server | Cloudflare Worker, Streamable HTTP (§16; built 2026-12-23, not deployed yet) | mcp/remote/, will answer at mcp.digmyname.com/mcp |

**Repos:** github.com/seomarlboro/digmyname — main, Lovable-managed. A direct git push lands code but deploys NOTHING: edge functions deploy only through a Lovable build (send a "redeploy only" message naming the function), the frontend through Lovable's deploy. Verified 2026-08-12 and again 2026-09-10. GitHub username is canonically lowercase `seomarlboro` — directory scanners 404 on the capitalized form.

**Critical Supabase gotcha:** the real DB is the project under the owner's org — NOT the empty decoy project literally named "DigMyName". Sanity check: `select count(*) from registrar_prices` ~= 200+.

## 3. How availability works (the core pipeline)

All availability/pricing logic lives in `supabase/functions/_shared/pipeline.ts`, called in-process by two thin HTTP wrappers so there's no edge->edge hop and they share warm caches:

- **check-domains** — the WEBSITE path (frontend calls supabase.functions.invoke('check-domains')).
- **public-api** — the API/MCP path (/check, /search, /registrars, /age, /fast, /openapi.json).

### The signals (two always, one free fallback, one metered on escalation)

1. **RDAP** (authoritative for registered yes/no, no pricing). Resolved via the IANA bootstrap file (data.iana.org/rdap/dns.json) -> official registry RDAP server per TLD. Top ~55 TLDs are hardcoded in FAST_RDAP to skip the bootstrap wait. Falls back to the public rdap.org aggregator for long-tail zones.
2. **DNS-over-HTTPS** (fast, no hangs). Cloudflare primary; Google + AdGuard fire as hedges 400ms later. First decisive answer wins. **Wildcard zones (2026-12-23):** `.ws`, `.ph`, `.vg` and a few others answer every query, registered or not, so there only the name's own NS record counts as DNS proof (`provesDelegation()` in `_shared/availability-rules.ts`).
3. **WHOIS on TCP 43** (registry-authoritative, free) for the zones RDAP cannot serve us — `.co`, `.me`, `.io` (`_shared/whois.ts`). Shipped 2026-09-16: one plain port-43 query to the registry, 250-470 ms measured, replacing what used to be the paid call on those zones (they were 65 % of every paid call). Same evidence bar as RDAP: "no registration" is believed only alongside DNS NXDOMAIN; a record alone is enough for TAKEN. A blocked port, a rate limit, a retired service or an unparsable answer all read as `unknown` and fall through to the honest uncertain, so the block is a no-op wherever it cannot work.
4. **Fastly Domain Research API** (third registerability signal, ESCALATION ONLY — see `willEscalateToThirdSignal`: uncertain, available premium suspect, available brand-blocked SLD, or the forced/typed name; .co and .me reach it via `uncertain` because they have no registry RDAP). HISTORICAL: this was "Domainr", which Fastly acquired (2026-08); its old RapidAPI endpoint is dead. Code still uses legacy names (checkDomainrBatch, interpretDomainr, checkedVia:"domainr") but the TRANSPORT is Fastly (api.fastly.com/domain-management/v1/tools/status, header Fastly-Key). Statuses: inactive(=available) / dpml / reserved / claimed(=blocked brand) / premium / active.

**Porkbun** is PRICING only — may tighten availability (mark taken), never loosen it. Its budget was re-read from the live OpenAPI spec on 2026-09-16 and is far larger than the code assumed: **10 single checks / 10 s** (the code held a decade-old 1-per-10-s default) and a **bulk endpoint, 25 domains per call against 200 domains / 60 s**. That is what lets it — not the metered third signal — answer "is this name registry-premium, and what does it really cost" for the name the visitor typed and for every premium suspect on screen.

**What counts as a name (2026-12-23).** `_shared/domain-name.ts` is the one validator for every function: a registrable name only — never a subdomain, never an `ab--cd` label that is not IDN. On the site `parseQuery()` turns a pasted address into such a name and says so when it cannot.

### Trust hierarchy (the honesty core)

- AVAILABLE only when >=1 authoritative "yes": RDAP 404 AND DNS NXDOMAIN agree, OR Fastly says inactive/unregistered.
- TAKEN when RDAP returns a registration, OR DNS has A/NS/MX records, OR Fastly says active/parked, OR the registry's RDAP 404 says in its body that the name is reserved.
- **A 404 is read, not just counted (2026-11-21, `interpretRdap404` in `_shared/availability-rules.ts`).** Some registries answer 404 for a name they will never hand out and say so in the error's `description`: `garden.tech` returned "This name is not available for registration: Domain name is registry reserved" while the pipeline, which discarded the body, reported it available at the extension's standard price. Now: "reserved" → taken; "not available / cannot be registered" for any other stated reason → uncertain; anything else → the ordinary "not registered". Only the error's own top-level `description` is read — the `notices` beside it are terms-of-service prose. The browser lane applies the same reading but never calls such a name taken: it stays unknown and the edge verdict fills the card. Seen on the Radix registry (.tech, .store, .site, .online, .space and six more); Google Registry gives no such marker (`test.dev` and a random name answer alike), so this does not cover reserved names there. It also does not touch premium pricing: a registry-premium name still answers a plain 404.
- UNCERTAIN otherwise (API failure, non-definitive answer, or signals conflict) -> returns available:false + uncertain:true. NEVER falsely "available".

This is the single most important invariant. An uncertain result is NEVER cached and NEVER shown as available.

### Pass structure inside checkDomains()

1. L1 hot cache (per-isolate, in-memory, 10 min). **Measured dead** (2026-08-12, three ways: 0–6 % of requests reach a warm isolate), so in practice it never fires; same for the in-isolate response cache in public-api.
2. L2 DB cache (domain_cache table, tiered TTL) — skips network probes. Readers only use rows with `expires_at > now()`; since 2026-09-15 the pg_cron job `domain-cache-purge-expired` (daily 03:17 UTC) deletes expired rows, so a checked name is kept at most ~48 h (max TTL 24 h + up to a day until the job). TTLs unchanged. Awaited BEFORE the probes start (100–115 ms from another region, ~10–30 in-region); running it in parallel with the probes is a known free win, not yet applied (owner go pending).
3. Pass 1 — free authoritative sources (RDAP + DNS) run in parallel per domain; each publishes its verdict into partialSink the moment it lands.
4. Pass 2 — the third signal (Fastly) fires ONLY where it adds value (premium suspects, brand-blocked names, .co/.me) — plus, since 2026-09-12, the ONE name the visitor typed: the site sends a `verifyPremium` request for the headline card after the wave settles (800 ms), which bypasses the cache for that name and forces pass 2 whenever pass 1 says available. Registry-premium names outside the suspect heuristics (`reputation.dev`, $174 at Porkbun) used to ship with the standard TLD price. Porkbun's checkDomain prefers that name for the confirmed price. One paid call per settled search (the verify bypasses BOTH cache layers, so it does not amortise across visitors the way everything else does); kill switch `HEADLINE_PREMIUM_CHECK=off`; API/MCP unchanged. Since 2026-09-16 every paid call — this one included — is counted and bounded by a daily cap: **§14**.
5. Aftermarket NS detection — registered names on Sedo/Dan/Afternic/etc. get a resale listing link.
6. Price enrichment — Porkbun public catalog + registrar_prices DB rows.
7. Cache write — only trustworthy verdicts, background via EdgeRuntime.waitUntil.

### Wall-clock budget + partial results (both paths)

Each wrapper races the pipeline against a hard budget. On timeout it serves whatever resolved (from partialSink) and stamps only the still-unresolved domains with an honest budget_timeout (uncertain — OUR budget expired, NOT a registry failure; never shown available, never cached).

- public-api: hardBudgetMs 900ms (core) / 1000ms (.co/.me); Fastly deadline 650/780ms.
- check-domains: HARD_BUDGET_MS 8000ms; Fastly window 6000ms.

### Website fetch lanes (DomainSearch.tsx) and their one invariant

The site fires three lanes per search (the browser lane is described right after this paragraph): a DNS-only pre-check (`/public-api/fast`, chunks of 10, 80 ms after the last keystroke) so cards can flip early, and the authoritative `check-domains` lane (one request per top TLD, batches of 8 for the rest, 250 ms after the last keystroke — human typing is ~150-300 ms between keys, and at 80 ms every keystroke fired a full 53-TLD wave with paid Fastly calls for .co/.me and for every short prefix). When the query moves on, the superseded search's in-flight requests are aborted. The lanes race, and on a cold isolate a fast chunk can land AFTER the authoritative batch for the same names (measured live 2026-09-08: authoritative 0.9–1.9 s, slowest fast chunk 2.3 s). Invariant, enforced by `applyFastVerdict()` in `domainData.ts` and guarded by `fast-verdict.test.ts`: **the fast lane may only fill in a row that is still Checking, and an uncertain DNS answer never leaves Checking.** Before this rule the late chunk wrote `uncertain:true` over ten confirmed available:true cards ("Couldn't verify — sources disagreed"), with nothing left in flight to correct them. Rows hydrated from the session cache are not sent to the fast lane at all.

### Price lane — prices arrive after the verdicts (2026-11-21)

A fourth lane, in `DomainSearch.tsx`. The authoritative wave returns available names on premium-tier extensions without a price (`priceUnverified`, §5). Once a group of cards has its verdicts, the names still waiting go out together: one `check-domains` request with `quotePrices: true` for the top row as soon as its solo requests have landed, then the rest of the grid in chunks of 25 (`quoteChunks()` in `searchLanes.ts`; one chunk = one bulk call to the registrar). While a quote is on its way the card says "Checking price…"; when none comes it says "Check price" and links to a registrar search. A failed follow-up only ends the wait — it never turns a confirmed verdict into "couldn't reach". The headline card is quoted by this lane too, so the separate premium-verify request is skipped for it. A row only the browser or DNS lane has answered (provisional) shows no price on these extensions either: the edge has not spoken. Rows still waiting for a price are kept out of the session cache.

**Reserved names.** A name the registry holds back (`reserved`, set from the RDAP 404 body, §3) is listed under Taken with "Reserved by the registry" instead of "Registered", and without the Whois and open-site actions: there is no registration to look up and no site. The API carries it as `registry_reserved: true`.

### Browser lane — the registry answers the visitor directly (shipped 2026-09-10, `src/lib/browserLane.ts`)

Every registry behind the popular TLDs serves RDAP with `Access-Control-Allow-Origin: *` (RFC 7480), as do Cloudflare/Google DoH. So the browser runs the same two base signals the edge runs first (registry RDAP + DoH) over its OWN connection, pre-opened by `<link rel="preconnect">` on landing and re-opened on focus/first keystroke (`warmRegistries()`, browsers drop unused sockets after ~10 s). Rules mirror `resolveDomain`'s base pass: taken on RDAP 200 or DNS records; available only on RDAP 404 + NXDOMAIN, and never for a premium-suspect (1–5 char) or brand-blocked label (those stay with the edge and its paid third signal); anything else is `unknown` and changes nothing. `applyBrowserVerdict()` follows the fast-lane contract: only a row still Checking changes, the row stays `provisional` (never cached), and the authoritative edge answer overwrites it. Coverage table `BROWSER_RDAP` = Verisign (com, net), PIR (org), Identity Digital (io, ai, studio, info, …), Google Registry (app, dev, page, new), CentralNic (xyz, art, lol, icu, inc), Radix (tech, store, site, online, space); `.co`/`.me` have no public RDAP and stay edge-only. A test pins every entry to the edge's `FAST_RDAP`. Timing: the headline card (the first generated domain — the typed TLD when one was typed, else .com — ALWAYS goes solo, even outside TOP_TLDS, fixed 2026-09-10 after the benchmark caught .tech waiting in a batch) is asked at +80 ms with the fast lane; the other popular TLDs with the 250 ms wave, one registry query each. Privacy: the registry and the DoH resolvers see the visitor's IP with the name; /privacy says so.

Stopwatch rule (fixed 2026-09-10): whether a lane actually flipped a card is only known inside React's state updater, and React runs updaters eagerly only when nothing else is pending — so both the fast lane and the browser lane stop the clock from inside the updater via `queueMicrotask(markFirstAnswer)`; `markFirstAnswer` is idempotent. Before the fix the clock could run past the first visible answer and report a later, worse time.

**Cold-visitor benchmark (2026-09-10, `scripts/bench/first-answer.mjs`, workflow `bench-first-answer` = US runner):** 150 fresh browser contexts per location, half typing a bare word, half a name with a TLD incl. .co/.me. US (Dallas): p50 227, p90 361, **p95 386**, max 423 ms; EU (Vienna): p50 307, p90 443, **p95 485**, max 765 ms; 300/300 under one second; 136/131 first verdicts came from the browser lane. Edge alone (public API /check, fresh .com): US p50 536 / p95 868, EU p50 382 / p95 515. The public copy ("First answer under 0.5 s · p95", owner's decision 2026-09-11) quotes exactly this.

**Exception: the registry refuses the edge (2026-12-23).** Identity Digital, the registry behind about half of our extensions, answers our server with 429, and those rows used to end "Couldn't verify" although the visitor's browser had the answer. When the edge's only reason is `registry_throttled` (`registryRefusedEdge()`), the browser asks the registry and its verdict stands (`applyDirectVerdict()`). The evidence bar is the browser lane's own: available only on RDAP 404 + NXDOMAIN, never for a premium suspect or a brand-blocked label. Such a row is never cached, and shows no price where the registry keeps a premium list. WHOIS is no way out (port 43 there says "TLD is not supported").

### What the first screen loads (2026-12-23)

~117 kB gzip of JavaScript (was 192). `src/lib/backend.ts` reads tables and calls functions with plain `fetch`; the auth client is imported only for a visitor who has a session or opens the sign-in dialog (`useAuth.tsx`), and the dialog, mobile menu, filter bar and toasts are separate chunks. Do not import the auth client statically from anything the home page reaches: `first-load.test.ts` fails.

### Visual effects (2026-12-23)

**The home page keeps its look (owner's decision).** Effects belong to the other pages: `PageMain` sets `.page-surface`, and the rules in `src/index.css` hang on it, plus `lib/pointerGlow.ts` (one listener for the page) and `lib/themeReveal.ts`. Rules: animate transform and opacity only, nothing under `prefers-reduced-motion`, text fully readable from the first frame. The hero shell in `index.html` must keep React's classes (`visual-effects.test.ts`).

`lib/verdict.ts` holds the base rule that `VerdictLab` on `/how-it-works` demonstrates; if `resolveDomain` changes its rule, change it there too. A failed page chunk (a tab older than the last deploy) reloads once (`lib/staleChunk.ts`), then `PageBoundary` shows a message.

## 4. The .co / .me problem (solved 2026-09-16 — read this before "fixing" it again)

.co and .me have NO working public RDAP: not in the IANA bootstrap; rdap.nic.co is dead; rdap.org actively LIES (returns 404 even for registered .co names — verified live). So AGGREGATOR_UNRELIABLE_TLDS = {co, me}: a 404 from the aggregator on these zones is downgraded to unknown, never read as available.

Consequence, until 2026-09-16: .co/.me ALWAYS escalated to Fastly, so they "flapped" (available <-> Check price) purely on whether Fastly beat the deadline on a cold isolate — and they were 65 % of the paid calls on the August invoice.

**What changed:** Fastly was never the only authority, only the only one we asked over HTTPS. Both registries still answer plain **WHOIS on TCP 43** — `whois.registry.co` and `whois.nic.me` — in 250-470 ms, free, from the registry itself. `_shared/whois.ts` asks them before the escalation is even considered, under the same evidence bar as RDAP (see §3). If port 43 is ever closed to the edge, every path there returns `unknown` and the behaviour falls back to exactly what is described below.

The rest of this section still holds for anything WHOIS cannot answer. Solved at the UX layer: a 5-minute frontend session cache (DomainSearch.tsx, resultCacheRef) that caches only trustworthy verdicts so returning to a just-checked name shows the confirmed verdict instantly instead of re-flapping. The authoritative check still fires; the cache is for instant display, not for skipping verification.

.fm/.ly/.sh have the same problem (ccTLD, no RDAP) -> deliberately NOT added. .co stays (too valuable; flap killed by the cache).

.gg and .so were REMOVED from the defaults on 2026-08-15 for the same reason (no RDAP at all): confirming them needs the paid third signal, and the traffic does not justify it. An explicit `?tlds=gg` still works and still escalates.

## 4a. .io is deliberately outside the speed target (decided 2026-08-15)

.io has a working registry RDAP but is NOT in the IANA bootstrap, so the public aggregator answers 404 for EVERY .io name — including registered ones (verified live: github.io, vercel.io). Reading that 404 as "free" is what sold registered names, so `trustsAggregator404()` now refuses it and the verdict waits for the real registry at rdap.identitydigital.services.

That registry costs 0.83–1.11s cold, of which ~580ms is TCP + TLS handshake and only ~210–425ms is the registry itself. With isolates cold ~95% of the time there is no connection to reuse. Measured on the live API after the fix: 8 fresh .io names, 1 uncertain, and **0 of 8 under 1000ms** (1.11–1.50s wall).

Decision: **accept it.** .io answers correctly and slowly; it is excluded from the 99% <1000ms target rather than being made fast by trusting a source that lies. Do NOT "optimise" this by re-trusting the aggregator's 404 or by dropping the registry probe — that is the exact regression, and `pipeline_test.ts` guards it.

Update 2026-09-10: on the SITE path the browser lane asks rdap.identitydigital.services directly (CORS), so .io now paints in ~0.3 s (benchmark p95 275 ms US / 479 ms EU). The constraint above still holds for the API/MCP path, which has no browser.

## 5. Pricing subsystem

- 6 registrars: Namecheap, Cloudflare, Porkbun, GoDaddy, Spaceship, OVHcloud.
- registrar_prices table (~165 rows, 50 TLDs). Columns: reg_price / renew_price / transfer_price, supported (bool), updated_at, verified_at.
- Refresh (fetch-registrar-prices, weekly cron Sun 04:00 UTC, 150 s timeout; admin-only via service role or `x-cron-secret`). Primary source since 2026-09-10: **tld-list.com's API** (`extension/get`, all six registrars × all tracked TLDs in one call with promos, terms and ICANN fees) — needs `TLDLIST_API_PUBLIC` / `TLDLIST_API_PRIVATE`. **tld-list replied on 2026-09-11 that API access is paused while they redesign it — no keys, no subscriptions, no ETA.** The source stays dormant (it reports "not configured") and the scrapers below are the production path until they reopen. Until then the scrapers run: Porkbun public catalog (every TLD), OVHcloud's public order catalog, with its per-TLD pages as a backup (plain fetch), Cloudflare from `cfdomainpricing.com/prices.json` (rebuilt daily; an entry older than 14 days is ignored), GoDaddy per-TLD pages via Firecrawl (long tail rotated over 4 weekly runs), tldspy per-registrar pages via Firecrawl (~17 core TLDs each), Namecheap's full list as its fallback. Firecrawl is called at **v2** (v1 answers 410 since December 2026, which silently froze four registrars). All Firecrawl calls go through one pacer (sequential, ≥ 6.5 s apart, 16 pages/run — the plan allows ~10 req/min and 2 browsers). Parsers are pure (`parsers.ts`, fixtures from the real pages, Deno tests). `{dryRun, tlds, sources}` in the request body reports what each source would write. tld-list's pages are never scraped (bot wall + ToS).
- **Parser rules (2026-12-23):** an extension is matched exactly (`.co.uk` is not `.co`); money goes through `_shared/money.ts` (thousands separators); a price a source does not state stays empty and is never derived from another one; an extension with a minimum term (`_shared/min-term.ts`, `.ai` = 2 years) is stored per year and the card names the term.
- Freshness: prices older than STALE_PRICE_MAX_DAYS = 60 fall through to an honest "Check price" instead of a stale number. Enforced on /check, /search (via cheapestForTlds()) AND /registrars. A separate 30-day auto-quarantine (was 21; must exceed the slowest scraper rotation) flips supported=false on rows not re-verified. The refresh also writes `promo_code` and `whois_privacy` when the source publishes them.
- Premium renewal (2026-09-16): a confirmed premium name's renewal is the registrar's own quote — `premiumRenewPrice` from Porkbun `checkDomain` (`additional.renewal`), set only together with `premium` + `price` (`confirmedPremiumRenewal`, cached as `rdap_data.premium_renew_price`). Premium renewals vary by registry (same as year one, higher, or lower — checked on porkbun.com), so the standard catalog renewal is never shown for a premium name; no quote → no renewal line. Additive field: availability verdicts are untouched and CACHE_VERSION was not bumped.
- **A standard price needs a registrar's word (2026-11-21).** `registrar_prices` holds the *extension's* price. On .com/.net/.org that is every free name's price; everywhere else the registry may keep a premium list, and it is not a list of short names — `online.store` (6 letters, plain RDAP 404, NXDOMAIN) was $6,823.39 for the first year at a registrar while we printed the extension's $0.98, and a sample of common words on new gTLDs came back premium 13 times out of 15 (`docs/perf-cache-audit-2026-11.md` §8). No free signal tells a premium name from an ordinary one, so `hasRegistryPremiumTier()` (`_shared/availability-rules.ts`, shared with the cards) draws the line: on those extensions an available name is `priceUnverified` — available, **no price** — until Porkbun has quoted that very name. The quote then yields one of three things: the standard price (flag lifted, verdict, source and cache lifetime untouched), a premium price (`premium`, the registrar's figure, as before), or a refusal.
- **The registrar prices names; it never decides availability.** When Porkbun says "not available" for a name the registry lists as free, two sources disagree: the result is uncertain with `uncertainReason: "not_sold_at_registrar"` — never available, never priced, and never *taken* (until 2026-11-21 it read as taken and the card said "Registered"). This holds for premium suspects and the typed name too. The card says "Couldn't verify — the registry lists no owner, but a registrar won't sell it. It may be reserved." and offers no Retry: the same two answers would come back. An extension Porkbun does not sell at all (absent from its loaded catalog) is not sent to it: the name stays available and its price stays unknown ("Check price"). **The refusal is cached as a registrar fact, not as a verdict (owner's decision, 2026-11-21).** The row keeps what the registry said (`available: true`) plus `rdap_data.registrar_refused: true`, for 24 h like a premium quote, and every read derives the uncertain verdict from it (`registrarRefusal()`), so the first answer for such a name — search wave and API alike — already says uncertain instead of "available" until the next quote. This is the one exception to "an uncertain result is never cached", and it is narrow on purpose: what is stored is a fact with a stable cause, not the outcome of a failed or conflicting probe.
- **The quote is never part of the verdict.** Measured 2026-11-21: one `checkDomain` call adds 0.5–0.95 s to a 0.3 s answer. So `checkDomains` takes `quotePrices`: unset = flag and ask nobody (the site's search wave); `"await"` = this request is the price follow-up, quote the flagged names — cached ones included — in one bulk call and wait (`check-domains` with `quotePrices: true`); `"background"` = answer at once, quote after the response and store the result, so the next call finds it (`public-api`). A flagged row is cached for 10 minutes at most. Premium suspects (1–5 character labels) and the typed name keep their own inline check.
- **What counts as premium, and what the catalog is for.** Premium is the registrar's own `premium` field. A price can add to it only against a standard price that is *known* — more than twice the registrar's standard first-year price for the extension, read from its loaded catalog, else from its row in `registrar_prices` (which the same request already reads; the site's extensions are all there). With no known standard price the price proves nothing. This replaced "unknown standard and $50 or more = premium": the catalog is ~260 KB, takes 9–14 s to load per isolate, per function, per region, and is never awaited by a request — so for the first seconds of every isolate it is empty, and in production that had flagged 9 of 16 standard `.ai` names ($82.70) and 19 of 38 `.fm` names ($87.85) premium, cached for a day. The catalog also says whether the registrar sells an extension at all: a refusal is remembered as a fact only when the catalog is loaded and lists the extension; otherwise it is answered uncertain and not stored. Every load attempt has the same 20 s budget (the old 4 s cap on the first attempt dated from when the load could sit on a request path, and always timed out).
- **Who gets the allowance (`_shared/registrar-budget.ts`).** The site's requests may use a whole window. The API, which quotes after it has answered and keeps nobody waiting, may use 30 % of a window at most and never what the site has already taken — at least 70 % is the site's. When the registrar answers 429 the API stops asking for as long as `Retry-After` says (60 s by default). Every 429, whoever tripped it, is logged as one error line — `{"src":"porkbun","status":429,"retryAfter":<seconds or null>}` — so the account's real limit is visible in the edge logs. The ledger lives in one isolate and `check-domains` and `public-api` run in separate ones, so across them this means each API isolate caps itself; the registrar's own 429 is the shared limit.
- **What it costs.** Porkbun's bulk allowance is 200 domains per 60 s per account. A full search of a fresh name is about 45 quoted names, so roughly four full searches a minute fit; past that the registrar answers 429, the names stay `priceUnverified`, and the cards say "Check price" — never a guessed number. Quoted results are shared through `domain_cache` (6 h for a standard quote, 24 h for a premium one) and the session cache. If this binds at launch, the lever is a higher per-key allowance from Porkbun, not showing unquoted prices.
- Pricing model on the site is cheapest-by-action: 4 independent columns (Cheapest register / renew / transfer / Best 3-year value), each showing its own cheapest registrar — no cross-registrar splicing. /pricing is the summary only; each extension row links to its own page.

### Per-extension price pages — `/tld` and `/tld/<tld>` (shipped 2026-09-15)

- **Data:** `scripts/generate-tld-prices.ts` runs first in `predev`/`prebuild`. It reads `registrar_prices` through the public REST endpoint (RLS allows anonymous reads, key from `.env`), takes each TLD's registry RDAP host from the pipeline's `FAST_RDAP` source text and bootstrap membership from `https://data.iana.org/rdap/dns.json`, and writes `src/generated/tld-prices.json` (no timestamp: unchanged prices → identical file) plus `src/generated/tld-links.ts` (footer list, kept apart so the main bundle never imports the snapshot). A failed fetch keeps the committed snapshot and exits 0, so the build never breaks on the network.
- **Model:** `src/lib/tldPages.ts` (pure). `src/seo/tldRoutes.ts` turns it into route meta + crawler HTML; the prerender plugin and the sitemap consume `buildTldRoutes()` next to the static `ROUTES`. Pages: `src/pages/TldPrices.tsx`, `src/pages/TldHub.tsx` (lazy chunks). JSON-LD: `BreadcrumbList` only — no Product/Offer (nothing is sold), no FAQPage.
- **Honesty rules (tested in `src/test/tld-pages.test.tsx`):** one registrar → "domain price at <registrar>", never "comparison", `noindex` and not in the sitemap (automatic: a page becomes indexable when a second registrar appears); no "cheapest"/"best" — "lowest of the N registrars we track"; every price carries its verification date, > 14 days = stale; a quarantined row or a row older than 60 days names the registrar and last verification date, never the number; renewal trap = renew > 1.8 × registration (same ratio as the site).
- **Titles and descriptions:** `.io domain price: register $28.12, renew $50 · 6 registrars`; single registrar: `.build domain price: $26.26/yr at Porkbun`. No brand tail. Title ≤ 60 characters, description ≤ 155 and always carries the verification date; when the full form is too long the next shorter candidate is used — first the registrar count goes (`.com domain price: register $5.19, renew $10.18`; the description still names the count), then "domain" (`.x price: …`), then `.x: …`. Numbers come from the snapshot; the limits are tested.
- **Links in:** footer (extensions tracked at the most registrars + "All extensions" → `/tld`), /pricing rows and a link under its table, "All .<tld> prices" in the available result card, the home crawler block, llms.txt / llms-full.txt. Old `/pricing#tld-<tld>` anchors redirect client-side to `/tld/<tld>`.
- **Freshness — read this before quoting a price from the HTML:** prices refresh weekly (cron Sun 04:00 UTC), but the prerendered HTML, `<title>`, description and sitemap `lastmod` change only when the site is rebuilt and deployed. A visitor with JS sees live prices (the page refetches `registrar_prices` on load); a crawler without JS sees the snapshot of the last deploy, with each price's own verification date. The head intentionally keeps the snapshot numbers so it matches the prerendered file. See §8 for keeping the two in step.

Known constraint: Claude's cloud container is geo/Cloudflare-blocked from Porkbun/Namecheap/Spaceship/TLDSpy. Edge functions reach them fine. Verify pricing via prod /check or query_database, NOT local curl.

## 6. Honesty rules (owner-mandated, non-negotiable)

These are product identity, not preferences. Breaking any is a defect:

- Never unhedged "fastest" — always pair with a dispute mechanism / live timer.
- Cold vs cached latency kept distinct — never present a cache figure as the typical first answer. Latency claims come only from a benchmark run, quoted with date, location, n and percentile.
- Browser-lane rules (see §3): available only on RDAP 404 + NXDOMAIN, never for premium-suspect or brand-blocked labels; browser verdicts are provisional and never cached.
- Uncertain availability: never cached, never shown as available.
- Never show a price without a fresh, trusted DB row (supported=true, within 60 days).
- Brand-protected / sldBlocked names -> uncertain:true, uncertainReason:"brand_protected" on all paths; never fall through to available.
- Never log search queries or domain names in analytics (§12). /privacy lists every stored thing and must match the code.
- **Directory badges** (`src/lib/directoryBadges.ts`) are two lists, `DIRECTORY_BADGES` for every page and `HOME_BADGES` (the SubmitSaaS network) for the home page only, with three readers: the "Featured on" and "Listed on" rows in the footer (`BadgeMarquee.tsx`), the static copy `renderBadgesHtml(badgesFor(path))` writes between the `badges` markers of every built page, and the names on /privacy. `follow: true` only where the directory requires a followed link. Directories re-check the page, so removing a badge can remove the listing. `directory-badges.test.tsx` pins this.
- No commission / affiliate claims while buy links carry no affiliate tag (`registrarColors.ts` builds plain registrar URLs; `registrar_prices.affiliate_url` is empty). Adding affiliate links means updating Terms, Privacy, HowItWorks, the footer, `routes.ts`, llms.txt, llms-full.txt and ai-plugin.json first; `public-claims.test.ts` fails on "commission" until then.

## 7. Cross-surface consistency rule (owner-mandated)

Any number / count / claim (registrar count, TLD count, latency, signal names) changed in one place MUST be updated identically across ALL surfaces:

- Website: Index / Api / Mcp / HowItWorks / Speed / Pricing + components
- Repo: README.md, public/llms.txt, index.html static crawler block
- npm: mcp/README.md, mcp/package.json desc, mcp/server.json (x2 version + desc), mcp/llms-install.md, mcp/CHANGELOG.md

After any such change -> grep all surfaces, confirm zero mismatches. The npm package is installed by devs + shown in registries, so false claims there spread wider than the site.

Canon (verified 2026-09-11): 6 registrars, 3 signals, 53 tracked TLDs ("50+"), 60 s API edge cache, first answer under 0.5 s at p95 (cold visitor, US+EU benchmark), API first-time check about half a second / p95 under 0.9 s, cache hit ~0.1 s, npm domain-check-skills-mcp v1.3.1 (2026-12-23).

## 8. Deploy & verification workflow

- Code lands on GitHub main either through the Lovable agent or a direct push. **Nothing deploys on push:** edge functions deploy only through a Lovable build (a "redeploy only" message naming the function, ~0.5 credit), the frontend through Lovable's deploy_project. Lovable's `send_message` may time out while the build still completes — check `list_messages`.
- npm publish is manual, from a maintainer's machine: `cd mcp` (package.json name domain-check-skills-mcp, NOT the root vite_react_shadcn_ts); sync the version in package.json, server.json (two places), the `VERSION` constant in src/server.ts and CHANGELOG.md; `npm run build`; `npm login --auth-type=web` (browser login, no password in the terminal); `npm publish --provenance=false` under a real terminal — npm 11 then prints a `npmjs.com/auth/cli/…` link for the 2FA confirmation in the browser (no authenticator code needed). The tag-triggered CI workflow has never run (no NPM_TOKEN). The site reads the published version from the npm registry at build time.
- **Prerendered price pages go stale between deploys** (§5, `/tld`). Lovable documents no deploy hook, publish API or publish-on-push (checked 2026-09-15: publishing is the Publish button or asking the Lovable agent, i.e. `deploy_project`). So a fully automatic "prices refreshed → site rebuilt" loop is not possible on the current host. Options, none implemented:
  1. **Now, no host change (recommended):** after the Sunday price run, a maintainer (or an agent session) runs `npx tsx scripts/generate-tld-prices.ts`; if `src/generated/tld-prices.json` changed, commit + push and publish via `deploy_project`. A scheduled GitHub Action could do the regenerate-and-commit half (Monday 05:00 UTC, commit only on diff) — publishing stays a manual click.
  2. **Automatic, needs a host change:** move the static frontend to a host with deploy hooks (Cloudflare Pages or Vercel), and have `fetch-registrar-prices` POST the hook URL (stored as an edge secret) at the end of a run that changed rows. This conflicts with the current DNS-only-to-Lovable setup (CLAUDE.md guardrail), so it is the owner's decision.
- Verify a frontend deploy by bundle-hash change: curl -s https://digmyname.com/?cb=$RANDOM | grep -oE '/assets/index-[^"]*\.js'. Route components are code-split into lazy chunks not in raw HTML — only the main bundle hash is curl-verifiable.
- Verify a commit independently with get_diff on the SHA (more reliable than the agent's self-report).
- Concurrency guard: check list_messages before driving the agent — never run two agent sessions at once.
- Credit economy: each send_message = one paid Build. Batch all edits for a feature into ONE message; iterate flag values locally via read_file + bunx tsgo before dispatching; prefer read_file/query_database over builds; don't build for trivial changes.

## 9. MCP distribution status

- **npm serves 1.3.1 since 2026-12-23 (one more attempt after a timeout).** The edge rule in front of `api.digmyname.com` refuses the 11th request in 10 seconds (429, `Retry-After: 10`), so the client starts at most 8 per 10 seconds and waits out a refusal once (`mcp/src/client.ts`).
- The Claude Skill (`skill/`) and the Custom GPT files (`gpt/`) live in this repository since 2026-12-23. The older copies in the `domain-check-skills` repository call routes that no longer exist. `agent-files.test.ts` ties both to the API's routes and fields.
- The hosted server for claude.ai and ChatGPT is built and tested, not deployed (2026-12-23, §16).

- Official MCP Registry: live.
- Glama: approved — Tool Definition Quality A, Server Coherence A (the two weighted score components). Profile completion 83% (structural ceiling: "No recent usage" needs real traffic through Glama infra, can't be hand-fixed).
- mcpservers.org / PulseMCP: live.
- punkpeye/awesome-mcp-servers: awaiting maintainer merge.
- Cline / public-apis: submitted / review. cursor.directory: needs resubmit.

Glama scoring model: overall = Tool Definition Quality (70%) + Server Coherence (30%). TDQS per tool scored 1-5 on 6 axes (Purpose Clarity 25 / Usage Guidelines 20 / Behavioral Transparency 20 / Parameter Semantics 15 / Conciseness 10 / Contextual Completeness 10). Server score = 60% mean + 40% MIN TDQS — the single weakest tool caps it. Tiers: A >=3.5, B >=3.0. Requires a Glama Release (Docker build test) to enable scoring.

## 10. Current state & open items (as of 2026-08-08)

Functional backlog: essentially drained. Recent session commits (all deployed):
- c33eaab — rewrote all 4 MCP tool descriptions for Glama TDQS + version -> 1.2.6.
- 725e18c — README license badge -> correct repo.
- 781e09e — check-domains wall-clock budget + partialSink (P2 gap closed).
- bd2929d — removed dead TLDs code/startup; added freshness guard to /registrars (P3 A+B closed).

### Design-system unification + button system (2026-08-08, DEPLOYED to prod)

A Refero-referenced design-system pass ran across all non-homepage pages, plus a button-system fix. All deployed to prod (bundle index-DN8tOa8R.js).

- `ab45950` — PageKit primitives added: DataTable (grouped/numeric/sticky-blur table), CalloutBlock (inline/accent/centered CTA), FaqList; plus index.css `.table-head` + `.blur-chrome`.
- `0200a90` — Api endpoints list → DataTable; Mcp footer → CalloutBlock.
- `e8e42b5` — HowItWorks FAQ → FaqList + "For developers" → CalloutBlock; Speed claim section → CalloutBlock accent.
- `1fcdf4c` — Pricing "Cheapest per extension" summary table → DataTable.
- `c7f73b5` — Button system fix: gradient variant now BLACK text on the mint→violet gradient (was white, unreadable on the mint half); base weight font-medium → font-semibold; sizes normalized (sm/default/lg = 36/40/48px); `.btn-gradient` color white → hsl(232 28% 8%). Removed redundant per-page `[&_*]:text-black` hacks (Speed claim, LiveBenchmark).

Deliberately left bespoke (primitives didn't fit): HowItWorks comparison matrix, Speed benchmark bar grid, Pricing detailed per-registrar table.

### Award-tier visual redesign (Stages A–F landed in main, not yet deployed to prod)

**Status (2026-08-08):** Owner deploys the frontend manually, so these are in `main` but NOT yet on prod.
- **A+B** — commit `c5e4d58`: activated the squircle radius scale (fixed `borderRadius` mis-nested inside `colors` in tailwind.config — it was inert; `rounded-2xl` now 24px etc.); added `.mint-glow`/`.glass` utilities; removed DataTable row-divider lines + softened Stat/header dividers (Linear discipline, no heavy lines); bigger section rhythm (`mt-16 sm:mt-24`); button H-padding `px-5/6/8` + new `mint`/`ghost-mint` variants + at-rest mint-glow on `gradient`.
- **C** — this commit: dark-mode glass on card primitives (`.surface-card`/`-lg`/`.bento` → translucent + `backdrop-blur(12px)` + luminous top edge; light mode stays solid; live-search cards untouched — DomainCard uses `.card-hover`, not these); `CalloutBlock` accent gains a large borderless `iconVariant="hero"` slot + section-title → restores the big animated `LottieAward` on Speed (it had been crammed into a 24px chip).

- **FilterBar fix** — commit `25514055`: reverted Stage-A over-rounding on the filter pills + TLD capsules (`rounded-xl`), and gave the previously-transparent dropdown panels an opaque `blur-chrome` frosted background (hero aurora had bled through).
- **D** — this commit: the Speed "Reference numbers" table is now animated — bars grow and the latency + relative-% count up on scroll-into-view (IntersectionObserver, easeOutCubic, staggered ~130ms/row), mint-glow on our bars; `prefers-reduced-motion` shows final values instantly. Numbers/notes/labels unchanged (~170/~47/~70/~370 ms, cold vs cached distinct). Extracted to `src/components/BenchmarkChart.tsx`; LiveBenchmark (real live measurement) untouched. Also folded in 2 minor DomainSearch radius tweaks (search icon slot + view toggle).

- **E** — remaining bespoke sections under the system: HowItWorks comparison matrix (soft dividers + mint-lead DigMyName column) + Unverified highlight (`818b1ccb`); Pricing detailed per-registrar table (soft dividers + mint row-wash on the cheapest registrar) (this commit). Plus the FilterBar full redesign + Apple/Awwwards-tier polish (mint TLD names; glass panel matching the bar via un-nesting so its backdrop-blur works; capsule spring-entrance + hover-lift/mint-glow/press micro-interactions; 720px width; price-overflow fix) across `25514055`→`42c188cd`.
- **F** — homepage aurora made mint-lead (top-left hero spotlight → mint; stronger mint in the hero-bg gradient) (this commit); kept restrained since the hero was already strong.

Resolved (the three pre-stage-A questions): large radius first (real superellipse deferred to 1-2 key blocks); A+B merged into one build; reference set kept as-is.

### Redesign plan & stage reference (A–F)

Owner wants a genuine visual upgrade ("цукерка" / Awwwards-tier), not just the structural refactor above. The design-system unification moved structure but not enough aesthetics; owner reviewed it and wanted more visual impact. A full plan exists (owner's private DIGMYNAME_REDESIGN_PLAN.md). Reference-lock from Refero PRO: PRIMARY = Hyperliquid (deep-dark + mint accent, mint-glow elevation, our near-brand done at A+ level); DETAILS from Dimension (glass/backdrop-blur cards, large superellipse radii 24-42px "like Apple", elevation via blur not shadows); ATMOSPHERE from Active Theory (immersive award moody-dark). REJECT: serif headings, Hyperliquid's emerald canvas, fake 3D, averaging into generic. KEEP our brand: Sora font, violet-tinted dark canvas, mint→violet aurora — but make mint the lead accent and add discipline.

Planned stages (each = one build, verify get_diff+tsgo+vitest, preview, then next): A = tokens (squircle radius scale, glass/blur utilities, mint-glow, REMOVE solid row-divider lines per owner — Linear discipline without heavy lines, bigger section rhythm); B = buttons final (horizontal padding = 2× vertical on all sizes per owner; variant hierarchy gradient/mint/ghost-mint = owner's "different colors per context"); C = icon system + glass cards + FIX the Speed-claim Lottie regression (accent variant needs a large borderless icon slot, restore big animated award + section-title); D = Speed benchmark "вау" (animated bars, count-up live timer, mint-glow); E = remaining bespoke sections (comparison matrix, "What we're not", Unverified, Pricing detailed) under the system; F = homepage aurora amplification (optional). SACRED (never touched by redesign): search speed (no heavy effects on the live-search critical path — blur/glow only on static sections), all honesty rules (redesign amplifies honesty, never hides it), cross-surface consistency (redesign changes zero numbers/claims), backend/edge/API/MCP untouched. (Those three pre-stage-A questions are now resolved — see the status block above.)

Open (owner decides, all low priority):
- Legacy Domainr naming vs Fastly transport — intentionally left (pure cosmetic, not user-leaked, regression risk > benefit).
- ~~npm package.json description still has unhedged "~170ms/fastest"~~ — resolved in 1.2.11 (2026-09-11): every surface now quotes the measured figures.
- .co/.me flap on API/MCP path — by design (no RDAP, single slow Fastly authority).
- Glama "related servers" — owner-only admin action, optional, low ROI.
- Per-IP rate limiters are in-memory per isolate, and isolates are not reused — measured 2026-09-08: 66+ check-domains requests from one IP inside a minute, zero 429s. They only bite if the platform starts reusing isolates, so since 2026-09-10 they are sized so that day cannot break the site: `_shared/rate-limit.ts` (tested) counts DOMAINS with a request cap on top — check-domains 4000 domains + 600 requests / min / IP (an all-TLD search is 16 requests / 51 domains today, 306 with AI variations), `/fast` has its own 10 000 domains + 1200 requests / min budget, and the documented 60 req/min stays for the API endpoints. A working shared-store limiter is still an open item if abuse ever matters.

Parked / future:
- ~~Hosted Streamable HTTP MCP endpoint for Claude and ChatGPT connectors~~ — built 2026-12-23, awaits a deploy (§16). It needs no OAuth: both accept a server without sign-in.
- Deno Deploy migration as the cold-start fix (code is already Deno; $0 free tier). Not yet — cold-start self-resolves with traffic.
- Refero design-system pass (next major track): a single unified design system across all non-homepage pages (Api/Mcp/HowItWorks/Speed/Pricing) — modern info presentation, tables where they fit, animations, blur, interactivity. Built from Refero PRO references (Wise provider-comparison-table, Parallel per-section pricing). Sequencing rule: do the design pass only AFTER the functional/visual backlog is stable, so the rework isn't invalidated by later changes.

Cold-start note: Supabase edge isolates are effectively never reused (0–6 % warm, measured three ways 2026-08-12), so every request pays isolate boot plus a fresh TLS handshake to the registry (~105 ms to Verisign, ~560–600 ms to PIR / Identity Digital from eu-central). Keep-warm cron cannot fix that (it never hits the routed isolate).

### Warm-origin track (2026-09-10) — what was tried, what shipped

Owner goal: first answer ≤ 1 s "under any conditions", honest number, free means only. Measured and decided (decision doc in the owner's artifacts):
- Cloudflare Workers / Durable Object as the registry client — **dead**: all Workers share an egress IP pool, so Identity Digital answers 429 (error 1015) from some colos, rdap.org 403, and new connections to Verisign take 480–800 ms with 2–6 s outliers. Probe worker deployed and deleted the same day.
- Railway always-on process — rejected by the owner (paid). Free always-on VM with its own IP (Oracle Always Free Frankfurt / GCP e2-micro) — parked; would need the owner to open the account.
- **Shipped instead: the browser lane (§3)** — no infrastructure, first answer p95 386 ms US / 485 ms EU.
- Still open, free: run the `domain_cache` read in parallel with the probes inside `checkDomains` (owner go pending).

## 11. How to work on this (quick protocol for any new session)

1. Read this doc + the private STATE / BACKLOG / CHANGELOG.
2. Before editing: read_file the actual code at an explicit commit ref — never edit from memory.
3. Check list_messages for concurrent sessions.
4. Batch edits into one send_message; typecheck with bunx tsgo; tests are vitest under src/.
5. After every landed change: verify with get_diff, smoke-test live, then journal (STATE + CHANGELOG + BACKLOG) AND update this document if the change is architectural — immediately, in the same session. Sessions can die mid-way.
6. Respect the honesty rules and cross-surface consistency rule above — they're identity, not style.

## 12. Product analytics — `site_events` (shipped 2026-09-15)

Goal: measure the funnel before monetisation (searches → first answer → registrar click). First-party, no third-party scripts, no cookies, no consent banner.

**The rule: never log search queries or domain names.** Nothing in the client takes a free-text field; there is no column that could hold a name. Also never stored: IP, user agent, referrer, user id. One narrow exception, decided by the owner 2026-09-15: `mcp_page_view` stores `source`, the referring host mapped to a category from a fixed list (`sourceOf`: glama, npm, github, mcp_registry, …, `direct`, `other`) — never the URL, path or query. A new event or property has to keep that true, and `/privacy` ("Site usage counts") changes in the same commit.

**Client** — `src/lib/siteEvents.ts`. `trackSiteEvent(event, props)` whitelists props per event, validates each to a closed shape (`tld` = `^[a-z0-9-]{2,24}$`, no dot; `registrar`, `lane`, `offer`, `layout`, `target`, `marketplace` = fixed lists, unknown → null / `other`), and only pushes the row onto an in-memory queue. One batched `POST /rest/v1/site_events` leaves 2 s after the first queued event, or at once on `visibilitychange: hidden` / `pagehide`, via `fetch` with `keepalive`, `credentials: "omit"`, `referrerPolicy: "no-referrer"` (the page URL carries `?q=<name>`) and only the anon key — never the signed-in user's token. Every failure is swallowed. Nothing is sent on the critical path: `markFirstAnswer` only enqueues, and the stopwatch / lane timings are unchanged (`search-lanes.test.tsx` green; the benchmark waits on the stopwatch DOM, which analytics does not touch). Automated browsers (`navigator.webdriver`) are skipped outside localhost, so `scripts/bench/first-answer.mjs` runs do not pollute the funnel. Card rows: `src/lib/cardClickEvent.ts` derives the click properties from the same `deriveCardFacts` the card renders.

Common columns: `session_id` (random UUID in `sessionStorage` key `dmn_sid`, one tab; in memory if storage is blocked), `page` (`search`/`pricing`/`api`/`mcp`/`favorites`/`other`, never the raw path), `device` (window < 768 px = `mobile`), `env` (`prod` = digmyname.com, `dev` = localhost, `preview` = anything else).

| Event | Where | Properties |
|---|---|---|
| `search_started` | DomainSearch, when a search's first requests leave (80 ms after the last keystroke) | `query_length`, `tld_typed` (ended in a tracked TLD), `tld_count` (names in the wave) |
| `first_answer` | `markFirstAnswer` | `ms` (the on-page stopwatch), `lane` (`browser` / `fast` / `edge`) |
| `buy_click` | Buy / Check price button | `registrar` (the link's destination; Spaceship for Check price), `tld`, `position` (1-based in the Available section), `cheapest` (lowest first-year price among the available cards on screen; null when the card shows no price), `offer` (`available` / `premium` / `check_price`), `layout` |
| `aftermarket_click` | For-sale listing button | `marketplace` (`sedo`/`dan`/`afternic`/`aftermarket`/`other`), `tld`, `position`, `layout` |
| `whois_click` / `visit_click` | Taken cards | `tld`, `position`, `layout` |
| `favorite_add` | Heart on a not-yet-saved card | `tld`, `position`, `signed_in` (false = the click opened sign-in) |
| `api_copy` / `mcp_copy` | CodeBlock copy on /api, /mcp | `target` (tab: `curl`, `javascript`, `python`, `response`, `claude_code`, `claude_desktop_config_json`) |
| `pricing_tld_view` | /pricing: TLD anchor click or opening a TLD's table | `tld` |
| `results_shown` | DomainSearch, once per search when no row is checking any more (effect after render) | `shown_tlds[]`, `shown_registrars[]` — aligned: every card of the Available section and where its Buy button goes. The impression side of CTR |
| `mcp_page_view` | /mcp mount (also /skill, /gpt → `page = mcp`) | `source` |
| `mcp_click` | /mcp links | `target` (`npm_pill`, `github_hero`, `try_live_search`, `format_mcp_server`, `format_claude_skill`, `format_custom_gpt`, `github_footer`) |
| `waitlist_signup` | Paid-tier waitlist form (on /mcp and /api) after a successful insert | — |

**Database** — migrations `20260915120000_site_events.sql` and `20260916090000_retention_ctr_mcp_events.sql` (both idempotent; the second adds `source`, `shown_tlds`, `shown_registrars`, the new event/target lists and the retention jobs). CHECK constraints mirror the client validation. RLS on; anon/authenticated get `INSERT` on the listed columns only (no SELECT/UPDATE/DELETE; Supabase's default grants are revoked). Reports are views in the `analytics` schema, which PostgREST does not expose and the public roles cannot use — read them from the SQL editor / `query_database`:

- `analytics.site_events_prod` — `env = 'prod'` rows plus a UTC `day`.
- `analytics.funnel_daily` — searches, search / answered / buy-click / aftermarket / favourite sessions, `search_to_buy_pct`, stopwatch p50/p95 of real visitors (NOT a benchmark — never quote publicly; public latency figures come only from §3's benchmark).
- `analytics.buy_ctr_by_registrar_tld` — impressions (unnested `results_shown`) and buy clicks per registrar × TLD × day, clicks split by offer, `ctr_pct` = clicks / impressions. Rollups: `analytics.buy_ctr_by_registrar`, `analytics.buy_ctr_by_tld`. (Replaced `buy_clicks_by_registrar_tld`, which could only divide by search sessions.)
- `analytics.cheapest_click_share` — share of priced buy clicks on the cheapest card.
- `analytics.device_daily` — mobile vs desktop sessions, searches, buy clicks, conversion, stopwatch p95.
- `analytics.mcp_page_daily` — /mcp sessions by `source` of their first view that day, with page views, config copies, link clicks and waitlist sign-ups.

**Retention** (pg_cron, same mechanism as keep-warm / prewarm / price refresh): `site-events-retention` daily 03:27 UTC deletes `site_events` older than 13 months; `domain-cache-purge-expired` (§3). /privacy states both.

Known limits: an impression is counted once per search, when it settles — a Buy click on an early (provisional) card before the wave settles, or after filters change, has no matching impression row, so treat per-cell CTR on tiny numbers with care; the funnel is per session-day, not strictly ordered; a session is a tab (a new tab = a new session); `source` comes from `document.referrer` of the page load, so an in-site navigation to /mcp inherits the landing referrer; the insert endpoint is public, so rows can be spammed. `mcp_events` (the old /mcp table: referrer URL + full user agent) was dropped on 2026-09-15 (`20260916100000_drop_mcp_events.sql`, owner-approved; rows exported privately first).

## 13. Monitoring & alerting (shipped 2026-09-16)

Goal: know about breakage before a visitor does — especially the one failure mode that actually sells a domain that isn't free, a false `available:true`. `.github/workflows/monitor.yml` runs `scripts/monitor/site-health.mjs` every 20 minutes (`workflow_dispatch` too) and opens/updates a GitHub issue (label `automated-monitor`) on failure, auto-closing it with a comment on the next all-green run. Deliberately separate from the existing `bench-first-answer` workflow (§3, a manual/occasional latency benchmark, not a health check) and from pg_cron's `public-api-keepwarm` / `edge-cache-prewarm` jobs, neither of which this workflow touches, duplicates, or adds meaningful load next to (a handful of requests per run vs. keep-warm's 1,440/day and prewarm's ~7,200/day).

**Checks:**

1. **Home page and `/tld` return 200.**
2. **A no-auth `GET .../public-api/check?domain=` on reference names**, run through the public edge (`api.digmyname.com`, the same host real visitors and the MCP hit) so the check exercises the real pipeline, cache included:
   - Known-taken: `example.com` / `.org` / `.net` — IANA-reserved (RFC 2606), permanently registered, not a brand SLD, also on the `edge-cache-prewarm` list (that job is disabled since 2026-11-21, see the end of this section). Must never come back `available`.
   - Known-free: generated fresh each run, `"qz" + 9 random letters` (same shape as `scripts/bench/first-answer.mjs`'s `freshLabel()`) on `.com`/`.net`/`.org`. Must come back `available` or an honest `uncertain` — never a fabricated `taken`.
   - **Why these never trigger the paid Fastly third signal:** `willEscalateToThirdSignal()` (`_shared/pipeline.ts`) only escalates when a result is `uncertain`, or `available` AND (`isLikelyPremium`: SLD ≤ 5 chars on most TLDs, ≤ 3 on any TLD) or (`isLikelyBlocked`: curated brand list). A taken name is never `available`, so the known-taken set can never escalate regardless of length or brand-list membership. The known-free labels are 11 characters, well past every length gate `isLikelyPremium` checks, and random letters never collide with the brand list. `.co`/`.me` are deliberately excluded — they always escalate by design (§4, no public RDAP for either), so probing them here would just be a paid, noisy re-confirmation of an already-accepted constraint.
   - Response time of every request is logged to the step summary (not gated — that's what `bench-first-answer` is for).
3. **Registrar price freshness**, read anonymously from `registrar_prices` via `${VITE_SUPABASE_URL}/rest/v1/` (RLS allows public SELECT — the same mechanism `scripts/generate-tld-prices.ts` already uses; never a service-role key). Gate: **for each of the six registrars** the freshest `verified_at` among `supported=true` rows must be within `STALE_AFTER_DAYS = 14` (`src/lib/pricing.ts` — the same number the site badges a price "stale" with, not the API's harder `STALE_PRICE_MAX_DAYS = 60` cutoff in §5). The count of rows individually past that threshold is logged as context only, not gated: tld-list.com's pricing API has been paused since 2026-09-11 (§5), so partial per-row staleness while the scraper fallback rotates through the catalog is a known, owner-accepted state — the freshest row going stale means the refresh pipeline itself stopped, which is the thing actually worth paging on.
4. **Nightly cleanups actually ran** — `public.cron_heartbeats` (new table, migration `20260916150000_cron_heartbeats.sql`): `domain-cache-purge-expired` and `site-events-retention` (§3, §12) were extended to `INSERT ... ON CONFLICT DO UPDATE` a `(job_name, last_run_at, rows_affected)` row after each run (row count via `GET DIAGNOSTICS`, not a `RETURNING`-based count, so a 200k-row purge isn't made more expensive). RLS allows public SELECT on this table only — no domain names, no event content, just two job names, timestamps and counts, read the same anon way as the price check. Gate: both jobs' `last_run_at` within 27h (24h cadence + margin). This directly verifies the cleanups ran, rather than inferring it from row counts on tables whose content (domain names, event rows) this monitor has no reason to touch.
5. **Fastly Domain Research spend — now counted and capped (2026-09-16, §14).** The counts the `fastly-escalate` log line already computed are persisted per UTC day in `public.fastly_spend_daily`, and the same counter backs a daily ceiling. Fastly's own billing dashboard stays the authoritative $ figure; this table is the leading indicator, reconciled against the invoice.
6. This section.

**Secrets used:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (repo secrets, GitHub Actions) — the same anon key already public in the deployed frontend bundle and used by `scripts/generate-tld-prices.ts`; RLS-scoped, read-only for this workflow's purposes. Checks 1–2 need no secret at all. Checks 3–4 fall back to the same two values in the tracked `.env` when the repo secrets are not set (since 2026-10-11 — until then every scheduled run had reported them `⚠️ skipped`, i.e. they had never run in CI), and skip themselves only if neither source has them. A failed reference-name check reports the API's own error code next to the status, e.g. `HTTP 429 (daily_quota)`. No service-role key, no Fastly token, no new write access anywhere. Issue creation uses the default `GITHUB_TOKEN` (`permissions: issues: write`), also no new secret.


### `edge-cache-prewarm` is disabled (2026-11-21)

The pg_cron job that asked the edge for 25 popular names every 5 minutes was switched off on 2026-11-21 at 10:47 UTC — disabled, not deleted: `select cron.alter_job(15, active := false);` (`jobid = 15`). To bring it back: `select cron.alter_job(15, active := true);`. If the job row is ever lost, migration `20261011120000_prewarm_internal_key.sql` recreates it. `public-api-keepwarm` (`jobid = 2`, one `/ping` a minute to the direct origin) is a different job and stays on.

Why, measured over 2026-11-14 → 2026-11-21 (`docs/perf-cache-audit-2026-11.md`):

- **It never produced a cache hit.** 0 of 50,371 prewarm requests were served from the edge cache. The Worker caches with the Cache API, whose entries live 60 s and ignore `stale-while-revalidate`; the job came back every 300 s, so each run found its own entries expired and went to the origin — 7,200 Worker invocations, 7,200 edge-function invocations and 7,200 quota writes a day.
- **It warmed one data center, the wrong one.** The Cache API is local to a data center. 99.7 % of the job's requests entered at DUB (next to the database), where 3 other requests arrived in the whole week.
- **Its bursts coincided with keep-warm timeouts.** 15 % of the job's own requests got no answer within 5 s, and the keep-warm ping that fell on the same 5-minute mark timed out 35 times out of 66, against 3 of 263 off the mark. In the first 48 minutes after the job was disabled the on-mark rate was 3 of 10 and the off-mark rate 1 of 38 — lower, not gone, on a small sample. So the burst was at most part of the cause; what else slows `/ping` on round minutes is not known yet.

Nothing depends on the job: the 25 names are held by `domain_cache` for 24 h like any taken name. A cache worth warming needs hits first — that is a longer edge TTL for taken names, not a job (audit, R4).

## 14. Cost of the paid signal, and the three brakes (shipped 2026-09-16)

**The only metered dependency is the third signal.** RDAP, DNS-over-HTTPS, the registrar catalogs and the browser lane cost nothing. Fastly Domain Research "Status-Precise" gives **10,000 requests/month free, then $0.001 each** (fastly.com/pricing, read 2026-09-16; $0.0008 past 1M). One escalated domain = one request.

**What a visitor actually costs** (measured 2026-09-16 by replaying the edge's own pass-1 rules — RDAP + DoH — over all 52 searchable TLDs, `willEscalateToThirdSignal` applied to the result):

| What the visitor types | Paid calls for one settled search |
|---|---|
| a fresh 9-character label | **2** (.co + .me — they have no registry RDAP, §4) **+ 1** for the headline verify = 3 |
| a 6-character dictionary word | 0–4 (whatever is free on a no-RDAP zone) + 1 |
| a 5-character label (`quixo`) | **20** (19 premium suspects + .co) — the verify is skipped for suspects |
| a 4-character label (`quix`, `acme`) | 6–7 |
| a brand on the block list (`google`) | ~20 (every free card is brand-blocked → escalates) |

Two multipliers matter more than the per-name number:

- **The headline verify bypasses both cache layers by design** (`forced` skips L1 and L2 in `checkDomains`), so it is **one paid call per settled search, per visitor, forever** — not per unique name. Everything else is cached for 24 h and therefore amortises across visitors within a day.
- **Every typing pause over ~250 ms is a wave**, and a pause over ~1.3 s also fires a verify. Prefix waves are shared across visitors and amortise; the full names do not.

### The brakes

Three environment variables on the edge, narrowest first. A Supabase secret change applies to the **next invocation with no deploy** (supabase.com/docs/guides/functions/secrets) — decisive here, because a git push deploys nothing in this project and only a Lovable build ships an edge function. Logic and tests: `_shared/third-signal-budget.ts`, `_shared/third-signal-budget_test.ts`.

| Variable | Effect | Costs us |
|---|---|---|
| `HEADLINE_PREMIUM_CHECK=off` | drops the per-search verify call | a registry-premium name outside the suspect heuristics can ship with the standard TLD price again (the reason the verify exists) |
| `FASTLY_DAILY_CAP=<n>` | ceiling on paid calls per UTC day; default **0** since the free replacements went live and were verified in production; any number arms it again (Fastly's free 10,000/month is 333/day), `off` removes the ceiling | past the ceiling the degraded state below |
| `THIRD_SIGNAL=off` | kills every paid call, all four escalation reasons | the degraded state below, permanently |

**The degraded state is the pipeline's existing no-verdict behaviour — nothing new was invented and nothing is loosened:** a premium suspect keeps `available:true` with `premiumUnverified` (the card shows the premium mark and *Check price*, never a $ figure), brand-blocked names and `.co`/`.me` stay `uncertain` (*Couldn't verify*). No name is ever shown available on weaker evidence than before, and uncertain results are still never cached.

### Accounting

`public.fastly_spend_daily` — one row per UTC day: `calls`, the `co_me`/`premium`/`brand`/`other` split (the same four buckets as the `fastly-escalate` log line), and `blocked` (calls the cap refused). **Counts only: no domain, no IP, no session.** Writes go through `fastly_spend_add()` (one atomic add, returns the running total); service_role only — query it from the SQL editor, or grant `SELECT` to anon later if the health monitor should watch it.

Only names that were actually **sent** are charged: the circuit breaker and the deadline skip most of a batch when Fastly is down, and those skipped names are not counted.

**Failure modes, deliberately asymmetric:**
- The counter read happens *only* on a batch that already reached pass 2, so a search that escalates nothing pays no extra DB round trip.
- If the counter cannot be read, the pipeline **fails closed** (no paid calls until it can) — the moment we cannot count is the moment we cannot afford to keep spending, and a DB outage also kills the cache, which is when escalations spike.
- The one exception is *"the table/function does not exist"*, which fails **open** with a warning: the edge function can reach production one build before its migration does, and silently disabling the third signal for everyone is a failure nobody would notice. After deploying, confirm a `.co` name still resolves.

### First-hour watch

```sql
select * from public.fastly_spend_daily order by day desc limit 3;
```
`blocked > 0` means visitors are seeing *Check price* / *Couldn't verify* instead of verdicts — the cap is doing its job, and the question becomes whether to raise it or let it hold.

### What each brake costs us, and what replaced the paid signal (2026-09-16)

August's invoice was **$45.05** (~45,000 calls) and September had already reached 18,759 by the 16th. Forensics from `domain_cache` (the only surviving record — rows live ~48 h; Fastly's dashboard is the authority for the months before):

| Where the paid calls went | Share of a 1,000-row sample |
|---|---|
| `.co` | 332 |
| `.me` | 320 |
| `.shop` | 266 |
| `.com` (the typed-name premium check) | 32 |
| everything else | 50 |

926 of those 1,000 were written between 21:00 and 23:00 UTC on 15 September — one manual QA session. At ~10 visitors/day, **the bill was our own traffic, not the product's.** Hence the rule below.

**What replaced each paid case:**

- **`.co` / `.me` / `.io`** → WHOIS on TCP 43 (§3, §4). Free, faster, registry-authoritative.
- **Registry-premium status and price, including the name the visitor typed** → Porkbun's own check, in bulk. `verifyPremium` no longer escalates at all; it still bypasses both caches, so the answer is fresh, but it is now free. The August reason for paying — `reputation.dev` shipping with the standard $8 price instead of its real $174 — is covered, and covered better: Porkbun quotes the actual first-year AND renewal price.
- **`.shop`** → removed from the default grid (owner's decision, 2026-09-16), because it is not a latency problem and there is nothing free left to ask. Measured: `rdap.gmoregistry.net` answers **429 in ~90 ms after 3-4 requests from one IP** and recovers after ~5 s of quiet, so from a shared edge egress IP most `.shop` lookups get no RDAP answer at all. `rdap.org` does not help (it 302s to the same host, from the same IP), and GMO retired port-43 WHOIS on 2026-05-01. The pipeline backs off a throttling registry for 5 s and gives one name one retry when the caller's budget allows; what it will not do is buy a verdict because our own probe was refused.

  **What that means in the product** (`ON_REQUEST_TLDS` in `src/lib/searchableTlds.ts`): the default search is **51 extensions**, `.shop` is not one of them, and a name typed as `acme.shop` still gets a card — an honest *Couldn't verify — this registry limits our checks*, with no Retry button (retrying hits the same wall) and no paid call. `uncertainReason: "registry_throttled"` carries that state through the API. `/tld/shop` stays as a price page: it says DigMyName does not check availability there, names the real reason rather than `.gg`/`.so`'s missing-RDAP one, hides the "Check a .shop name" form, and is `noindex` like every non-searchable extension's page. Re-add it to `SEARCHABLE_TLDS` the day the registry stops throttling us.
- **Brand blocks (dpml/claimed)** → the curated `BLOCKED_SLDS` list already downgrades those names to *Couldn't verify* without asking anyone. Unchanged.

### The rule: our own runs never spend money

Benchmarks, the health monitor, scripts and tests must never send a name through the real pipeline that can reach the paid third signal. Concretely, a probe name must be a **fresh label of 6+ characters** (5 or fewer is a premium suspect on 31 of our TLDs, 3 or fewer on every TLD), **not on the brand block list**, and **not in a zone whose registry cannot answer us** (today: `.shop`). A registered reference name (`example.com`) can never escalate whatever its shape, because it is never `available`.

Pinned by `_shared/our-runs-are-free_test.ts`, which reads the actual scripts. `edge-cache-prewarm` is held to the same rule — two short available names in its list were quietly buying one paid call each per day until migration `20260916170000_prewarm_no_paid_signal.sql` replaced them. (The job is disabled since 2026-11-21, §13; the rule stands for whenever it runs. One name on its list, `online.store`, is not registered today, contrary to that migration's comment.)

## 15. The daily quota on the public API (shipped 2026-10-05)

**What happened.** On 2026-10-04 a script walked the keyless API and wrote **84,425** fresh names into `domain_cache` in one day — **21,347** of them four-letter `.ca` labels, a plain enumeration of the zone — then **42,527** more by 08:00 the next morning. The day before produced **one** row. Peak hour: 25,448 names. Human traffic over the same period was ~10 visitors a day. Cloudflare mailed the account: the free **100,000 Workers requests/day** allowance in front of `api.digmyname.com` was exhausted, so the API and its edge cache started failing for everyone until the UTC reset.

The money brakes (§14) held — the cap is 0, so the enumeration bought nothing, and four-letter labels are exactly the premium suspects that used to escalate. What had no defence was *volume*.

**Why the old limiter could not see it.** `_shared/rate-limit.ts` counts in isolate memory, and Supabase hands out a fresh isolate for almost every request (0-6 % warm, measured 2026-08-12). A 60-requests/minute counter that lives one request is not a limit. This was already written down as an open item; the scraper collected on it.

**What now exists.**

- **A shared counter in Postgres** — `public.api_quota_daily`, one row per caller per UTC day, written through the atomic `api_quota_add` RPC so two isolates serving the same caller cannot lose a count. Rows older than 30 days are deleted nightly at 03:37 UTC with the same heartbeat as the other cleanups (§13).
- **Counted in domains, not requests**, because a domain is the unit that costs: an RDAP call, a DoH query, possibly a WHOIS connection and a `domain_cache` row. `/search` counts its whole TLD fan-out, `/fast` counts its batch, `/check` and `/age` count one.
- **5,000 domains per UTC day per IP** (`DEFAULT_DAILY_DOMAIN_CAP`), overridable without a deploy via the `API_DAILY_DOMAIN_CAP` edge environment variable (`off` removes the ceiling, `0` answers nothing). For scale: a full search on the site is 51 domains, so the cap is ~100 heavy human days and ~6 % of what the scraper took.
- **An honest refusal.** Past the cap the API answers `429` with `error: "daily_quota"`, the cap, `resets: "00:00 UTC"`, a `Retry-After` pointing at that reset, and an address to ask for more. No wrong verdict, no silence.
- **Counts only.** The caller key is `sha256(utc-day + salt + ip)` truncated to 16 hex characters: it rotates at midnight by construction, so the table cannot become a visit history, and it holds no domain, no query and no address.
- **Fail-open.** If the counter errors or the table is not deployed yet, the request is served and a line is logged. A limiter that cannot count must not become an outage; the money brake fails closed instead, which is the correct direction for each.

**Who a request is charged to (fixed 2026-10-11 — read this before touching the edge Worker).** The quota shipped counting the wrong caller for everything behind `api.digmyname.com`. The edge is a Worker that fetches the origin server-side, and a Worker subrequest carries none of the visitor's headers unless the Worker copies them; ours sent only `accept`. The platform therefore reported the Worker's own egress address for every visitor, and "5,000 per day per IP" was 5,000 per day for the whole edge. Our own `edge-cache-prewarm` job asks for 7,200 a day by itself (§13). Measured: one row of `api_quota_daily` per day, first seen at 00:00:00 UTC, ~10,800 attempts, ~5,800 of them refused; five probe requests through the edge landed in that same row, two sent straight to the origin got rows of their own. Consequence: from 2026-10-05 to 2026-10-11 the API through the edge — and with it the MCP package — answered `429 daily_quota` to everyone from mid-morning UTC until midnight, every day. The website's own search goes to the origin directly and was never affected. The monitor (§13) reported it daily as "HTTP 429"; nobody could tell which 429.

What is in place now (`_shared/trusted-caller.ts`, tests in `trusted-caller_test.ts`):

- **The Worker vouches for the visitor.** It sends `x-dmn-client-ip` (Cloudflare's `CF-Connecting-IP`) together with `x-dmn-edge-key`. The origin believes the address only when the key checks out. The Worker builds its request headers from scratch, so a visitor cannot inject either one through it.
- **A claimed address without the key is ignored.** A caller talking to the origin directly is charged to the address the platform reports, as before. A client must never be able to pick its own bucket.
- **Keys are compared by digest.** This repository is public: the keys live only where they are used (a Worker secret; the database vault) and the code holds their SHA-256. Each is 256 random bits. `EDGE_KEY_SHA256` / `INTERNAL_KEY_SHA256` in the edge environment override the constants, so a key can be rotated without a deploy.
- **Our own prewarm is counted apart and not capped.** The job reads `edge_internal_key` from the vault when it runs and sends it as `x-dmn-internal-key` (migration `20261011120000_prewarm_internal_key.sql`); the Worker passes it through; the origin counts those requests in the row `caller = 'internal'`. Without this the job would exhaust its own allowance at ~16:40 UTC and warm nothing until midnight. The job is disabled since 2026-11-21 (§13); the `internal` path stays in the code for it or any other scheduled job of ours.
- **IPv6 is counted per /64.** One subscriber is handed a /64; counting per address would give them 2^64 allowances.
- **The Worker passes `Retry-After` on.** It used to drop every origin header, so the refusal described above reached API users without it.

If the Worker ever stops sending the two headers (secret removed, code replaced), nothing breaks loudly: the edge quietly becomes one caller again and the cap trips within a day. The monitor's failure line now names the refusal — `HTTP 429 (daily_quota)` on every reference name is this.

**The layer in front.** A Cloudflare rate limiting rule on `api.digmyname.com` (free plan: one rule, 10-second window, block) refuses more than 10 requests / 10 s from one IP before the request reaches a Worker — so a flood costs no Worker invocations at all. It throttles a single address; the quota above is what survives an address changing.

## 16. The hosted MCP server (built 2026-12-23, NOT deployed)

`https://mcp.digmyname.com/mcp`, for clients that connect by URL instead of running `npx`: claude.ai, ChatGPT, or any other. Code: `mcp/remote/`.

**One server, two ways to reach it.** `mcp/src/server.ts` defines the four tools, their descriptions and the version; `mcp/src/client.ts` asks the API and paces itself; `mcp/src/format.ts` writes the answers. `mcp/src/index.ts` (npm, stdio) and `mcp/remote/src/worker.ts` (HTTP) only connect that to a transport. `mcp/test/remote.test.ts` runs the built npm package beside the Worker's code and compares the tool list and the answers word for word.

### Where it lives: a Cloudflare Worker, not an edge function

- **The caller's address.** Behind Cloudflare `CF-Connecting-IP` is set by Cloudflare itself. Every limit below rests on knowing the real source address.
- **Counters that work.** Edge isolates are almost never reused (§15), so memory cannot hold a 10-second window. The Worker has a rate limiting binding for that.
- **Start-up.** An MCP client makes several requests to open one connection, and each would pay for a cold isolate.
- **An address of our own**, and a deploy that does not need a Lovable build.

It is a Worker apart from the one behind `api.digmyname.com`, and it calls the **direct origin**, not that Worker: that one names its own caller (§15) and would count everyone here as one address. What is lost is its 60-second cache, which real callers rarely hit (`docs/perf-cache-audit-2026-11.md`).

The price: both Workers draw on the account's 100,000 requests a day on the free plan. A flood here can therefore take `api.digmyname.com` down until 00:00 UTC, and the reverse. Workers Paid removes that ceiling.

### Who a request is counted against (`mcp/remote/src/caller.ts`)

claude.ai and ChatGPT call from their own servers, so one address there is many people. An identifier sent by the client is believed only from the platform's published addresses. Everyone else is their address, whatever they claim.

| Request comes from | Counted as | Also draws on |
|---|---|---|
| Anthropic's published addresses | the `Mcp-Session-Id` we issued at `initialize` (random, signed, not stored) | the `claude` pool |
| OpenAI's published addresses | a hash of `openai/subject`, the anonymized user id OpenAI sends for rate limiting; without it, the session | the `chatgpt` pool |
| anywhere else | the address (IPv6: its /64) | — |

A request from a platform that names nobody draws on the pool only.

**Claude sends no user id** (its connector docs name none, 2026-12-23), so for Claude a "caller" is a connection, not a person, and a new connection is a new caller. The pool is what makes minting connections or ids pointless.

| Limit | Per caller | Per pool | Where |
|---|---|---|---|
| Burst | 10 requests in 10 s | 100 requests in 10 s | Worker, `ratelimits` in `wrangler.jsonc`. Cloudflare counts per location, approximately |
| Day | 5,000 domains | 50,000 domains | `api_quota_daily`, in the API |

`API_DAILY_POOL_CAP` changes the daily pool without a deploy (`off`, `0` or a number, like `API_DAILY_DOMAIN_CAP`; `0` in the latter closes both). The caller is charged first, the pool second. A call over the burst limit waits for the window once, as in the npm package, and then says so.

**How the API believes the Worker** (`_shared/trusted-caller.ts`). The Worker sends the caller and the pool with `x-dmn-mcp-key`. The API compares the key's SHA-256 with `MCP_KEY_SHA256` from its environment; there is no value in the code, and while it is unset nobody is believed. The API marks its answer `x-dmn-via: mcp`. Without that mark the Worker answers nobody: otherwise all its users would quietly share one address's allowance, which is what happened in §15.

### What is kept

No name. The Worker is stateless, has no cache, and `observability` is off; on a failure it logs the error's class, never its message. The API keeps what it already kept: `domain_cache` (§3) and daily counts under a hash that changes every day (§15). The ChatGPT id is hashed before it leaves the Worker and again before it is stored.

There is no check of `Origin`: the server is public, read-only and takes no credentials, so a foreign page has nothing to ride on.

### Protocol version

SDK v1 speaks revisions up to 2025-11-25. The current one, 2026-07-28, has no sessions and no `initialize`; a client of it gets a 400 here and falls back if it supports the older revisions, as the specification describes. The move to SDK v2 is a separate task for both servers: v1 is promised fixes for at least six months from 2026-07-27. After it Claude callers will need another identifier than the session.

### Deploying it, in this order

1. **API first.** A Lovable build that deploys `public-api`.
2. **The key.** `openssl rand -hex 32`. The value goes to the Worker (`npx wrangler@4 secret put MCP_KEY` in `mcp/remote`), its SHA-256 (`printf %s "$KEY" | shasum -a 256`) to the edge functions as `MCP_KEY_SHA256`.
3. **The zone's rate limiting rule (§15) must not apply here.** It covers every path of every proxied host, `api.digmyname.com/mcp` included (measured 2026-12-23: 14 quick requests, ten 404 and then 429), so all of claude.ai would share 10 requests in 10 seconds. Add a WAF custom rule: `http.host eq "mcp.digmyname.com"` → Skip → All rate limiting rules. Leave Bot Fight Mode off.
4. **The Worker.** In `mcp`: `npm ci`, `npm test`; then in `mcp/remote`: `npx wrangler@4 deploy`. It creates the DNS record.
5. **Check.** 14 quick POSTs to `/mcp` must not get a 429 page from Cloudflare. Connect claude.ai and ChatGPT, ask each about a few names, and look at `api_quota_daily`: new callers and one row per pool. **Not known until then:** whether claude.ai keeps the session id through a conversation or opens a new connection for each call. In the second case its users are held only by the pool.
6. **The site.** `/mcp` and `/privacy` mention the server only if it answered a real question during the build (`scripts/remote-mcp-probe.ts` → `src/generated/remote-mcp.ts`), so rebuild the site after step 5. Then add the address to `mcp/README.md`, `public/llms.txt` and `remotes` in `mcp/server.json`.

To take it down: delete the Worker's route and rebuild the site. The npm package does not depend on it.
