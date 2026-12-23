/**
 * Registries that sell no single year: the shortest registration AND renewal,
 * in years. `.ai` — "Between 2 and 10 years" for both, read on a registrar's
 * page on 2026-12-23. Prices stay per year everywhere; this says how many of
 * them are paid at once.
 */
export const MIN_TERM_YEARS: Readonly<Record<string, number>> = { ai: 2 };
