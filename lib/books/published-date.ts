import { formatDateFrench, formatMonthFrench } from "@/lib/dates";

/**
 * La date de parution d'un livre (#357) — celle de l'ÉDITION scannée, au plus
 * près de sa mise en vente en magasin / librairie.
 *
 * Stockée en ISO PARTIEL : `2023`, `2023-10` ou `2023-10-18`, selon ce que la
 * source sait vraiment. Jamais de « 1er janvier » fabriqué : une année seule
 * reste une année seule. Le format se trie tel quel (lexicalement), en SQL
 * comme en TypeScript — la colonne `books.published_date` porte le même motif
 * en CHECK.
 */

export const PUBLISHED_DATE_PATTERN = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** Bornes d'une année plausible : en deçà de Gutenberg ou au-delà du siècle, c'est du bruit. */
const MIN_PLAUSIBLE_YEAR = 1450;
const MAX_PLAUSIBLE_YEAR = 2199;

const isPlausibleYear = (year: number) => year >= MIN_PLAUSIBLE_YEAR && year <= MAX_PLAUSIBLE_YEAR;

const MONTHS_PER_YEAR = 12;

/** Vrai si (année, mois, jour) désigne un jour qui existe — le 31/02 n'en est pas un. */
function isRealDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Construit l'ISO partiel le plus précis que les parties permettent ; les zéros GCD (`-00`) tronquent. */
function toPartialDate(year: number, month: number | null, day: number | null): string | null {
  if (!isPlausibleYear(year)) return null;
  const yearPart = String(year);
  if (month === null || month === 0) return yearPart;
  if (month < 1 || month > MONTHS_PER_YEAR) return yearPart;
  const monthPart = `${yearPart}-${String(month).padStart(2, "0")}`;
  if (day === null || day === 0) return monthPart;
  return isRealDay(year, month, day) ? `${monthPart}-${String(day).padStart(2, "0")}` : monthPart;
}

/**
 * Une date de SOURCE → ISO partiel, ou `null`. Les formes réelles mesurées :
 *  - ISO complet ou partiel (Google Books `2021-02-04` / `2023`, Metron `store_date`) ;
 *  - ISO avec heure et fuseau (Google Books chez Gallimard : `2027-02-11T00:00:00+01:00`)
 *    — on garde le jour ÉCRIT, sans conversion de fuseau ;
 *  - zéros GCD (`2025-05-00`, `1987-00-00`, `0000-00-00`) — précision réduite ;
 *  - texte libre BnF (`DL 2023`, `cop. 2019`, `[2019]`, `impr. 2018`) — l'année seule.
 */
export function normalizePartialDate(raw: unknown): string | null {
  // Le type est vérifié, pas supposé (review #358) : une server action reçoit
  // ce que le client envoie, et une date illisible ne doit jamais faire échouer.
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text === "") return null;

  const iso = text.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:$|T)/);
  if (iso) {
    const year = Number(iso[1]);
    if (year === 0) return null;
    return toPartialDate(year, iso[2] === undefined ? null : Number(iso[2]), iso[3] === undefined ? null : Number(iso[3]));
  }

  // Texte libre : la première année plausible, seule (la BnF ne donne pas mieux).
  for (const match of text.matchAll(/(?<!\d)(\d{4})(?!\d)/g)) {
    const year = Number(match[1]);
    if (isPlausibleYear(year)) return String(year);
  }
  return null;
}

/**
 * Les noms de mois tels que les SOURCES les écrivent (#361) — OpenLibrary en
 * anglais (« Sep 23, 2015 »), ses contributeurs francophones en français
 * (« juillet 2013 »). C'est de la LECTURE de données, pas de l'affichage :
 * §4.18 ne s'applique pas ici. Clés sans accents ni point final.
 */
const SOURCE_MONTH_NAMES: Readonly<Record<string, number>> = {
  jan: 1, january: 1, janv: 1, janvier: 1,
  feb: 2, february: 2, fev: 2, fevr: 2, fevrier: 2,
  mar: 3, march: 3, mars: 3,
  apr: 4, april: 4, avr: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juin: 6,
  jul: 7, july: 7, juil: 7, juillet: 7,
  aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
};

