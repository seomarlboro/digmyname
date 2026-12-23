/**
 * Which strings are names a person could register. Shared by every edge
 * function that takes a domain from a caller, so `/check` and `/age` can never
 * disagree about what is valid. Pure and dependency-free.
 */

/** Second-level labels registries use as suffixes under a country code (`co.uk`, `com.mx`, `or.jp`). */
const SECOND_LEVEL = new Set([
  "ac", "asn", "co", "com", "edu", "firm", "gen", "go", "gob", "gov", "id", "in", "ind", "info", "biz", "ltd",
  "me", "mil", "ne", "net", "nom", "or", "org", "plc", "pro", "sch", "web", "school", "geek", "kiwi", "maori", "iwi", "name",
]);
/** Country codes that sell names directly below the code only. */
const FLAT_CCTLDS = new Set(["io", "tv", "cc", "gg", "to", "sh", "ch", "de", "eu", "nl", "be", "us", "ca", "fr", "it", "dk", "se", "no", "fi"]);
/** Suffixes run by companies, not registries, that behave like extensions. */
const PRIVATE_SUFFIXES = new Set(["uk.com", "us.com", "eu.com", "de.com", "za.com", "br.com", "cn.com", "ru.com", "sa.com", "co.com", "gb.net", "uk.net", "jp.net", "se.net", "in.net"]);

/** Is `sld.tld` itself an extension (names are registered below it)? */
export function isSecondLevelSuffix(suffix: string): boolean {
  if (PRIVATE_SUFFIXES.has(suffix)) return true;
  const [second, cc] = suffix.split(".");
  return cc?.length === 2 && !FLAT_CCTLDS.has(cc) && SECOND_LEVEL.has(second);
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const TLD = /^(?:xn--[a-z0-9-]{2,59}|[a-z]{2,63})$/i;

/**
 * One label plus an extension. A subdomain is not a name for sale: its parent's
 * zone answers for it, so `anything.google.com` used to come back "available".
 * Hyphens in positions 3–4 are reserved for `xn--` (RFC 5891): no registry
 * sells `ab--cd.com`.
 */
export function isValidDomain(domain: string): boolean {
  if (typeof domain !== "string" || domain.length === 0 || domain.length > 253) return false;
  const labels = domain.toLowerCase().split(".");
  const tld = labels[labels.length - 1];
  if (labels.length < 2 || labels.length > 3 || !TLD.test(tld)) return false;
  if (labels.length === 3 && !isSecondLevelSuffix(`${labels[1]}.${tld}`)) return false;
  return labels.slice(0, -1).every((l) => LABEL.test(l) && (!/^..--/.test(l) || l.startsWith("xn--")));
}
