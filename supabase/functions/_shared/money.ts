/**
 * A registrar's money field → a number. Porkbun writes prices as strings WITH a
 * thousands separator — `"6,823.39"`, `"27,291.98"` (live answers for
 * `online.store`, 2026-11-21) — and `Number("6,823.39")` is NaN. Read as plain
 * `Number()`, every premium price of $1,000 or more was silently dropped: the
 * card said "Premium" and showed no figure. Anything that is not a finite,
 * non-negative amount is `undefined`.
 */
export function registrarMoney(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