/**
 * Une date en FORME LIBRE (OpenLibrary `publish_date`, #361) → ISO partiel,
 * ou `null`. Les formes mesurées : « Sep 23, 2015 », « 23 September 2015 »,
 * « September 2015 », « 1er juillet 2013 », « 22/12/2007 », « 2015/09/23 »,
 * « 2015 », l'ISO (avec ou sans heure).
 *
 * On n'invente JAMAIS un mois (décision 2 de #361) : un « 03/04/2015 » peut
 * être le 3 avril (français) comme le 4 mars (américain) — l'ambiguïté rend
 * l'année seule. Le chiffre n'est lu comme jour que s'il ne peut pas être un
 * mois (> 12), ou si les deux lectures donnent la même date. L'année en tête
 * (`2015/09/23`, `2015-9-5`) n'est pas ambiguë : toujours année, mois, jour.
 */
export function normalizeFreeTextDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (text === "") return null;

  // L'année en tête, une heure éventuelle derrière (« 2015-09-23 10:00 », « …T00:00:00+01:00 »).
  const yearFirst = text.match(/^(\d{4})[/.-](\d{1,2})(?:[/.-](\d{1,2}))?(?:[ T].*)?$/);
  if (yearFirst) {
    const year = Number(yearFirst[1]);
    if (year === 0) return null;
    return toPartialDate(year, Number(yearFirst[2]), yearFirst[3] === undefined ? null : Number(yearFirst[3]));
  }

  const dayOrMonthFirst = text.match(/^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](\d{4})$/);
  if (dayOrMonthFirst) {
    const year = Number(dayOrMonthFirst[3]);
    const second = Number(dayOrMonthFirst[2]);
    if (dayOrMonthFirst[1] === undefined) return toPartialDate(year, second <= MONTHS_PER_YEAR ? second : null, null);
    const first = Number(dayOrMonthFirst[1]);
    if (first === second || (first > MONTHS_PER_YEAR && second <= MONTHS_PER_YEAR)) return toPartialDate(year, second, first);
    if (second > MONTHS_PER_YEAR && first <= MONTHS_PER_YEAR) return toPartialDate(year, first, second);
    return toPartialDate(year, null, null);
  }

  const words = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[\s,]+/)
    .map((word) => word.replace(/\.$/, ""))
    .filter((word) => word !== "");
  const months = words.map((word) => SOURCE_MONTH_NAMES[word]).filter((month) => month !== undefined);
  const years = words.filter((word) => /^\d{4}$/.test(word)).map(Number);
  const days = words.map((word) => word.match(/^(\d{1,2})(?:er|st|nd|rd|th)?$/)?.[1]).filter((day) => day !== undefined);
  // Que des mots de date (« Vol 2 Sep 2015 » ne donne pas le 2 septembre), un
  // seul mois, une seule année, au plus un jour.
  const isOnlyDateWords = months.length + years.length + days.length === words.length;
  if (isOnlyDateWords && months.length === 1 && years.length === 1 && days.length <= 1) {
    return toPartialDate(years[0], months[0], days.length === 1 ? Number(days[0]) : null);
  }
  // Le reste : l'année seule, comme pour la BnF.
  return normalizePartialDate(text);
}

/** La valeur bidon de certaines données (l'epoch Unix) : jamais une date de parution. */
const UNIX_EPOCH_DATE = "1970-01-01";
/** La longueur d'un ISO partiel au mois (`2015-09`). */
const MONTH_DATE_LENGTH = 7;
/** La précision « jour ». */
export const DAY_PRECISION = 3;

/**
 * Le « 1er » de REMPLISSAGE (review #362) : une source qui ne connaît que le
 * mois écrit souvent le 01 — 31 % des jours OpenLibrary mesurés tombent le 1er
 * (101 sur 324), contre ~3 % attendus. Un 1er venu d'une telle source ne vaut
 * que le mois ; l'epoch Unix (`1970-01-01`, valeur bidon des données) ne vaut
 * rien. L'objectif de #361 est le mois : on ne perd rien d'utile.
 */
export function withoutFillerFirstDay(date: string | null): string | null {
  const normalized = normalizePartialDate(date);
  if (normalized === null || normalized === UNIX_EPOCH_DATE) return null;
  return precisionOf(normalized) === DAY_PRECISION && normalized.endsWith("-01") ? normalized.slice(0, MONTH_DATE_LENGTH) : normalized;
}

/** Une date ramenée au mois au plus : la `cover_date` Metron est TOUJOURS au 1er (review #362), son jour n'existe pas. */
export function truncateToMonth(date: string | null): string | null {
  const normalized = normalizePartialDate(date);
  return normalized === null ? null : normalized.slice(0, MONTH_DATE_LENGTH);
}

/** La précision d'une date déjà normalisée : 1 = année, 2 = mois, 3 = jour. */
const precisionOf = (date: string) => date.split("-").length;

