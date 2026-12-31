# Changelog

All notable changes to DigMyName.

## 2026-12-31 — "Featured on" badge rows in the footer, new home description

### Added
- A moving row of directory badges in the footer, all 36px high, faded at the edges. It stops under the pointer or keyboard focus and is a plain list for visitors who asked for less motion. New: neeed.directory, Twelve Tools, DailyPings, Findly.tools, ScrollLaunch, Startup Fame, Nick Launches, Product Launchify, Kick Product, Toolcurio, AI Agents Directory, IndieTool, TheDailyWorkflow, AiHubs, AI Hunt List, Dofollow.Tools, LaunchVault, OpenHunts, SaaSCity.
- A second row, "Listed on", with the 50 sites of the SubmitSaaS network. Home page only: their rule is "homepage or footer", and fifty followed links on every page would look like a link scheme.
- `docs/launch/directories.md` records the status of all 210 directories tried on 27–31 December: 19 live, 116 submitted, 12 listed before, 39 waiting for the owner, 24 skipped.
- One list (`src/lib/directoryBadges.ts`) feeds the row, the static copy in every built page (directories check the raw HTML) and the names on `/privacy`.

### Changed
- The home page's search and social description: "The fastest domain search in the universe. Or the second — dispute it." Directories that copy it cut the old one at the apostrophe in "we've", which dropped the hedge. It no longer says "in milliseconds".
- Badge images are requested only when the footer is near the screen; before, two loaded with the page. `/privacy` names every directory and says what it can see.

## 2026-12-23 — A hosted MCP server for claude.ai and ChatGPT (built, not deployed yet)

### Added
- **MCP over Streamable HTTP** (`mcp/remote/`, a Cloudflare Worker), for clients that connect by URL instead of running `npx`. The same four tools: both servers run one `mcp/src/server.ts`, and a test compares the Worker's answers with the built npm package word for word.
- **Limits count people, not the platform's address.** ChatGPT users are told apart by the anonymized id OpenAI sends, Claude connections by a signed session id, everyone else by address. An id is believed only from the platform's published addresses. Per caller: 10 requests in 10 seconds and 5,000 domains a day; per platform, all its users together: 100 and 50,000.
- API: a caller named by the hosted server is accepted only with its key (`MCP_KEY_SHA256`; unset means nobody is). The new `API_DAILY_POOL_CAP` sets the platform's daily total.
- `/mcp` offers the address only in a build during which the hosted server answered a real question; until then the page does not mention it.

### Fixed
- `/privacy` said request counters never reach a database. The API's daily count per hashed address has been in one since October (30 days, no names); the page now says so.

### Not verified yet
- Nothing is deployed: a real connection from claude.ai and ChatGPT, and Cloudflare's rate limiting binding under load, are untested. Steps and open questions: architecture doc §16.

## 2026-12-23 — Prices of all six registrars, search logic, MCP 1.3.0, first-load weight, inner pages (edge + frontend + npm)

### Fixed: prices
- **`.com`, `.net`, `.org`, `.co` and `.me` could carry another zone's price.** The page parsers read `.co.uk` as `.co`, `.org.uk` as `.org` and `.com.*` as `.com`, and the last row won. Extensions are now matched exactly.
- `2,060.25` was read as 2; a missing Porkbun renewal was filled in from the first-year price; `.ai`, sold for two years at least, had the two-year total stored as a yearly price; promo codes never expired; OVHcloud had been silent since its page layout changed (new parser, fixtures from the real pages).
- The table heals only when `fetch-registrar-prices` is deployed **and run**: the weekly job writes the wrong rows again until then.
- A promotional first year is labelled "first year", not "/year"; `.ai` says "2-year minimum". On `/pricing` a transfer is a one-off, the privacy column speaks for the registrar it names, and prices older than 60 days are hidden as everywhere else.

- **Four registrars had stopped refreshing.** Firecrawl closed its v1 API (HTTP 410), so Cloudflare, GoDaddy, Namecheap and Spaceship last updated on 2026-12-06, and OVHcloud had been hidden since September. The job now uses Firecrawl v2, reads OVHcloud from its public order catalog and Cloudflare from a daily JSON (cfdomainpricing.com), neither of which needs a scraper, and has a second source for Namecheap. The report counts prices per registrar.
- The monitor looked only at the freshest price in the table, so one healthy registrar hid the others. It now checks each of the six (14 days).

### Fixed: availability
- **Fewer "Couldn't verify" cards.** When the registry refuses our server (429) and that is the only reason we have no answer, the answer the visitor's own browser got from the same registry now stands. It is never cached, and it carries no price where the registry keeps a premium list. Same query on 2026-12-23: 8 unverified of 51 on the live site, 0 with this change.
- A subdomain (`blog.example.com`) or an `ab--cd` label is no longer offered as a name for sale. One validator (`_shared/domain-name.ts`) serves every function.
- In zones that answer every query (`.ws`, `.ph`, `.vg`, …) DNS proves a registration only through the name's own NS record.
- A registrar's default nameservers no longer read as a marketplace listing.
- The API returns a confirmed premium price instead of `null`. A stored promotion no longer makes a standard price look premium.
- The WHOIS timeout covers connecting. The daily quota is charged for the names actually checked.

### Fixed: search page
- Price and renewal filters judge the figure the card shows. Pasted addresses, `www`, subdomains and accents are understood, and the page says what it cannot check.
- "Taken" and "Couldn't verify" open short with "Show all"; the counters say "checked". The list stays on screen between keystrokes, and names answered from the session cache are not asked about again.

### Changed: weight
- **JavaScript needed for the first screen: 192 → 117 kB gzip.** The auth client, dialogs, the mobile menu and toasts load when they are needed; the site reads prices and calls functions with plain `fetch` (`src/lib/backend.ts`). `first-load.test.ts` fails if the auth client gets back into the first load.

### Fixed: site
- **A tab left open during a deploy went blank** on the next page, because the old page code was gone. It now reloads once; if that does not help, it says so and offers a button (`staleChunk.ts`, `PageBoundary.tsx`).
- Code samples were close to unreadable on the light theme. The 404 page drew dark text on its dark sky on the light theme.
- On tablets, three-column cards ran out of room; they now stack below 1024 px.

