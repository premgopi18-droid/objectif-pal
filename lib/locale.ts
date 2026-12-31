/**
 * LA source unique de tout ce qui dépend de la langue (specs §4.18, lot 0 de
 * l'i18n #329) : collation, casse, nombres, pluriel, dates écrites. Aucun autre module ne pose `"fr"`
 * en dur ni n'accorde un pluriel à la main — il passe par ici. La locale de
 * l'app reste `fr` : ce module garde la porte ouverte, il ne traduit rien.
 *
 * Créé par la rétrospective (#370), qui en avait besoin pour ses libellés ;
 * la migration des appels existants reste le travail de #329.
 *
 * Module neutre : ni `server-only`, ni Supabase — il sert aussi les composants
 * client. Les instances `Intl` sont créées UNE fois (un `Collator` par appel
 * coûterait cher dans un `sort`).
 */

/** La locale de l'app, tag BCP 47. */
export const APP_LOCALE = "fr";

/** La langue déclarée au document (`<html lang>`, manifeste). */
export const APP_LANG = "fr";

const textCollator = new Intl.Collator(APP_LOCALE);
const nameCollator = new Intl.Collator(APP_LOCALE, { sensitivity: "base" });
const numberFormat = new Intl.NumberFormat(APP_LOCALE);
const pluralRules = new Intl.PluralRules(APP_LOCALE);
const ordinalRules = new Intl.PluralRules(APP_LOCALE, { type: "ordinal" });
const conjunctionFormat = new Intl.ListFormat(APP_LOCALE, { type: "conjunction" });
// Les dates s'écrivent en UTC : une date calendaire (`YYYY-MM-DD`, `YYYY-MM`) n'a
// pas de fuseau, et minuit UTC reste dans son jour et son mois partout.
const shortMonthFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "short", timeZone: "UTC" });
const monthNameFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "long", timeZone: "UTC" });
const monthYearFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
const calendarDateFormat = new Intl.DateTimeFormat(APP_LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

/** Compare deux textes (titres, séries, éditeurs) selon la collation de l'app. */
export const compareText = (left: string, right: string): number => textCollator.compare(left, right);

/** Compare deux noms en ignorant casse et accents (pseudos) — « élodie » = « Elodie ». */
export const compareNames = (left: string, right: string): number => nameCollator.compare(left, right);

/** `["a", "b", "c"]` → « a, b et c » — la conjonction et ses virgules viennent de la locale (#439). */
export const formatList = (items: readonly string[]): string => conjunctionFormat.format(items);

/** `12345` → `12 345`, `7.5` → `7,5` — séparateurs de la locale. */
export const formatNumber = (value: number): string => numberFormat.format(value);

/**
 * Le nom seul, accordé au nombre — quand le nombre s'affiche à part (un grand
 * chiffre, puis « lectures » dessous). Même règle que `pluralize`.
 */
export const pluralNoun = (count: number, singular: string, plural = `${singular}s`): string =>
  pluralSelect(count, { one: singular, other: plural });

/**
 * La PHRASE accordée au nombre, quand le pluriel ne tient pas à un « s » : un
 * verbe conjugué, un accord en chaîne. La forme d'un message ICU
 * `{count, plural, =1 {…} one {…} other {…}}` :
 *  - `one` / `other` sont des CATÉGORIES de la locale, pas des valeurs — en
 *    `fr`, « one » couvre 0, 1 et 1,5 (en russe, il couvrirait 21) : leurs textes
 *    portent le nombre, jamais un « 1 » écrit en dur ;
 *  - `exactlyOne` (le `=1` d'ICU) est le texte qui ne vaut QUE pour un :
 *    « ce livre », « l'autre tome ».
 */
export const pluralSelect = (count: number, forms: { exactlyOne?: string; one: string; other: string }): string => {
  if (forms.exactlyOne !== undefined && count === 1) return forms.exactlyOne;
  return pluralRules.select(Math.abs(count)) === "one" ? forms.one : forms.other;
};

// Les suffixes ordinaux de la locale : « 1er », « 2e » (règles ordinales d'`Intl`).
const ORDINAL_SUFFIXES: { one: string; other: string } = { one: "er", other: "e" };

/** Le rang en toutes lettres courtes : « 1er », « 2e », « 21e » — la règle ordinale vient de la locale. */
export const formatRank = (rank: number): string =>
  `${formatNumber(rank)}${ordinalRules.select(rank) === "one" ? ORDINAL_SUFFIXES.one : ORDINAL_SUFFIXES.other}`;

/**
 * Le nombre et son nom accordé : « 1 lecture », « 3 lectures ». La règle vient
 * de la locale (en `fr`, 0 et 1,5 sont au singulier). Le pluriel irrégulier se
 * passe en troisième argument : `pluralize(2, "tome lu", "tomes lus")`.
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatNumber(count)} ${pluralNoun(count, singular, plural)}`;
}

/**
 * Le texte en capitales, aux règles de casse de la locale (#371 — la carte de
 * l'année parle en capitales ; les cartes du mois aussi, #329). La casse de
 * `fr` est celle de `fr-FR` (seules tr, az et lt ont des règles propres) :
 * la parité pixel des cartes (§4.15) tient, un test le vérifie.
 */
export const toUpperText = (text: string): string => text.toLocaleUpperCase(APP_LOCALE);

/** Le texte en minuscules, aux règles de casse de la locale (le nom de fichier d'une carte invitée). */
export const toLowerText = (text: string): string => text.toLocaleLowerCase(APP_LOCALE);

/**
 * Minuit UTC d'un jour du calendrier, ou `null` si la chaîne n'en est pas un.
 * `setUTCFullYear` et pas `Date.UTC`, qui lirait l'an 50 comme 1950. Le
 * contrôle aller-retour refuse ce que `Date` ferait déborder en silence
 * (`2026-13` deviendrait janvier 2027, `2026-02-30` le 2 mars).
 */
function utcMidnight(isoDate: string): Date | null {
  const [year, month, day = 1] = isoDate.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const isSameDay = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isSameDay ? date : null;
}

/**
 * Écrit une date du calendrier avec un formateur de la locale. Une valeur qui
 * n'est pas une date ressort telle quelle : un format qui lève ferait tomber
 * l'écran entier pour une donnée abîmée (l'ancien découpage ne levait jamais).
 */
const formatCalendar = (format: Intl.DateTimeFormat, isoDate: string): string => {
  const date = utcMidnight(isoDate);
  return date === null ? isoDate : format.format(date);
};

/**
 * Les dates à l'écran, par `Intl` (lot 0 #329, PR 3) — la locale fournit les
 * noms de mois et l'ordre jour/mois/année, jamais une table recopiée. La
 * parité avec l'ancien découpage (`14/07/2026`, `juillet 2026`) est testée
 * sur des siècles de dates.
 */

/** `2026-07-14` → `14/07/2026`. */
export const formatDate = (isoDate: string): string => formatCalendar(calendarDateFormat, isoDate);

/** `2026-07` → `juillet 2026` (une date complète donne son mois). */
export const formatMonth = (month: string): string => formatCalendar(monthYearFormat, month.slice(0, 7));

/** `2026-07` → `juillet` — le mois seul, quand l'année est déjà dite (la rétrospective, le cercle). */
export const formatMonthName = (month: string): string => formatCalendar(monthNameFormat, month.slice(0, 7));

/**
 * Le nom court d'un mois `YYYY-MM` (« oct. », « mai ») — la mention « depuis
 * oct. » du palmarès du cercle (#372).
 */
export const formatShortMonth = (month: string): string => formatCalendar(shortMonthFormat, month.slice(0, 7));