/** La précision « mois » — l'objectif de #361 pour tous les livres. */
export const MONTH_PRECISION = 2;

/** La précision d'une date (`null` = 0) : 1 = année, 2 = mois, 3 = jour. */
export function publishedDatePrecision(date: string | null | undefined): number {
  const normalized = normalizePartialDate(date);
  return normalized === null ? 0 : precisionOf(normalized);
}

/**
 * La fenêtre, en mois, autour du changement d'année où une candidate peut
 * porter une AUTRE année que l'autorité : le dépôt légal se fait « au plus
 * tard » à la mise en vente — un livre déposé fin décembre et sorti début
 * janvier porte « DL 2022 » chez la BnF et `2023-01-05` chez Google Books ;
 * une date de couverture GCD (`key_date`) a deux ou trois mois d'avance sur
 * la sortie en boutique. Ailleurs dans l'année, une autre année = une autre
 * édition (review #358 : la tolérance « ±1 an » laissait passer onze mois).
 */
const YEAR_BOUNDARY_WINDOW_MONTHS = 3;
/** La candidate est-elle compatible avec l'année de l'autorité ? */
function isWithinAuthorityYear(date: string, authorityYear: number): boolean {
  const year = Number(date.slice(0, 4));
  if (year === authorityYear) return true;
  // Une année seule différente ne dit pas de quel côté de la frontière elle tombe : écartée.
  if (precisionOf(date) < 2) return false;
  const month = Number(date.slice(5, 7));
  if (year === authorityYear - 1) return month > MONTHS_PER_YEAR - YEAR_BOUNDARY_WINDOW_MONTHS;
  if (year === authorityYear + 1) return month <= YEAR_BOUNDARY_WINDOW_MONTHS;
  return false;
}

/**
 * Choisit LA date d'un livre parmi les candidates de ses sources (décision 2
 * de #357) : la plus PRÉCISE gagne ; à précision égale, la première dans
 * l'ordre de préférence fourni. Quand une source d'AUTORITÉ est connue (GCD
 * pour la VO, BnF — le dépôt légal — pour la VF), elle borne l'ANNÉE : une
 * candidate d'une autre année n'est gardée qu'à trois mois du changement
 * d'année (Google Books peut décrire une autre édition sous le même ISBN).
 * L'autorité elle-même reste candidate, en dernier.
 */
export function pickPublishedDate(
  candidates: readonly (string | null | undefined)[],
  authority: string | null | undefined = null,
): string | null {
  const normalizedAuthority = normalizePartialDate(authority);
  const authorityYear = normalizedAuthority === null ? null : Number(normalizedAuthority.slice(0, 4));
  let best: string | null = null;
  for (const candidate of [...candidates, normalizedAuthority]) {
    const date = normalizePartialDate(candidate);
    if (date === null) continue;
    if (authorityYear !== null && !isWithinAuthorityYear(date, authorityYear)) continue;
    if (best === null || precisionOf(date) > precisionOf(best)) best = date;
  }
  return best;
}

/**
 * Les préfixes STRICTS d'une date : `2023-10-18` → `2023`, `2023-10`. Ce
 * qu'elle a le droit de REMPLACER sans rien contredire : une date qu'on
 * précise (`2023` → `2023-10-18`) reste vraie. La garde de toute écriture
 * automatique d'une date déjà posée (cache du scan, rattrapage).
 */
export function strictPrefixesOf(date: string): string[] {
  const parts = date.split("-");
  return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("-"));
}

/** Une date et son origine : une date de MISE EN VENTE (GCD `on_sale_date`, Metron `store_date`) ou une autre. */
export type DatedValue = { date: string | null; isSaleDate: boolean };

/** `date` vaut `base` ou la PROLONGE (`2019-10` → `2019-10-16`) — elle ne contredit rien. */
export function extendsPublishedDate(date: string, base: string): boolean {
  return date === base || date.startsWith(`${base}-`);
}

/**
 * Affine la date en place avec celle d'une autre source, au scan (review
 * #358). La précision gagne ; à précision ÉGALE, une date de mise en vente en
 * place ne cède jamais, et sinon la candidate passe devant — le tableau §5.6
 * classe Metron et Google Books au-dessus de la date de couverture GCD et du
 * dépôt légal BnF. La date en place est l'autorité qui borne l'année ; une
 * MISE EN VENTE en place ne cède qu'à une date qui la prolonge (review #362).
 */
