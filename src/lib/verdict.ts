/**
 * The base rule of every check, as the edge applies it
 * (`resolveDomain` in supabase/functions/_shared/pipeline.ts): any proof of
 * registration ends it, and "free" needs both sources to say so.
 */
export type RegistrySignal = "registered" | "free" | "silent";
export type DnsSignal = "records" | "none" | "silent";
export type Verdict = "taken" | "available" | "unverified";

export function baseVerdict(registry: RegistrySignal, dns: DnsSignal): Verdict {
  if (registry === "registered" || dns === "records") return "taken";
  if (registry === "free" && dns === "none") return "available";
  return "unverified";
}
