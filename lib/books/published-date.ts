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
  if (month < 1 || month > 12) return yearPart;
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

/** La précision d'une date déjà normalisée : 1 = année, 2 = mois, 3 = jour. */
const precisionOf = (date: string) => date.split("-").length;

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
const MONTHS_PER_YEAR = 12;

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

/**
 * Affine la date en place avec celle d'une autre source, au scan (review
 * #358). La précision gagne ; à précision ÉGALE, une date de mise en vente en
 * place ne cède jamais, et sinon la candidate passe devant — le tableau §5.6
 * classe Metron et Google Books au-dessus de la date de couverture GCD et du
 * dépôt légal BnF. La date en place est l'autorité qui borne l'année.
 */
export function refinePublishedDate(current: DatedValue, candidate: DatedValue): DatedValue {
  const currentDate = normalizePartialDate(current.date);
  const candidateDate = normalizePartialDate(candidate.date);
  if (candidateDate === null) return { date: currentDate, isSaleDate: currentDate !== null && current.isSaleDate };
  if (currentDate === null) return { date: candidateDate, isSaleDate: candidate.isSaleDate };
  if (!isWithinAuthorityYear(candidateDate, Number(currentDate.slice(0, 4)))) return { date: currentDate, isSaleDate: current.isSaleDate };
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
