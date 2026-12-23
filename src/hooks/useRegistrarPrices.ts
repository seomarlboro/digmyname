import { useQuery } from "@tanstack/react-query";
import { selectRows } from "@/lib/backend";
import { freshRows, type RegistrarPrice } from "@/lib/pricing";

const COLUMNS = "id,tld,registrar,reg_price,renew_price,transfer_price,icann_fee,promo_code,whois_privacy,affiliate_url,updated_at";

/** The live registrar table, once per session: the result cards, the extension
 *  picker and /pricing all read this one query, so they cannot disagree. */
export function useRegistrarPrices() {
  return useQuery({
    queryKey: ["registrar-prices"],
    queryFn: async () => freshRows(await selectRows<RegistrarPrice>("registrar_prices", { select: COLUMNS, supported: "eq.true", order: "tld,reg_price" })),
    staleTime: 30 * 60 * 1000,
  });
}