### MCP server 1.3.0, Claude Skill, Custom GPT
- **The published server loses calls in a burst.** 10 of 20 quick checks failed: the edge allows 10 requests in 10 seconds, and the client retried after 0.3 s. Requests are now spaced and `Retry-After` is respected: 20 of 20 answered against the live API. Details in `mcp/CHANGELOG.md`.
- **The Claude Skill and the Custom GPT offered on `/mcp` could not work:** every address they called answered 404. Both are rewritten for the real API and live in this repository (`skill/`, `gpt/`); a test ties their routes and fields to the API's code.
- API: `cheapest_registrar` also returns `renew_price_usd` and `promo_code`; `/registrars` returns `price_verified_at`. The 10-in-10-seconds limit is documented wherever the per-minute one was.

### Changed: inner pages (the home page keeps its look)
- `/how-it-works`: set what the registry and DNS answer, and see the verdict we would give (`VerdictLab`). `/api`: run a real request and see its answer and timing. `/mcp`: one-click install for Cursor and VS Code, and recorded questions with the answers an assistant reads.
- `/tld/<tld>`: the three-year cost has a bar. `/pricing` and `/tld` share one extension filter with quick picks. `/favorites` is a real page with a sign-in button.
- Inner pages have an aurora header, cards that light up under the cursor, sections that rise on scroll, and a theme switch that opens in a circle. All of it is off under "reduce motion".

### Tests
- 314 frontend, 201 edge. New: `mcp-server`, `agent-files`, `verdict-lab`, `stale-chunk`, `visual-effects`. `whois_test.ts` passed but exited with code 1, because the WHOIS timer was detached from the event loop; it no longer is.

### Deployed and verified live, 2026-12-23
- The four edge functions, then a price run: 315 prices from all six registrars (Cloudflare 51, GoDaddy 53, Namecheap 53, OVHcloud 52, Porkbun 53, Spaceship 53) in 42 s, no scraper errors. Firecrawl v2 works. The site was built after that run, so `/tld/<tld>` carries the new prices.
- `/pricing` no longer says "0 tracked at a single registrar": every extension now has at least two, and the sentence appears only when there is something to count (`pricingLede`, `pricing.test.ts`).
- The Worker in front of `api.digmyname.com` no longer caches an answer whose price is still being confirmed; until now the next caller got it back without the price for 60 s. One condition, deployed the same day; the Worker lives outside this repo.
- MCP 1.3.0 is on npm: installed from the registry, 20 of 20 checks in a burst answered. The very first check after a pause timed out and was not retried; 1.3.1 asks once more (`mcp/CHANGELOG.md`); it was published the same day.
- `/mcp` went on showing v1.2.12 after 1.3.0 was published: the build got the previous release from npm's registry, or no answer, and either way showed the old number. The version on the site can no longer go back below the committed one.

## 2026-12-21 — The sitemap test no longer fails with the passage of time (tests only)

### Fixed
- **`contact-route.test.tsx` failed on its own from about 2026-12-03.** It compared the committed `public/sitemap.xml` with what `buildTldRoutes()` builds *today*. A price older than 60 days is hidden, so once the committed price snapshot (2026-10-04) passed 60 days, today's build had no `/tld/<tld>` pages at all, while the file still had 51. The live sitemap is not affected: the build regenerates the snapshot and the sitemap together.
- The test now checks what does not depend on the date: every static sitemap route and the `/tld` hub are present, there is at least one `/tld/<tld>` page, each of them is an extension in the snapshot, there are no duplicates and no other URLs. Verified to fail when `/contact` or the hub is dropped, or an unknown `/tld/zzz` appears.

## 2026-12-18 — security.txt, and the Cloudflare Security Center insights answered

### Added
- **`/.well-known/security.txt`** (RFC 9116): contact `hello@digmyname.com` (already public on the site), `Expires` 2027-12-18, canonical URL on the apex. It ships in `public/.well-known/` like `ai-plugin.json`, not through Cloudflare's security.txt setting: the apex is DNS-only to the host, so Cloudflare never sees requests to it and would not serve its own copy.
- `src/test/security-txt.test.ts` pins the contact and canonical URL, and **fails 30 days before `Expires`** so the renewal shows up as a red test rather than a silent lapse.

### Deliberately not changed (Security Center, 2026-12-16 scan)
- **"Unproxied A Record detected"** — the apex `A 185.158.133.1` is the host's ingress and must stay DNS-only (guardrail in `CLAUDE.md`); it is not a private origin being exposed.
- **"Bot Fight Mode not enabled"** — it only acts on proxied hostnames, i.e. `api.digmyname.com`, the API the MCP package and API clients call. On the Free plan it cannot be skipped by a WAF rule, so it would challenge those clients.
- **"AI Labyrinth not enabled"** — also proxied-only; the proxied hostnames serve JSON, and the product wants AI agents as callers.

## 2026-11-21 — No standard price without a registrar's quote; reserved names say so (edge + frontend)

### Fixed
- **A registry-premium name was shown at the extension's standard price.** `online.store` has no registration and no DNS, so every free signal reads "available" — and a registrar sells it for $6,823.39 the first year, renewing at $27,291.98. We printed $0.98. Premium was guessed from the label's length (5 characters or fewer), and registries price ordinary words of any length as premium: of 15 common-word names we had priced as standard on new gTLDs, 13 were premium ($546–$10,917) and 2 were not for sale at all.
- **Now, outside .com/.net/.org, a price is shown only for a name a registrar has quoted.** Until then the name is available with no price (`priceUnverified` in the pipeline, `price_unverified` in the API, "Checking price…" then a price or "Check price" on the site). The quote gives the standard price, the registrar's premium figure, or a refusal (below).

- **Premium prices of $1,000 or more were silently dropped.** The registrar writes money as strings with a thousands separator (`"6,823.39"`); read with `Number()` that is NaN, so the name came back premium with no figure and the card said "Premium" without a price. Found by the first live run against the registrar's API on 2026-11-21; older than this change and live in production until this ships. `registrarMoney()` now reads quotes, renewals and the price catalog (12 catalog entries were affected, `.inc`'s renewal among them).
- **Standard names on expensive extensions were flagged premium about half the time.** With the registrar's catalog not loaded yet (it takes 9–14 s per isolate), the standard price was unknown and any quote of $50 or more read as premium: in production, 9 of 16 registrar-checked `.ai` names cached at $82.70 — the extension's ordinary price — carried the premium flag, and 19 of 38 `.fm` names at $87.85. Premium is now what the registrar's own `premium` field says; a price adds to that only against a standard price that is actually known (the loaded catalog, else the registrar's row in our price table, which covers the site's extensions).
- **The catalog's first load attempt is no longer cut off at 4 s.** Nothing waits for the catalog, and that attempt timed out every time, costing each cold isolate four more seconds without one.
- **A registrar's "not available" no longer turns a name into "Registered".** The registrar is asked about price; it does not decide availability. When it refuses a name the registry lists as free, the result is uncertain (`uncertain_reason: "not_sold_at_registrar"`) — never available, never priced, never "taken". The refusal is remembered for 24 h as a registrar fact beside the registry's own verdict, and the uncertain answer is derived from it on every read, so the first response for such a name already says so. It is remembered only when the registrar's catalog is loaded and lists the extension; with a cold catalog the answer is uncertain all the same, but nothing is stored and the next request asks again. This also changes the older path for short and typed names, which used to read as taken. An extension the registrar does not sell is not sent to it at all: the name stays available, its price unknown.

