import { useMemo } from "react";
import type { CheapestRegistrar } from "@/lib/cardFacts";
import { useRegistrarPrices } from "./useRegistrarPrices";

export type { CheapestRegistrar } from "@/lib/cardFacts";

/** Cheapest first-year registrar per TLD, from the live registrar table. */
export function useCheapestRegistrars() {
  const { data: prices } = useRegistrarPrices();

  return useMemo(() => {
    const map = new Map<string, CheapestRegistrar>();
    for (const p of prices ?? []) {
      const existing = map.get(p.tld);
      if (existing && existing.regPrice <= p.reg_price) continue;
      map.set(p.tld, {
        registrar: p.registrar,
        regPrice: p.reg_price,
        renewPrice: p.renew_price,
        affiliateUrl: p.affiliate_url ?? null,
        promoCode: p.promo_code,
        whoisPrivacy: p.whois_privacy ?? false,
      });
    }
    return map;
  }, [prices]);
}
