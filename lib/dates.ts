/**
 * Dates « calendrier » (YYYY-MM-DD), sans fuseau — le type `date` des specs §7.
 * Tout se fait en chaînes : zéro objet Date interprété en UTC, zéro décalage.
 */

/** Une date du journal, `YYYY-MM-DD` — le FORMAT seul (le bornage calendaire est vérifié à part). */
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Vrai si la chaîne est une VRAIE date calendaire `YYYY-MM-DD` — le garde des
 * Server Actions. On teste d'abord le format, puis on reconstruit la date en
 * UTC et on vérifie que la re-sérialisation redonne exactement la chaîne : ça
 * rejette les jours/mois hors bornes (2026-13-45, 2026-02-30…) que Postgres
 * refuserait ensuite avec une erreur SQL brute.
 */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Compare deux dates ISO (`2026`, `2026-07`, `2026-07-19`) ou deux horodatages :
 * l'ordre des caractères EST l'ordre chronologique — ce n'est pas une question
 * de langue (specs §4.18, décision 3 du lot 0 #329), donc ni collation à payer
 * (#333, item 6 : `localeCompare` sur 788 dates coûtait 5 ms par tri sur un PC)
 * ni ordre qui varie avec la langue du navigateur.
 *
 * PRÉCONDITION : un seul format et un seul fuseau par colonne, ce que la base
 * garantit — les dates de parution sont contraintes (`^\d{4}(-\d{2}(-\d{2})?)?$`,
 * partiel ≤ précis), les horodatages sortent de PostgREST en `+00:00`, où le
 * `+` passe avant le `.` des fractions : `…12:00:00+00:00` avant
 * `…12:00:00.5+00:00`, comme le temps (la collation, qui classe le `.` avant
 * le `+`, les inversait). Faux pour `…00Z` contre `…00.5Z` ou entre deux
 * fuseaux : jamais servis à un tri.
 */
export const compareIsoDates = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** La date locale de l'APPAREIL — jamais celle du serveur (UTC). */
export function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Les dates ÉCRITES (« 14/07/2026 », « juillet 2026 ») vivent dans lib/locale.ts
// (formatDate, formatMonth, formatMonthName — #329) : c'est de la langue, ce
// module-ci n'est que de l'arithmétique de calendrier.

/**
 * Le mois LOCAL (fuseau de l'APPAREIL) d'un horodatage ISO — à Paris,
 * `2026-06-30T22:30:00Z` est en juillet. `null` si l'horodatage est illisible.
 */
export function localMonthOfTimestamp(timestamp: string): string | null {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Le fuseau FIXE de l'app, pour les horodatages qu'une règle partagée ramène à
 * un jour (#378, review #386). Le serveur tourne en UTC et l'appareil dans son
 * fuseau : si chacun prenait le sien, la tuile de la Pile (serveur) et les
 * Stats (appareil) pourraient dater différemment une même sortie. Un fuseau
 * unique rend la règle identique partout — l'émission vit à Paris.
 */
export const APP_TIME_ZONE = "Europe/Paris";

// Créé UNE fois. `en-US` + `latn` : on n'extrait que des chiffres occidentaux
// (formatToParts), aucun texte affiché — ce n'est pas une affaire de langue.
// eslint-disable-next-line no-restricted-syntax -- extraction technique, aucun texte affiché (§4.18)
const appDayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Le JOUR, dans le fuseau de l'app (`APP_TIME_ZONE`), d'un horodatage ISO,
 * `YYYY-MM-DD` — `2026-06-30T22:30:00Z` est le 1ᵉʳ juillet, sur le serveur
 * comme sur l'appareil. `null` si l'horodatage est absent ou illisible.
 */
export function appDateOfTimestamp(timestamp: string | null): string | null {
  if (timestamp === null) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return appDateOf(date);
}

/** Le jour, dans le fuseau de l'app, d'un instant LISIBLE (validé par l'appelant). */
function appDateOf(date: Date): string {
  const parts = appDayFormat.formatToParts(date);
  const part = (type: "year" | "month" | "day") => parts.find((candidate) => candidate.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Le jour courant dans le fuseau de l'app (#408), `YYYY-MM-DD`. Une page le
 * calcule au rendu et le transmet aux vues (`renderedToday`) : c'est leur jour
 * au rendu serveur et à l'hydratation, avant que l'appareil soit connu
 * (`useToday`) — jamais celui de l'horloge du serveur (UTC), qui a une heure de
 * retard sur Paris à minuit.
 */
export function appToday(now: Date = new Date()): string {
  return appDateOf(now);
}

/** Le fuseau le plus en retard en usage (UTC−12) : aucun appareil n'a de « aujourd'hui » plus ancien. */
const EARLIEST_UTC_OFFSET_HOURS = -12;
/** Le fuseau le plus en avance en usage (UTC+14, Kiribati) : aucun appareil n'a de « aujourd'hui » plus récent. */
const LATEST_UTC_OFFSET_HOURS = 14;

const dayAtUtcOffset = (now: Date, offsetHours: number): string =>
  new Date(now.getTime() + offsetHours * 3_600_000).toISOString().slice(0, 10);

/** Le PLUS ANCIEN « aujourd'hui » sur Terre (`YYYY-MM-DD`) — celui d'UTC−12. */
export function earliestCurrentDay(now: Date = new Date()): string {
  return dayAtUtcOffset(now, EARLIEST_UTC_OFFSET_HOURS);
}

/** Le PLUS RÉCENT « aujourd'hui » sur Terre (`YYYY-MM-DD`) — celui d'UTC+14. */
export function latestCurrentDay(now: Date = new Date()): string {
  return dayAtUtcOffset(now, LATEST_UTC_OFFSET_HOURS);
}

/**
 * Le PLUS ANCIEN mois courant sur Terre (`YYYY-MM`) — le plancher qu'un SERVEUR
 * peut opposer à une date venue du client (review #396, M1). La date vient
 * toujours de l'appareil (`localToday`) : borner au mois de Paris refuserait,
 * le 31 au soir, l'envie d'un utilisateur au Québec ou en Martinique, encore
 * dans le mois d'avant. La feuille, elle, borne au mois LOCAL.
 */
export function earliestCurrentMonth(now: Date = new Date()): string {
  return earliestCurrentDay(now).slice(0, 7);
}

/**
 * Le jour d'une vue calculée côté SERVEUR (#333, item 11) : celui que
 * l'appareil a envoyé (`?jour=`) s'il est un « aujourd'hui » possible quelque
 * part sur Terre, sinon le jour de l'app (`appToday`). Le serveur calcule
 * alors au jour de l'APPAREIL sans jamais croire une date arbitraire — un lien
 * périmé ou forgé retombe sur le jour de l'app.
 */
export function viewDayOf(requested: string | undefined, now: Date = new Date()): string {
  if (requested === undefined || !isValidIsoDate(requested)) return appToday(now);
  return requested >= earliestCurrentDay(now) && requested <= latestCurrentDay(now) ? requested : appToday(now);
}

/**
 * Le nombre de JOURS entre deux dates calendaires `YYYY-MM-DD` (`to − from`,
 * signé). On reconstruit les deux dates en UTC — même fuseau des deux côtés,
 * donc aucun décalage possible — et on divise par la durée d'un jour : pas
 * d'heure d'été à traverser, le résultat est toujours un entier.
 * Aucune horloge lue : c'est une fonction PURE, les deux bornes sont fournies.
 */
const MILLISECONDS_PER_DAY = 86_400_000;

export function daysBetween(from: string, to: string): number {
  return (utcMillisecondsOf(to) - utcMillisecondsOf(from)) / MILLISECONDS_PER_DAY;
}

function utcMillisecondsOf(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/**
 * Une date calendaire `YYYY-MM-DD` décalée de n jours (n signé), en UTC comme
 * `daysBetween` : aucune heure d'été à traverser. Pure.
 */
export function addDays(isoDate: string, days: number): string {
  return new Date(utcMillisecondsOf(isoDate) + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Le nombre de MOIS calendaires couverts, bornes comprises : `2026-05` →
 * `2026-07` fait 3. Arithmétique de chaînes, comme `addMonths`. Rend 0 ou un
 * négatif si `to` précède `from` — au consommateur de décider ce que ça veut
 * dire (le moteur de stats plancher à 1).
 */
export function monthsBetween(from: string, to: string): number {
  const monthIndexOf = (month: string): number => {
    const [year, monthNumber] = month.split("-").map(Number);
    return year * 12 + (monthNumber - 1);
  };
  return monthIndexOf(to) - monthIndexOf(from) + 1;
}

/** `2026-07` ± n mois, en pure arithmétique de chaînes. */
export function addMonths(month: string, offset: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const total = year * 12 + (monthNumber - 1) + offset;
  // Le double modulo protège des totaux négatifs (théorique, mais gratuit).
  return `${Math.floor(total / 12)}-${String((((total % 12) + 12) % 12) + 1).padStart(2, "0")}`;
}
