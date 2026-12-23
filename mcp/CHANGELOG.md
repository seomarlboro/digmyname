# Changelog

All notable changes to `domain-check-skills-mcp`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.1] — 2026-12-23

### Fixed
- **A slow first answer is asked for again instead of reported as a failure.** One attempt still waits 1.7 s, but the limit for all attempts was 1.7 s too, so a timeout was never retried. It is 3.5 s now: one more attempt, which usually finds the answer ready.

## [1.3.0] — 2026-12-23

### Fixed
- **A burst of checks no longer fails.** More than 10 requests in 10 seconds from one address are refused in front of the API; the client retried after 0.3 s, was refused again and reported a "60 req/min" limit it had not hit. Requests are now spaced (8 per 10 seconds), a refusal is waited out for as long as `Retry-After` asks, and a queue longer than 45 s is refused at once with advice instead of hanging.
- `search_domains` with more than 12 extensions checked the first 12 and said nothing. A longer list (up to 60) is now split into several requests, and anything not checked is named.
- "$4.18/yr" was the first-year price. The answer now says `$4.18 first year with code COM67, then $6.73/yr` (the renewal and the code appear once the API sends them).
- A bare word in `check_domain` gets an explanation instead of an API error; international names (`münchen.de`) are converted; spaces in a `search_domains` query are removed; extensions may be written with dots or separated by spaces.
- Names registered before 1991 show their year.

### Changed
- `UNKNOWN` says why: the registry is refusing queries, the check ran out of time, the name matches a protected brand, or a registrar will not sell it.
- `compare_registrars` prints the promo code a first-year price depends on, the transfer price, how many times the renewal exceeds the first year, the date a price was checked, and the cheapest registrar over three years.
- Tools carry titles and read-only annotations, so a client can run them without asking each time; the server sends short usage instructions.
- Identical calls made at the same moment share one request.
- Current `@modelcontextprotocol/sdk` and `zod`; the previous lockfile had known vulnerabilities.

## [1.2.13] — 2026-11-21

_Not published to npm on its own; its changes ship with 1.3.0._

### Changed
- An available name whose price no registrar has confirmed yet now prints `price not confirmed (may be premium) — check at registrar` instead of printing no price line at all. Outside .com/.net/.org a registry can price a single name as premium (`online.store`: $6,823 for the first year), and a missing line invited the reader to assume the extension's standard price. Tool descriptions say the same.
- A name the registry holds back prints `RESERVED BY THE REGISTRY (not registered, and cannot be registered)` instead of `TAKEN`.
- An `UNKNOWN` caused by a registrar refusing a name the registry lists as free says so.
- A pasted URL with a query string (`https://acme.com?x=1`) is read as `acme.com`, and `www.com` stays `www.com` instead of becoming `com`; both used to end in an error.
- A registration date that could not be read is not cached for a day, so the next call can find it.
- A response that still waits for its price is not held in the 30-second cache, so the next call can carry the confirmed price.

## [1.2.12] — 2026-09-11

