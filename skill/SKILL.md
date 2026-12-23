---
name: domain-check
description: Check live whether a domain is available, compare one name across extensions, and compare registrar prices including renewals. Use when the user asks if a domain is free, wants name ideas with available domains, or asks where a domain is cheapest.
---

# Domain check

Availability changes hourly, so never answer from memory. Call the DigMyName API: plain GET requests, JSON answers, no key.

Base URL: `https://api.digmyname.com/functions/v1/public-api`

| Question | Request |
| --- | --- |
| Is one domain free? | `GET /check?domain=myidea.com` |
| Where is one name free? | `GET /search?q=myidea&tlds=com,io,ai,dev` (up to 12 extensions per request) |
| Which registrar is cheapest? | `GET /registrars?tld=com` |
| When was it registered? | `GET /age?domain=stripe.com` |

```bash
curl -s "https://api.digmyname.com/functions/v1/public-api/check?domain=myidea.com"
```

## Reading the answer

- `available: true` and `uncertain: false`: free. Give the user `buy_url`.
- `uncertain: true`: not confirmed. Say so, and never present the name as free or as taken.
- `price_unverified: true`: free, but the price is not known yet and the name may be premium. Do not quote the extension's usual price. Ask again after a few seconds.
- `premium: true`: `price_usd` is the price of this very name.
- `registry_reserved: true`: nobody owns it and nobody can register it.
- `for_sale: true`: taken, and offered at `listing_url`.
- `/registrars` rows carry `reg_price_usd`, `renew_price_usd`, `three_year_total_usd` and `promo_code`. Name the renewal price next to a first-year price, and the code when there is one.

## Rules

- For several extensions of one word make one `/search` request, not many `/check` requests.
- Limits per IP address: 10 requests in any 10 seconds, 60 per minute, 5,000 domains per day. On `429`, wait as long as `Retry-After` says.
- Lead with the answer. Link `search_url` so the user can compare registrars.
