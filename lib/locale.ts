/**
 * LA source unique de tout ce qui dépend de la langue (specs §4.18, lot 0 de
 * l'i18n #329) : collation, casse, nombres, pluriel. Aucun autre module ne pose `"fr"`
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
// UTC : un `YYYY-MM` n'a pas de fuseau, le 1ᵉʳ à minuit UTC reste dans son mois partout.
const shortMonthFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "short", timeZone: "UTC" });

/** Compare deux textes (titres, séries, éditeurs) selon la collation de l'app. */
export const compareText = (left: string, right: string): number => textCollator.compare(left, right);

/** Compare deux noms en ignorant casse et accents (pseudos) — « élodie » = « Elodie ». */
export const compareNames = (left: string, right: string): number => nameCollator.compare(left, right);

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
 * Le nom court d'un mois `YYYY-MM` (« oct. », « mai ») — la mention « depuis
 * oct. » du palmarès du cercle (#372). Premier morceau des dates par `Intl` du
 * lot 0 #329 : la locale fournit l'abréviation, jamais une table recopiée.
 */
export function formatShortMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return shortMonthFormat.format(Date.UTC(year, monthNumber - 1, 1));
}