### Changed
- **Quotes are asked after the verdict, never inside it.** Measured: one registrar call adds 0.5–0.95 s to a 0.3 s answer. The site's search wave answers at once and a new price lane asks for the waiting names in bulk (one request for the top row, then 25 names per request). The API answers at once and requests the quote after the response; a later call finds it in the cache.
- **A name the registry holds back is labelled "Reserved by the registry"**, not "Registered", and loses the Whois and open-site actions. API: `registry_reserved: true` (with `available: false`).
- **API responses gain `price_unverified` and `registry_reserved`** (additive; OpenAPI 1.2.0). `price_usd` is `null` while `price_unverified` is true.
- **`CACHE_VERSION` 5 → 6**, so rows cached with an unquoted standard price — and the false premium flags above — are ignored and overwritten, not served (pinned by a test).

### What this costs, stated plainly
- **Prices now appear a moment after the cards**, and the API's first answer for a name outside .com/.net/.org usually has no price. That is the trade: no number instead of a wrong one.
- **The registrar's bulk allowance is 200 domains a minute per account** — about four full searches of fresh names. Past it, cards say "Check price". Quoted answers are cached (6 h standard, 24 h premium) and shared.
- **Through `api.digmyname.com` a price-less answer is held by the edge cache for 60 s** like any other 200, so the price shows up on a call made after that. The Worker lives outside this repo and was not changed.
- **The site comes first for quotes.** The API may use 30 % of the registrar's per-minute allowance at most and never what the site has taken, and it stops when the registrar says 429 (each 429 is logged as one error line, `{"src":"porkbun","status":429,"retryAfter":…}`). The ledger is per isolate, so this caps each API isolate rather than the API as a whole.
- **MCP 1.2.13 (in the repo, not published):** an unconfirmed price prints "price not confirmed (may be premium) — check at registrar" instead of no line; a reserved name prints "RESERVED BY THE REGISTRY"; a response still waiting for its price is not held in the MCP's 30-second cache.

### Tests
- Live again after the premium rule changed, with the catalog forced cold: four free short `.ai` names came back standard at $82.70 (`premium: false`), with and without the registrar's row in our price table; `qzv.tech` ($273.44) and `qz.tech` ($2,729.67) premium, as the registrar flags them. No free `.ai` name the registrar calls premium was found among the six free ones tried.
- Live, with a real registrar key (local pipeline, real registries, 2026-11-21): one bulk call for three names returned `online.store` $6,823.39 (renews $27,291.98), `garden.space` $2,729.67 (renews $10,917.11) and a fresh `.tech` name at the standard $6.99; `garden.tech` reserved, a fresh `.aero` name (an extension the registrar does not sell) available with no price and never sent to it, `example.com` taken. A refusal and a 429 were not met live.
- Pipeline: a waiting name is never priced, with or without a registrar; the follow-up quotes four names in one call (standard / premium with the 2026-11-21 figures / refused / no answer); a refusal is uncertain for plain, short and typed names alike, is cached only as a registrar fact, and the next request reads uncertain at once with no second call; an extension the registrar does not sell is never sent to it; the API path stores the quote for the next call; the allowance is split 70/30 (pure tests plus a mocked limiter driving the pipeline, including a 429); the reserved flag reaches the cache row. Site: card facts, both card layouts, and the price lane driving the real search component.

## 2026-11-21 — The edge cache prewarm is switched off (database cron, no code)

### Changed
- **`edge-cache-prewarm` is disabled** since 2026-11-21 10:47 UTC: `select cron.alter_job(15, active := false);` (`jobid = 15`). Disabled, not deleted. **Rollback:** `select cron.alter_job(15, active := true);`. The keep-warm ping (`public-api-keepwarm`) is untouched.

### Why
- **0 cache hits in 50,371 requests** over 2026-11-14 → 2026-11-21. Edge entries live 60 s (the Workers Cache API ignores `stale-while-revalidate`) and the job ran every 300 s, so every run went to the origin: 7,200 Worker invocations, 7,200 edge-function invocations and 7,200 quota writes a day — 40 % of the Worker's traffic.
- **It warmed only DUB**, where 3 other requests arrived that week; the Cache API is local to a data center.
- **Its bursts coincided with keep-warm timeouts** (35 of 66 pings on the 5-minute mark, against 3 of 263 off it).

### Checked after
- 31 minutes later: no `pg_net` requests at the edge, no cache lookups at DUB, no runs in `cron.job_run_details`.
- Keep-warm timeouts did **not** return to the ~1 % baseline in the first 48 minutes: 3 of 10 on the 5-minute mark, 1 of 38 off it. Lower than before on a small sample; the prewarm was not the only thing slowing `/ping` on round minutes. Still open.

Full measurements: `docs/perf-cache-audit-2026-11.md`.

## 2026-11-21 — A name the registry reserves is not a free name (edge + frontend)

### Fixed
- **A registry-reserved name was reported available.** `garden.tech` has no registration and no DNS, so the registry's RDAP answers 404 — and says in the body "This name is not available for registration: Domain name is registry reserved". The pipeline discarded the body of every 404 and read it as "not registered", so the API and the site showed the name available at the extension's standard price ($6.99). The 404's own error description is now read (`interpretRdap404`, `_shared/availability-rules.ts`): "reserved" is a taken name; "not available / cannot be registered" for another stated reason is an honest uncertain; everything else is the ordinary "not registered", as before.
- **The browser lane applies the same reading** (`src/lib/browserLane.ts`): such a 404 no longer flips a card to a provisional "available". It stays unknown until the edge answers; the browser still calls a name taken only on a registration or DNS records.

### Changed
- **`CACHE_VERSION` 4 → 5**, so rows cached as available under the old reading (6 h) are re-resolved instead of served.

### Scope, stated plainly
- Seen on one registry, Radix (.tech, .store, .site, .online, .space and six more TLDs). Other registries were checked for their plain 404s only; Google Registry gives a reserved name and a random name the same answer, so reserved names there are not caught by this.
- This does not fix premium pricing. A registry-premium name (`online.store`: $6,823 for the first year at a registrar) still answers a plain 404 and still gets the extension's standard price unless its label is short enough to be checked. Written up in `docs/perf-cache-audit-2026-11.md` §8.