### Changed
- README: the release section describes how releases are actually made (local publish with npm's browser-based 2FA; the CI workflow needs an `NPM_TOKEN` that is not configured) and no longer shows an npm-provenance badge, since releases are published without provenance. `search_domains` defaults to 11 TLDs, not 12. No code changes.

## [1.2.11] — 2026-09-11

### Changed
- README and package description state what was measured instead of "~170 ms": a first-time check lands in about half a second (under 0.9 s at p95, measured from the US and the EU in September 2026), a repeat within 60 s in ~0.1 s from the edge cache. No code changes.

## [1.2.10] — 2026-08-15

### Fixed
- Uncertain verdicts are no longer cached. The API gives them a zero TTL on purpose so a retry can land a real answer; holding them for 30s made an UNKNOWN stick for a whole conversation. A `search_domains` response is cached as one unit, so a single uncertain row keeps the batch out of cache.

### Changed
- `search_domains` describes the default set as 11 TLDs, matching the API after `.so` was dropped — that zone has no RDAP server, so availability there could not be confirmed from free signals.

## [1.2.9] — 2026-08-12

### Changed
- Honest availability copy: `check_domain` no longer claims "three independent signals" for every check. RDAP + DNS-over-HTTPS confirm most TLDs; the third signal (Fastly Domain Research) is consulted only for ambiguous names — premium suspects, trademark-blocked names, and zones with no reliable RDAP (.co/.me).
- Package description: the "~170 ms" figure is now labelled as a *cached* lookup, not the first/typical answer.

### Performance
- `search_domains` now prefers the inline registration year the API returns for taken names (matching `check_domain`), calling `/age` only for taken names still missing one — often zero extra round-trips.

_(1.2.5–1.2.8 tightened the client latency budget — per-request timeout + overall deadline + bounded age enrichment; not individually logged here.)_

## [1.2.4] — 2026-08-07

### Changed
- Corrected coverage claims to match reality: 6 registrars and 50 TLDs (were listed as 7 / 52).
- Availability signal names corrected: Fastly Domain Research (not the delisted Domainr/RapidAPI endpoint) and DNS-over-HTTPS across three hedged resolvers (Cloudflare, Google, AdGuard).
- Speed wording made honest: "~370 ms typical" full pipeline instead of an unbacked "median … p95 < 1s".

## [1.2.1] — 2026-08-05

### Added
- Official MCP Registry manifest (`server.json`), `mcpName` namespace (`io.github.Seomarlboro/domain-check-skills-mcp`), and `llms-install.md` for directory submissions.

## [1.2.0] — 2026-08-05

### Changed
- Default API endpoint moved to `https://api.digmyname.com` — a Cloudflare edge cache (60s TTL) in front of the domain API. Repeat lookups are now served from the edge in ~10ms with no cold-start tail. The direct Supabase endpoint still works and can be forced via `DIGMYNAME_API_BASE`.

## [1.1.9] — 2026-08-05

### Changed
- docs: full-pipeline latency updated to measured ~370 ms median / p95 < 1s.

## [1.1.8] — 2026-08-05

### Changed
- docs: honest speed numbers in README (~170 ms first answer, 0.4–1.6 s full pipeline) to match digmyname.com/speed; no code changes.

## [1.1.7] — 2026-08-05

### Changed
- perf: `check_domain` skips the `/age` lookup for available or uncertain domains (one less round-trip on the common path).
- Robust retries: typed `ApiError` carrying the HTTP status — retry only on transport errors, 429 and 5xx.
- Tiered client cache: availability 30s, registrar pricing 6h, domain age 24h.
- Single `VERSION` constant used for the user agent, server version and startup log.

## [1.1.6] — 2026-08-04

### Added
- README demo image showing a real `search_domains` run (available / premium / taken + latency badge).
- Copy-paste install snippets for Continue, Zed and VS Code alongside Claude Code, Claude Desktop, Cursor and Windsurf.

## [1.1.5] — 2026-08-04

### Added
- npm **provenance**: releases are now built and published from GitHub Actions (`.github/workflows/publish-mcp.yml`), giving the package a verified provenance badge on npm.
- `publishConfig` with `access: public` and `provenance: true`.
- CI smoke test that boots the server over stdio before publishing.

### Fixed
- `repository` / `bugs` now point at the real source repo (`Seomarlboro/digmyname`, directory `mcp`) so npm renders the README, issues link and source view correctly.

## [1.1.4] — 2026-08-04

### Changed
- Package description now leads with the speed claim: "The world's fastest domain availability MCP server — ~100 ms checks from any LLM… Think something is faster? Dispute it."
- README rewritten with a speed benchmark table and the published-method link (digmyname.com/speed).
- Added `domain-search`, `windsurf` and `fastest` keywords for npm discovery.
- Bumped server version to 1.1.4.

## [1.1.3] — 2026-08-04

### Changed
- Updated package description to clarify supported clients and coverage: "MCP server to check domain availability from any LLM — Claude, Cursor, Windsurf, Continue. 7 registrars, 52 TLDs. Powered by DigMyName."
- Bumped server version to 1.1.3.

## [1.1.2] — 2026-08-04

### Changed
- README and package description now lead with the speed claim: "The fastest domain availability MCP server on the internet. If you disagree — dispute it."
- Bumped server version to 1.1.2.

## [1.1.1] — 2026-08-04

### Added
- In-memory TTL cache for API responses (default 30s, configurable via `DIGMYNAME_CACHE_TTL_MS`).
- Exponential backoff retry for transient network errors and HTTP 429 rate limits.
- Domain input normalization: strips `www.`, `https://`, trailing paths and ports.

### Changed
- Bumped server version to 1.1.1.

## [1.1.0] — 2026-08-04

### Added
- `get_domain_age` — returns registration year and expiration date for taken domains via RDAP.
- `check_domain` and `search_domains` now include `registered since [year]` for taken domains.
- Results explicitly separate `UNKNOWN` (no conclusive signal) from `TAKEN`/`AVAILABLE`.
- `likely_premium` results now carry a warning that the real registry price may differ from cached retail pricing.

### Changed
- Bumped server and API client version to 1.1.0.
- `search_domains` description now correctly references the `query` parameter.

## [1.0.0] — 2026-08-03

First stable release.

### Added
- `check_domain` — availability, premium / likely-premium flags, cheapest registrar and a direct buy link for a single domain.
- `search_domains` — one name across many TLDs in a single call (defaults to a curated set of 12).
- `compare_registrars` — registration, renewal and 3-year totals per registrar for a TLD.
- `buy_url` / `register_url` in results, with UTM attribution.
- `DIGMYNAME_API_BASE` env var to point the server at a self-hosted API instance.
- Graceful handling of HTTP 429 (rate limit) and `UNKNOWN` results instead of falsely reporting a domain as taken.
- MIT license, `files` allowlist, `engines: node >= 18`.

## [0.1.0] — 2026-08-03

- Initial preview release.

[1.1.3]: https://www.npmjs.com/package/domain-check-skills-mcp/v/1.1.3
[1.1.2]: https://www.npmjs.com/package/domain-check-skills-mcp/v/1.1.2
[1.1.1]: https://www.npmjs.com/package/domain-check-skills-mcp/v/1.1.1
[1.1.0]: https://www.npmjs.com/package/domain-check-skills-mcp/v/1.1.0
[1.0.0]: https://www.npmjs.com/package/domain-check-skills-mcp/v/1.0.0
[0.1.0]: https://www.npmjs.com/package/domain-check-skills-mcp/v/0.1.0
