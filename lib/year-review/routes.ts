/**
 * Les adresses de la rétrospective (#370) — URL et clés de query françaises,
 * gelées comme les autres (§4.18). On y entre depuis le volet Bilan ou depuis
 * « Mes années » des Stats, et on en ressort là d'où l'on vient.
 */

/** La valeur de `?depuis=` quand on arrive par « Mes années » (volet Stats). */
const FROM_STATS = "stats";

export type YearReviewOrigin = "bilan" | "stats";

export const yearReviewHref = (year: string, origin: YearReviewOrigin = "bilan"): string =>
  origin === "stats" ? `/bilan/annee/${year}?depuis=${FROM_STATS}` : `/bilan/annee/${year}`;

/** Une valeur de `?depuis=` → l'origine ; toute valeur inconnue retombe sur le volet Bilan. */
export const parseYearReviewOrigin = (value: string | undefined): YearReviewOrigin =>
  value === FROM_STATS ? "stats" : "bilan";

/** Où ramène la fermeture de la story. */
export const yearReviewReturnHref = (origin: YearReviewOrigin): string =>
  origin === "stats" ? "/bilan?vue=stats" : "/bilan";