### Tests
- Regression in both runners with the registry's own bodies: `garden.tech` (reserved) is never available, a plain unregistered name in the same TLD still is, and a "not available" for an unrecognised reason is uncertain (`_shared/pipeline_test.ts`, `src/test/browser-lane.test.ts`, `src/test/availability-rules.test.ts`). The pipeline test fails on the previous code.

## 2026-10-11 — The daily quota counts the visitor, not the edge (edge + Worker + migration)

### Fixed
- **The public API through `api.digmyname.com` answered `429 daily_quota` to everyone for most of every day from 2026-10-05 to 2026-10-11.** The edge Worker forwarded none of the visitor's headers, so the origin saw one caller — the Worker — for every request, and the "5,000 domains per UTC day per IP" quota was one allowance for the whole edge. Our own cache prewarm asks for 7,200 a day on its own. The cap tripped every morning UTC and held until midnight; the MCP package and the live benchmark went with it. The website's search calls the origin directly and was not affected.
- **Callers behind the edge are now charged to their own address.** The Worker vouches for the visitor's address with a shared key; the origin believes it only when the key checks out, and ignores a claimed address that arrives without it (`_shared/trusted-caller.ts`). The keys are not in the repository — only their SHA-256 digests are.
- **The cache prewarm is counted in its own row (`internal`) and never capped**, identified by a key it reads from the database vault at run time (migration `20261011120000_prewarm_internal_key.sql`).
- **`Retry-After` reaches API users.** The Worker dropped every origin header, including the one the quota refusal documents.

### Changed
- **An IPv6 caller is counted per /64**, the block one subscriber holds, instead of per address.
- **The monitor says which 429.** A failed reference-name check now reports the API's error code (`HTTP 429 (daily_quota)`), and the price-freshness and cron-heartbeat checks read the project's public URL and anon key from the tracked `.env` when the repo secrets are unset — until now they had been skipped on every scheduled run.

### Why it took six days
- The monitor opened an issue every day and it read "HTTP 429" on six lines. The quota's own refusal body named the cause; the monitor did not read it. The Worker's code lived only in the Cloudflare dashboard, so nothing in this repository showed that it sent the origin no client address.

## 2026-10-05 — A daily quota on the public API (edge + migration)

### Added
- **5,000 domains per UTC day per IP on the public API**, counted in Postgres (`api_quota_daily` + the atomic `api_quota_add` RPC, `_shared/api-quota.ts`) so the limit survives the isolate the request ran in. Past the cap: `429 daily_quota` with the ceiling, `resets: "00:00 UTC"` and where to ask for more. Tunable without a deploy through `API_DAILY_DOMAIN_CAP` (`off` = no ceiling). Counts only — the caller key is a day-rotating salted hash, never an address, a domain or a query. Fails open: an unreachable counter serves the request.
- **Nightly retention for the new table** (03:37 UTC, 30 days), writing the same `cron_heartbeats` row as the other cleanups.

### Why
- On 2026-10-04 a script enumerated the keyless API: 84,425 fresh names cached in one day (21,347 four-letter `.ca` labels), 42,527 more by 08:00 the next morning, against ~10 human visitors a day. It exhausted the account's free 100,000 Workers requests/day in front of `api.digmyname.com`, which took the API and its edge cache down for everyone. The paid signal cost nothing — its cap is 0 — but nothing limited volume: the old per-minute limiter lives in isolate memory and Supabase almost never reuses an isolate.

## 2026-09-16 — .shop leaves the default grid (frontend + edge)

### Changed
- **The default search is 51 extensions; `.shop` is no longer one of them.** Its registry answers 429 after 3-4 requests from one IP, so most fresh `.shop` names could not be verified without buying a paid third-signal call — and `rdap.org` redirects to the same host while GMO retired port-43 WHOIS in May. Same call as `.gg`/`.so` in August, different reason.
- **A typed `.shop` name still gets a card**, unlike `.gg`/`.so`: *Couldn't verify — this registry limits our checks. Check the name at a registrar.* No Retry button (it would hit the same wall), no paid call. New `uncertainReason: "registry_throttled"`, carried through the API, set whenever a registry answers 429/503 rather than about the name.
- **`/tld/shop` stays as a price page** and now states the real reason instead of `.gg`/`.so`'s "no RDAP server in IANA's bootstrap", which was false for `.shop`. It already hid the "Check a .shop name" form and is `noindex`; the sitemap drops it.

## 2026-09-16 — The paid signal stops being the answer (edge + migration)

### Added
- **WHOIS on TCP 43 as the free registry authority for `.co`, `.me` and `.io`** (`_shared/whois.ts`). Those three zones have no registry RDAP we can use and were 65 % of every paid third-signal call; their registries answer plain port-43 WHOIS in 250-470 ms. Same evidence bar as the RDAP path: "no registration" is believed only alongside DNS NXDOMAIN, a record alone is enough for TAKEN, and a blocked port / rate limit / retired service / unparsable answer all read as `unknown` and fall through to today's honest uncertain. Parser pinned against real registry answers.
- **Back-off for a registry that is rate-limiting us.** `rdap.gmoregistry.net` (.shop) answers 429 in ~90 ms after 3-4 requests from one IP and recovers after ~5 s of quiet — which is why 82 % of `.shop` verdicts fell through to the paid signal. A 429/503 is now told apart from "no answer about this name": the host is backed off for 5 s so the window can close, and the name gets one retry when the caller's budget allows.

### Changed
- **The name the visitor typed is verified by Porkbun, not by the metered signal.** Porkbun's live spec allows 10 single checks / 10 s and a bulk endpoint of 25 domains per call against 200 domains / 60 s — the code was holding a decade-old 1-per-10-s limit and checking exactly one name per request. It now asks in bulk for the typed name plus every premium suspect on screen, so a registry-premium name gets its real first-year AND renewal price for free, and `verifyPremium` no longer escalates at all (it still bypasses both caches, so the answer stays fresh).
- **`edge-cache-prewarm` stops buying its own warm cache.** `shop.store` and `new.tech` were short available names: premium suspects, one paid call each per cache expiry. Replaced with registered 6+ character names (migration `20260916170000_prewarm_no_paid_signal.sql`).
- `FASTLY_DAILY_CAP` defaults to **0**: with WHOIS and Porkbun answering everything the paid signal used to, the default is to spend nothing. The token stays as a fuse — set `FASTLY_DAILY_CAP=300` in the edge environment to arm it again, no deploy. Refused calls are counted in `fastly_spend_daily.blocked`, so we can see what a zero-spend day would have bought.