export function refinePublishedDate(current: DatedValue, candidate: DatedValue): DatedValue {
  const currentDate = normalizePartialDate(current.date);
  const candidateDate = normalizePartialDate(candidate.date);
  if (candidateDate === null) return { date: currentDate, isSaleDate: currentDate !== null && current.isSaleDate };
  if (currentDate === null) return { date: candidateDate, isSaleDate: candidate.isSaleDate };
  if (!isWithinAuthorityYear(candidateDate, Number(currentDate.slice(0, 4)))) return { date: currentDate, isSaleDate: current.isSaleDate };
  // Une mise en vente ne cède qu'à une date qui la PROLONGE (review #362) :
  // `2019-10` → `2019-10-16`, jamais `2019-12-01` d'une autre source. Seule
  // une autre mise en vente (Metron contre GCD) la concurrence vraiment.
  if (current.isSaleDate && !candidate.isSaleDate && !extendsPublishedDate(candidateDate, currentDate)) {
    return { date: currentDate, isSaleDate: true };
  }
  const byPrecision = precisionOf(candidateDate) - precisionOf(currentDate);
  const candidateWins = byPrecision > 0 || (byPrecision === 0 && !current.isSaleDate);
  return candidateWins ? { date: candidateDate, isSaleDate: candidate.isSaleDate } : { date: currentDate, isSaleDate: current.isSaleDate };
}

/** Le refus d'une saisie — une CLÉ, jamais une phrase (§4.18) : le libellé vit côté UI. */
export type PublishedDateInputError = "published_date_invalid";

/**
 * La saisie de l'utilisateur (édition de fiche, #100) → ISO partiel. Formes
 * acceptées : `2023`, `03/2023`, `17/03/2023` (le jour et le mois sur un ou
 * deux chiffres, séparateurs `/`, `.` ou `-`), et l'ISO tel quel. Vide =
 * pas de date (`null`), c'est un choix légitime.
 */
export function parsePublishedDateInput(
  text: string,
): { ok: true; value: string | null } | { ok: false; error: PublishedDateInputError } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, value: null };

  const invalid = { ok: false, error: "published_date_invalid" } as const;
  const iso = trimmed.match(/^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/);
  const dayFirst = trimmed.match(/^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](\d{4})$/);
  let parts: { year: number; month: number | null; day: number | null } | null = null;
  if (iso) {
    parts = { year: Number(iso[1]), month: iso[2] ? Number(iso[2]) : null, day: iso[3] ? Number(iso[3]) : null };
  } else if (dayFirst) {
    parts = { year: Number(dayFirst[3]), month: Number(dayFirst[2]), day: dayFirst[1] ? Number(dayFirst[1]) : null };
  }
  if (!parts || !isPlausibleYear(parts.year)) return invalid;
  // À la saisie, rien ne se tronque en silence : un mois 13 ou un 31/02 est une faute à signaler.
  if (parts.month !== null && (parts.month < 1 || parts.month > 12)) return invalid;
  if (parts.day !== null && parts.month !== null && !isRealDay(parts.year, parts.month, parts.day)) return invalid;
  return { ok: true, value: toPartialDate(parts.year, parts.month, parts.day) };
}

/** Une date stockée → la valeur du champ d'édition (la forme que `parsePublishedDateInput` relit). */
export function publishedDateToInput(date: string | null): string {
  if (date === null) return "";
  const [year, month, day] = date.split("-");
  if (day) return `${day}/${month}/${year}`;
  if (month) return `${month}/${year}`;
  return year;
}

/** Une date stockée → son affichage, à sa précision : `2023`, `octobre 2023`, `18/10/2023`. */
export function formatPublishedDate(date: string): string {
  switch (precisionOf(date)) {
    case 3:
      return formatDateFrench(date);
    case 2:
      return formatMonthFrench(date);
    default:
      return date;
  }
}

/** Les libellés du domaine (§4.18 : la copie vit avec son domaine, jamais dans les composants). */
export const PUBLISHED_DATE_LABELS = {
  field: "Date de parution",
  fieldHint: "AAAA, MM/AAAA ou JJ/MM/AAAA — vide si inconnue",
  fieldPlaceholder: "JJ/MM/AAAA",
  rowUnknown: "Date de parution inconnue",
  invalid: "Date de parution invalide — AAAA, MM/AAAA ou JJ/MM/AAAA.",
} as const;

/** La ligne sous un livre trié par parution — la phrase entière vit ici (§4.18), pas dans le composant. */
export function publishedDateRowLabel(date: string | null): string {
  return date === null ? PUBLISHED_DATE_LABELS.rowUnknown : `Parution : ${formatPublishedDate(date)}`;
}
