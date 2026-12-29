import type { Month } from "@/lib/scoring/types";

/**
 * Les adresses du Bilan (#372) — clés de query françaises, gelées comme les
 * autres (§4.18). `?mois=` ouvre le volet Bilan sur un mois donné : le
 * raccourci « Révéler mon décembre » du palmarès mène droit au geste.
 */

/** L'ancre de la section reveal du Bilan (#243). */
export const REVEAL_SECTION_ID = "reveler";

const MONTH_PARAM_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const bilanMonthHref = (month: Month, { toReveal = false }: { toReveal?: boolean } = {}): string =>
  `/bilan?mois=${month}${toReveal ? `#${REVEAL_SECTION_ID}` : ""}`;

/** Une valeur de `?mois=` → le mois, ou `null` si elle n'en est pas un (on retombe sur le mois courant). */
export const parseBilanMonth = (value: string | undefined): Month | null =>
  value !== undefined && MONTH_PARAM_PATTERN.test(value) ? value : null;

/**
 * Le mois sur lequel le Bilan S'OUVRE : celui de `?mois=` s'il est passé, sinon
 * le mois courant (un mois futur ou le mois courant lui-même y retombent).
 */
export const openingBilanMonth = (requested: Month | null, currentMonth: Month): Month =>
  requested !== null && requested < currentMonth ? requested : currentMonth;