### Added (rule)
- **Our own runs never spend money.** Benchmarks, the monitor, scripts and tests may only probe fresh 6+ character labels, off the brand list, in zones whose registry answers us. Pinned by `_shared/our-runs-are-free_test.ts`, which reads the actual scripts. August's $45.05 invoice was almost entirely our own QA and benchmark traffic — at ~10 visitors/day, visitors were a rounding error.

## 2026-09-16 — Launch-day spend brakes on the paid third signal (edge + migration)

### Added
- **A daily cap on paid third-signal calls.** `FASTLY_DAILY_CAP` (default 300 — Fastly's free 10,000/month is 333/day; `off` = no ceiling, `0` = spend nothing) bounds Fastly Domain Research requests per UTC day. Past the ceiling the refused names fall through to the pipeline's existing no-verdict branches — a premium suspect keeps `available:true` with `premiumUnverified` (card: premium mark + *Check price*, never a $ figure), brand-blocked names and `.co`/`.me` stay *Couldn't verify*. Nothing is shown available on weaker evidence, and a partially-spent budget still pays for as many names as it can.
- **A real kill switch for the whole paid signal.** `THIRD_SIGNAL=off` now disables every escalation reason from the edge's environment; it used to be a hardcoded constant that needed a deploy. `HEADLINE_PREMIUM_CHECK=off` (the per-search verify) is unchanged, now covered by tests. A Supabase secret change applies to the next invocation with no deploy — which matters in a project where only a Lovable build ships an edge function.
- **Spend accounting:** `public.fastly_spend_daily` (migration `20260916160000_fastly_spend_daily.sql`) — one row per UTC day with `calls`, the `co_me`/`premium`/`brand`/`other` split already computed for the `fastly-escalate` log line, and `blocked`. Counts only: no domain, no IP, no session; service_role only. Written through the atomic `fastly_spend_add()`. Only calls actually sent are charged — the circuit breaker and the deadline skip most of a batch when Fastly is down.

### Changed
- The counter read happens only on a batch that already reached pass 2, so a search that escalates nothing pays no extra DB round trip. If the counter cannot be read the pipeline fails **closed** (the moment we cannot count is the moment we cannot afford to spend); the one exception is "table/function not deployed yet", which fails open with a warning so a build-ordering gap cannot silently switch the third signal off for everyone.

## 2026-09-15 — Light theme: glass filter bar, visible search field, hero title on short screens (frontend)

### Changed
- **Filter bar and its popovers are real glass in the light theme.** They were solid white with no backdrop blur (the blur existed only in dark). Now 35% white (popovers 60% for text), `blur(24px) saturate(1.8)` so the colour of the cards underneath shows through as soft light, a 7% dark hairline and a white inner top highlight. The coloured glow behind the bar is dark-theme only (through light glass it smeared). Dark theme unchanged.
- **Search field in the light theme** gets a light grey fill (`black/4%`, border `black/8%`) instead of `white/25%`, which disappeared on the light hero. Same change in the pre-hydration shell in `index.html`.
- **Hero title** on screens 640 px and wider scales with the smaller of `7vw` and `8vh` (`sm:text-[clamp(2.25rem,min(7vw,8vh),5.7rem)]`): 61 px on 1024×768 (was 91), 51 px on 1000×640, 72 px on 1440×900, 86 px on 1920×1080. Phones keep `10.5vw` (41 px on a 390 px screen). Mirrored in `index.html`.
- **Search placeholder** in the light theme is lighter (`foreground` at 35% instead of `muted-foreground`), so it reads as a hint on the grey field; dark theme unchanged. Mirrored in `index.html`.
- **Hero chip** ("First answer under 0.5 s") in the light theme: a mint-tinted badge (7% mint fill, 45% mint border, dark mint text; with a 10% fill and a 30% border the 1px edge melted into the fill and read as blurry — measured at DPR 2 the edge is exactly 2 device pixels either way, so it was contrast, not sub-pixel placement) instead of a grey foreground tint that read as mud; a frosted-white version was tried first and vanished on the pale hero. Dark theme unchanged.

## 2026-09-15 — Honest buy-link copy, retention, CTR impressions, /contact (frontend + migration)

### Fixed
- Every public surface said buy links "may earn us a commission". No buy link carries an affiliate tag and no price row has an affiliate URL, so the search disclosure, footer, How it works, Terms, the prerendered crawler text, llms.txt, llms-full.txt and ai-plugin.json now say what is true: buy links go straight to the registrar with no affiliate tag. A test fails if "commission" comes back.
- /terms: prices are described as coming from registrars' catalogs and pages and third-party price listings (not registrar catalogs alone); "three signals" became "up to three", with when the paid third one runs; the API limit is stated as the fair-use allowance rather than a hard guarantee (the per-isolate limiter rarely bites).

### Added
- **Retention jobs** (pg_cron, migration `20260916090000`): expired `domain_cache` rows are deleted daily (the pipeline never reads them; TTLs unchanged), and `site_events` rows older than 13 months. /privacy states both periods.
- **CTR impressions:** one `results_shown` event per settled search lists the extensions of the Available cards and the registrar each Buy button goes to (no name, no query). `analytics.buy_ctr_by_registrar_tld` (+ per-registrar and per-TLD rollups) divides buy clicks by impressions.
- **/mcp tracking moved to `site_events`:** `mcp_page_view` (referring site as a category from a fixed list, never the URL), `mcp_click`, `mcp_copy`, `waitlist_signup`. `trackMcpEvent` is gone and the old `mcp_events` table is dropped (migration `20260916100000`, rows exported privately first).
- **/contact:** email, what to include when reporting a wrong status or price, the public issue trackers. `/imprint` redirects there until legal details are published (SPA redirect plus a prerendered redirect page). Footer and sitemap link it.

## 2026-09-12 — The typed name gets its real price (frontend + edge: check-domains)

### Fixed
- A registry-premium name the base pass could not recognise (`reputation.dev`: ten letters, no dictionary hit) shipped with the TLD's standard price ($8.48) while the registry sells it for $164.57. RDAP and DNS only say "registerable"; the third signal is the one that sees `premium`, and it ran only for short / dictionary suspects.

### Changed
- **Headline premium verification.** After the authoritative wave settles and the visitor is still on the query (800 ms), the card they typed gets one verifying request: `check-domains` with `verifyPremium: true`. For that name the cache is bypassed and pass 2 always runs when pass 1 says available; Fastly's `premium` status flips the card to *Premium*, and Porkbun's `checkDomain` — preferring that name — attaches the registrar-confirmed price when its rate gate allows, else the card says *Premium · check price*. Skipped for taken, uncertain, already-flagged and short (already-escalated) names; never per keystroke; site only (API and MCP unchanged). Kill switch: `HEADLINE_PREMIUM_CHECK=off` on the edge. Cost: at most one third-signal call per settled search, and a verified verdict is cached for 24 h for everyone.
- Cards show a registrar-confirmed premium price (`$174.10 /year · Premium`) instead of the bare word, attributed to Porkbun (the registrar that confirmed it) with the buy link pointing there; the cheapest standard-price registrar's promo and privacy badges do not apply to a premium name.
- The verify request follows the headline's own authoritative answer plus 800 ms, not the whole wave (a .co/.me batch can take seconds, and the first cut waited for it).
- Tests: pipeline (the flag forces Fastly and takes Porkbun's price; without it a plain name is never escalated), search lanes (one verify request after the wave; none for suspects or taken names), card facts (premium price only on a premium verdict).

## 2026-09-11 — The shared cache is read alongside the probes (edge: check-domains, public-api)

### Changed
- `checkDomains` no longer waits for the `domain_cache` round trip before asking the registries. The probes for every name the in-isolate cache missed start at once and the DB is read alongside them; a valid cached row still wins for its name (it may carry pass-2 enrichment a raw probe lacks) and never goes on to the third signal or the cache write. Base verdicts still publish the moment they land, unless the cache has already answered for that name. Cache rules, TTLs and the cache-version guard are unchanged; the cost is one extra registry/DoH probe for a name that turns out to be cached. Covered by a pipeline test with a gated DB stub. The round trip was measured in August at 10–30 ms in-region and 100+ ms from another region; a quick before/after from the EU on the live function (10 fresh .com names each, too small to be more than a hint) went from p50 555 ms to 456 ms, with the p90 dominated by the usual cold-isolate outliers either way.

## 2026-09-11 — /speed claim panel (frontend)

### Changed
- "Beat our number, take the crown" is now a full accent panel in the site's own language (`SpeedClaim`): dark glass with the aurora glowing behind it and a luminous top edge, an eyebrow, a two-line headline with the gradient on "take the crown", the two CTAs (gradient "Run the timer", ghost-mint "How we measure" that scrolls to the methodology), and the measured number as the visual on the right — `<0.5 s` in the mono face with the four facts under it (386 ms US, 485 ms EU, 300/300 under a second, Sept 2026, 150 + 150 fresh browsers). Two columns on desktop, stacked on phones. References: dark developer-tool accent sections (Gladia, Resend, Apple TV promo band) via Refero.
- The trophy icon is gone (the number is the visual), and with it the hand-drawn SVG, its shimmer CSS and the short-lived gradient `tone` of `CalloutBlock`.
- The panel now says what the challenge is: a rules strip with **What counts** (a public lookup measured the same way — fresh browser, unseen name, last keystroke to first visible verdict, ≥ 100 visits, p95), **How to take part** (a prefilled GitHub issue or hello@digmyname.com; we re-run and publish either way) and **The evidence** (raw per-visit results under `docs/bench/`, the benchmark script, the US runs in GitHub Actions). The raw results and summaries of the 10 September runs are committed under `docs/bench/2026-09-10/` with a README on reproducing them.
- Owner feedback applied: the `<0.5 s` figure is plain foreground, not gradient; the panel has no glow (glass, thin border, luminous hairline only); gradient buttons use a white label in the light theme (the light-theme stops are deep) and keep the dark ink in the dark theme.
- **Buttons are the design system's, not the call site's.** `Button` now carries weight (medium, no more bold labels) and type size per size (`sm`/`default` 14 px, `lg` 16 px) alongside height and padding; the `.btn-gradient` CSS no longer forces its own weight. Call sites on /speed, /how-it-works, /mcp, /api and the 404 page that restated height, padding, text size or `btn-gradient` by hand use `size` / `variant` instead.
- The challenge rules moved out of the panel into a regular section, "How the challenge works", built from the page's own `FeatureCard` (01 What counts · 02 How to take part · 03 The evidence) with shorter copy; the facts card lost its third-line hints and mixed sizes (label + one mono value per fact). The email address is gone from the page: submissions go to a GitHub issue, and a public thread link slots in as soon as it exists.

## 2026-09-11 — Latency copy states what was measured (frontend, MCP package copy)

### Changed
- The home-page chip reads **"First answer under 0.5 s · p95"** (was "~170 ms"), per the owner's decision after the cold-visitor benchmark (US p95 386 ms, EU p95 485 ms, 150 fresh browsers each).
- /speed: the three stats, the four pipeline cards and the reference chart now describe the current pipeline (browser registry lane → authoritative edge pass → API edge cache) with the benchmark numbers: first answer p95 US 386 / EU 485 ms, raw Verisign RDAP floor 107 ms (US median), full check per card median US 472 / EU 358 ms, API repeat-within-60 s ~110 ms. The lede says the quoted number is a 95th percentile of 300 cold visits, not a best run.
- /api and /mcp, the /mcp meta description and JSON-LD, the how-it-works FAQ, the home JSON-LD, `llms.txt` and the README no longer say "~170 ms typical" or "~70 ms cached": the API's first-time check is "about half a second, under 0.9 s at p95" (measured US p50 536 / p95 868, EU p50 382 / p95 515) and a repeat within 60 s "about 0.1 s" (edge-cache hits measured 91–169 ms).
- MCP package (`mcp/`): README and description carry the same figures; version 1.2.10 → 1.2.11 for the owner's next npm publish (the site badge reads the published version from npm, so nothing shows 1.2.11 until then).

## 2026-09-10 — Cold-visitor benchmark, US and EU (frontend)

### Added
- `scripts/bench/first-answer.mjs` + the manual `bench-first-answer` workflow: every visitor is a fresh browser context that loads the home page, pauses, types a name nobody has checked and stops when the on-page stopwatch stops. Reports p50/p90/p95 overall, per lane and per TLD, plus raw registry / DoH / public-API probes from the same machine.
- First run, 150 cold visitors each, half typing a bare word and half a name with a TLD (including .co/.me): **US (Dallas) p50 227 ms, p95 386 ms, max 423 ms; EU (Vienna) p50 307 ms, p95 485 ms, max 765 ms; 300/300 under one second.** The edge alone (public API `/check`, fresh .com) was p50 536 / p95 868 ms from the US and p50 382 / p95 515 ms from the EU.

### Fixed
- A typed TLD outside the top-ten list (".tech", ".store", …) is now the headline card: it goes solo to the server lane and the browser lane at +80 ms instead of sitting in a batch of eight while the .com card answers first (the benchmark showed its own verdict landing 480–640 ms later).

## 2026-09-10 — The registry answers the visitor directly (frontend)

### Changed
- **Browser lane.** For the popular extensions the visitor's browser now asks the registry's public RDAP server and Cloudflare / Google DNS-over-HTTPS itself (`src/lib/browserLane.ts`), over connections opened with `preconnect` while the name is still being typed. It runs the same two base signals the edge checks first, under the same rules: *taken* on RDAP 200 or DNS records, *available* only on RDAP 404 + NXDOMAIN and never for a premium-suspect (1–5 char) or brand-blocked label, anything else changes nothing. The verdict is provisional: the authoritative edge answer still runs for every card, overwrites the browser's, and is the only thing the session cache keeps. Registries with CORS verified on 2026-09-10: Verisign (.com .net), PIR (.org), Identity Digital (.io .ai …), Google Registry (.app .dev), CentralNic (.xyz …), Radix (.tech …); .co/.me have no public RDAP and stay with the server. A test pins every browser-lane base to the edge pipeline's `FAST_RDAP` table.
- The headline card is asked at +80 ms with the fast lane (also for short labels, where the server lane waits: the browser can show *taken* at once and never *available*); the other popular TLDs with the authoritative wave, one registry query each.
- **Stopwatch honesty fix (fast lane).** Whether a DNS pre-check actually flipped a card was decided by a flag set inside React's state updater but read outside it; React only runs the updater eagerly when nothing else is pending, so the clock sometimes kept running past the first visible answer and reported a later, worse time. Both lanes now stop the clock from inside the updater.
- /privacy says that for the popular extensions the browser talks to the registry and the DoH resolvers directly, so they see the visitor's IP address with the name.

## 2026-09-10 — One price source instead of five scrapers (edge: fetch-registrar-prices)

### Changed
- **tld-list.com's API is the primary price source.** One `extension/get` call returns every tracked registrar × TLD (Porkbun, Namecheap, GoDaddy, Cloudflare, OVHcloud, Spaceship) with promo codes, special terms and ICANN fees; a run that gets an answer skips every scraper and spends no Firecrawl credit. The parser (`parseTldListExtensions`) keeps the stored numbers comparable with the registrars' own pages: a promo that needs a multi-year term is not recorded as the first-year price, an ICANN fee tld-list folded into the final price is taken back out into `icann_fee`, and `promo_code` / `whois_privacy` are now written by the refresh. Fixture from the documented response shape, 5 new Deno tests.
- The API needs a subscription keypair (`TLDLIST_API_PUBLIC` / `TLDLIST_API_PRIVATE` edge secrets). Until they exist the previous scrapers run unchanged; naming a scraper in `sources` runs it even when tld-list answered. tld-list's pages are not scraped: they sit behind a bot challenge and its terms forbid it.
- Fallback scrapers now share one Firecrawl pacer (strictly sequential, ≥ 6.5 s apart, 16 registrar pages per run) after a full run hit the plan's 10 req/min and 2-browser limits (429/408). OVHcloud is plain-fetch only, GoDaddy's long tail rotates over four weekly runs, quarantine is 30 days (must exceed the slowest rotation).

## 2026-09-10 — Registrar price coverage (edge: fetch-registrar-prices)

### Changed
- The weekly price refresh reads three registrars' **own pages** in addition to tldspy: Namecheap's full TLD list (one server-rendered table), OVHcloud's per-TLD pages (the embedded `tldPrices` blob) and GoDaddy's per-TLD pages ("Starting at <s>regular</s> promo /1st yr"; a promo that needs a multi-year term is not recorded as the first-year price). tldspy's per-registrar pages only ever listed ~17 core TLDs per registrar, which is why 35 of 53 extensions had Porkbun-only prices; its per-TLD pages are members-only, so they cannot fill the gap.
- Porkbun's public catalog is now written for every tracked TLD, not only as a gap-fill.
- Direct fetch first, Firecrawl raw-HTML fallback second (capped at 24 fallbacks per run) so a bot wall on one registrar costs credits but not coverage.
- `{ "dryRun": true, "tlds": [...], "sources": [...] }` in the request body reports what every source would write — per-source fetched/parsed counts, samples and errors — without touching the table.
- Parsers live in `parsers.ts` with fixtures captured from the real pages (`fixtures/`) and Deno tests (`parsers_test.ts`).

## 2026-09-10 — Usable before JavaScript, faster first answer (frontend)

### Changed
- **The home page is usable before React loads.** `index.html` now carries the real hero and a real search input (same classes React renders, theme class set by an inline script before first paint). On a phone the field is focusable the moment CSS lands instead of after ~180 KB of JS; anything typed before mount is picked up by React, and Enter before mount submits to `/?q=…`. Prerendered deep routes get a plain spinner instead of the home hero (`src/seo/prerender.ts`).
- **The headline domain (typed TLD, else `.com`) is checked authoritatively with the fast lane at +80 ms** instead of waiting for the 250 ms authoritative debounce — unless its label is 1–5 characters, which the pipeline treats as a premium suspect (a per-keystroke check would buy a paid third-signal call). `src/lib/searchLanes.ts`, covered by a fake-timer test that drives the real component.
- **The live stopwatch no longer re-renders the results list every frame.** Its digits are written straight into a text node from `requestAnimationFrame` (`LiveStopwatch`); the list re-renders only when the first answer lands.
- `DomainCard` is memoised and takes the cheapest-registrar row, favourite state and the sign-in handler as props; the list reads auth, favourites and the price table once instead of 53 cards × 3 store subscriptions each, and mounts one sign-in dialog instead of one per card.
- The floating filter bar switches to the button + drawer below 1024 px (was 768), so tablets and large phones in landscape don't get a 620 px bar crowding the edge; the drawer has a proper `DrawerTitle`.

## 2026-09-10 — Site audit fixes (frontend)

Everything from the full-site audit except the latency claims (~170 ms / ~70 ms copy and the /speed methodology), which stay as they are pending the owner's decision.

### Fixed
- **Web fonts now load.** The Google Fonts `@import` sat after the `@tailwind` directives and PostCSS dropped it silently, so the site had always rendered in system-ui. Sora, Manrope and Geist Mono are now self-hosted variable woff2 (latin subset, 81 KB total, `font-display: swap`, display faces preloaded).
- **Price / Features / Status filters on the home page now filter.** They were local state in the bar and never reached the results. Semantics in `src/lib/resultFilters.ts`; "features" are backed by the registrar table (WHOIS privacy, promo code, no renewal trap, standard price) instead of the old static "Free SSL / Trending" labels.
- **TLD picker prices are live.** The static seed prices in `TLD_LIST` (e.g. `.com $10.99` while /pricing showed $5.19) are gone; the picker reads the same registrar table the cards and /pricing use. `TLD_LIST` now carries only the extension.
- **Social cards and no-JS crawlers see the right page.** Every route (and alias) is prerendered at build time with its own title, description, canonical and `og:url` (`scripts/prerender-plugin.ts` from the shared route table `src/seo/routes.ts`; the sitemap comes from the same table). Deep links no longer show the home page's card, and static files on deep paths skip the host's SPA-fallback rewrite.
- **Reference chart on /speed** derives bar lengths from the milliseconds (fastest = 100 %) instead of hand-typed values, and renders its final numbers at rest instead of counting up from zero.
- **404** is a real page again: `noindex`, header navigation, one primary action, and a lighter scene (36 stars, 48 px blur).
- **Contrast:** `--muted-foreground` lifted to 5.5:1 on dark cards (was 4.3:1 on 100+ nodes of /pricing) and 4.7:1 on white; Spaceship's brand colour to 6.0:1 on dark.
- **Accessibility:** current page marked with `aria-current` in both navigations; theme toggle and sign-in button have explicit names; every filter control is a real button/checkbox with a label.
- **Numbers that disagreed across surfaces:** `ai-plugin.json` said 10 requests/min (it is 60); /mcp said 12 default TLDs (the API defaults to 11); the footer said "four verification sources" (three availability signals — pricing is separate, and /how-it-works now says so instead of listing Porkbun as a fourth signal); the "200M+ users" badge on the Custom GPT card is gone; "No other major domain search tool does this" became "None of the tools we tested does this"; the invented "100 % honest uncertainty / 0 % hidden markup" stats are real counts now.

### Added
- `/privacy` and `/terms` (linked from the footer, the API page and `ai-plugin.json`'s `legal_info_url`; JSON-LD `termsOfService` points at `/terms`). Affiliate disclosure now sits under the search results, next to the buy buttons.
- Build-time route prerender + per-route crawler summaries; `src/seo/RouteHead.tsx` renders the same tag set at runtime so Helmet adopts the static tags instead of duplicating them.
- /pricing: extensions tracked at a single registrar are grouped separately ("one price is not a comparison"), the detailed tables are collapsed by default (the page was 5 857 DOM nodes and 20 759 px tall), and the header counts say how many extensions are actually compared.
- Tests for the route table, prerender, filters, card facts, pricing helpers, chart scale, header/404 behaviour (`src/test/*`).

### Changed
- Bundle: syntax highlighting uses `PrismLight` with four registered grammars instead of the full Prism build (−≈230 KB gzip on /mcp and /api); the Lottie trophy is an inline SVG (−≈85 KB gzip on /speed, no `eval`); Sonner removed (one toast system); the filter bar loads lazily; React/Radix/supabase-js split into long-lived vendor chunks.
- Hero background pauses (rAF and CSS animations) while scrolled out of view and stops interpolating once the parallax has settled; phones get two blobs at 48 px blur instead of four at 120 px.
- Footer directory badges: one request per badge (theme-matched), explicit dimensions, lazy; the three static shields.io badges on /mcp are local markup.
- `index.html`: one application entity (the `WebApplication` block duplicated the page-level `SoftwareApplication`), no dead `SearchAction` (Google retired the sitelinks search box and robots.txt disallows `/?q=`), preconnect to the Supabase host, light-theme ground painted before React mounts.
- Router future flags (`v7_startTransition`, `v7_relativeSplatPath`) enabled; the AI-toggle easing is a named Tailwind curve (the arbitrary class was ambiguous and dropped).

## 2026-08-03 — MCP server v1.0.0 + Public API v1.1.0

### Added
- **`domain-check-skills-mcp@1.0.0`** published to npm — official MCP server with three tools (`check_domain`, `search_domains`, `compare_registrars`), MIT licensed, Node.js 18+.
- `/mcp` landing page with one-line Claude Code install, config snippets, JSON-LD `SoftwareApplication` schema, npm badges and OG/Twitter meta.
- Public API returns `buy_url` and `register_url` per result, with `utm_source=mcp` attribution.
- `three_year_total_usd` added to registrar results.
- 404 page with CSS/SVG cosmic animation.

### Changed
- Public API rate limit raised from 10 to 60 requests / minute / IP.
- `llms.txt` and `llms-full.txt` document the MCP server, new API fields and the new rate limit.
- Sitemap includes `/mcp`, `/pricing`, `/how-it-works`.
- Design system: Geist Sans/Mono, unified heading scale across pages, `--radius: 1rem` Apple-style corners, responsive container 968px → 1320px, breakpoints `xs` (390px) → `5xl` (3840px).

### Fixed
- OpenAPI docs URL in the public API response.

## 2026-05-15 — Domain verification accuracy overhaul

### Fixed
- **Critical**: API errors no longer falsely report domains as `available:true`. All failure modes now return `available:false + uncertain:true`.
- GoDaddy `definitive` flag is now respected — non-definitive answers are treated as uncertain instead of trusted.
- Premium threshold lowered from $200 to $50 (real GoDaddy aftermarket pricing).

### Added
- Cloudflare DoH for DNS resolution (replaces `Deno.resolveDns`, 2s timeout, no hangs on cold TLDs).
- Premium heuristic: short SLDs (≤4 chars) on `.com/.io/.ai/.co/.app/.dev/.net/.org` flagged as `likelyPremium`.
- Tiered cache TTL: 24h for `godaddy_definitive`, 6h for RDAP, 30m for DNS-only, 0 for uncertain.
- "Likely premium" amber badge on `DomainCard` (cards + compact views).
- Telemetry log line `check-domains via={...} n=N` for source distribution.
- Deno test suite for trust hierarchy (`index_test.ts`, 4 tests).

### Changed
- GoDaddy lookups now run with shared `pMap(limit=10)` instead of sequential 10-chunks.
- All three sources (GoDaddy, DNS, RDAP) fly in parallel per domain via `Promise.all`.
- `DomainCheckResult` extended with `uncertain` and `likelyPremium` fields, threaded through to UI.

## Earlier
- SEO: og:image, FAQ, llms-full.txt, sitemap, GSC verification.
- Auth: Email + Google + Apple via Supabase.
- Pricing: 7 registrars × 52 TLDs scraped weekly via Firecrawl.
