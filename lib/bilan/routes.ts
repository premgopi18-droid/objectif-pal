import type { Month } from "@/lib/scoring/types";

/**
 * Les adresses du Bilan (#372) — clés de query françaises, gelées comme les
 * autres (§4.18). `?mois=` ouvre le volet Bilan sur un mois donné : le
 * raccourci « Révéler mon décembre » du palmarès mène droit au geste.
 */

/**
 * Le jour de l'APPAREIL (`?jour=YYYY-MM-DD`, #333 item 11) : les vues du Bilan
 * se calculent côté serveur, au jour de l'app (Paris) par défaut ; un appareil
 * dans un autre jour l'envoie (`DeviceDaySync`), le serveur le borne
 * (`viewDayOf`).
 */
export const BILAN_DAY_PARAM = "jour";

/** Le mois affiché du Bilan (`?mois=YYYY-MM`, #372). */
export const BILAN_MONTH_PARAM = "mois";

/**
 * La query qui porte le jour de l'appareil au serveur, ou `null` s'il n'y a rien
 * à faire : appareil pas encore connu, déjà d'accord avec la vue, ou l'URL
 * porte DÉJÀ ce jour (la vue en diffère : le serveur l'a refusé — on n'insiste
 * pas). La garde se lit dans l'URL, sans état : elle tient au remontage, au
 * rechargement et à un lien gardé, jamais de boucle de navigations.
 */
export function deviceDayQuery(currentSearch: string, deviceToday: string | null, viewToday: string): string | null {
  if (deviceToday === null || deviceToday === viewToday) return null;
  const params = new URLSearchParams(currentSearch);
  if (params.get(BILAN_DAY_PARAM) === deviceToday) return null;
  params.set(BILAN_DAY_PARAM, deviceToday);
  return params.toString();
}

/**
 * La query qui ÉPINGLE le mois affiché du Bilan dans l'URL, ou `null` : pas
 * encore d'accord entre l'appareil et la vue (l'appareil hors de Paris doit
 * d'abord s'ouvrir sur SON mois), ou un mois déjà épinglé. Une fois épinglé,
 * aucun rendu serveur — revalidation après un geste, nouveau jour envoyé — ne
 * fait sauter la vue quand minuit passe en session (#409, B1) : le mois regardé
 * reste affiché et devient un mois clos.
 */
export function bilanMonthPinQuery(
  currentSearch: string,
  month: Month,
  deviceToday: string | null,
  viewToday: string,
): string | null {
  if (deviceToday === null || deviceToday !== viewToday) return null;
  if (new URLSearchParams(currentSearch).has(BILAN_MONTH_PARAM)) return null;
  return bilanMonthQuery(currentSearch, month);
}

/** La query d'un autre mois du Bilan — le reste de la query (le jour de l'appareil, le volet) est gardé. */
export function bilanMonthQuery(currentSearch: string, month: Month): string {
  const params = new URLSearchParams(currentSearch);
  params.set(BILAN_MONTH_PARAM, month);
  return params.toString();
}

/** L'ancre de la section reveal du Bilan (#243). */
export const REVEAL_SECTION_ID = "reveler";

const MONTH_PARAM_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const bilanMonthHref = (month: Month, { toReveal = false }: { toReveal?: boolean } = {}): string =>
  `/bilan?${BILAN_MONTH_PARAM}=${month}${toReveal ? `#${REVEAL_SECTION_ID}` : ""}`;

/** Une valeur de `?mois=` → le mois, ou `null` si elle n'en est pas un (on retombe sur le mois courant). */
export const parseBilanMonth = (value: string | undefined): Month | null =>
  value !== undefined && MONTH_PARAM_PATTERN.test(value) ? value : null;

/**
 * Le mois sur lequel le Bilan S'OUVRE : celui de `?mois=` s'il est passé, sinon
 * le mois courant (un mois futur ou le mois courant lui-même y retombent).
 */
export const openingBilanMonth = (requested: Month | null, currentMonth: Month): Month =>
  requested !== null && requested < currentMonth ? requested : currentMonth;
