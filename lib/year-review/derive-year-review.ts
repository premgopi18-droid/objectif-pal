import { ALL_PICK_KINDS, type PickKind } from "@/lib/books/pick-kinds";
import { appDateOfTimestamp, compareIsoDates } from "@/lib/dates";
import { compareText } from "@/lib/locale";
import type { LoanLender } from "@/lib/loans/lender";
import { countLender, emptyLenderTally, topLenderOf, type LentBook, type TopLender } from "@/lib/loans/lender-stats";
import { activeOwnershipOf, activePurchasesOf, bookToMovement, finishedReadingsOf } from "@/lib/pal/derive-pal";
import { listClosedActivityMonths } from "@/lib/scoring/closed-months";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { topCategoryOf, type TopCategory } from "@/lib/scoring/top-category";
import {
  ALL_CATEGORIES,
  type BookCategory,
  type IsoDate,
  type Month,
  type MonthlyObjective,
  type MonthlyReport,
  type PurchaseFact,
  type ReadingFact,
} from "@/lib/scoring/types";
import { MIN_BOOKS_TO_SHOW_SERIES } from "@/lib/series/derive-series";
import { summarizeReadingEvents, type ReadingEventFact } from "@/lib/stats/reading-events";
import type { Database } from "@/lib/supabase/database.types";

/**
 * La rétrospective de l'année (#370, epic #369, specs §4.19) — fonction PURE :
 * des faits en entrée, l'année racontée en sortie. Aucune horloge (l'année et
 * le mois courant sont des arguments), aucun accès base, rien de stocké : une
 * édition rétroactive corrige la rétrospective toute seule (§1, vision 2).
 *
 * Rien n'est réécrit : la règle de pile vient de `bookToMovement`, le score de
 * `computeMonthlyReport` mois par mois, l'activité d'un mois de
 * `listClosedActivityMonths`, abandons et reprises de `summarizeReadingEvents`.
 * Ce module ne fait que FILTRER PAR ANNÉE ce que ces briques calculent sur
 * tous les temps — en une seule passe sur les livres.
 *
 * Règle d'or (§4.13) : une lecture sans date n'a pas d'année. Elle est comptée
 * à part, jamais glissée dans un mois.
 */

type Tables = Database["public"]["Tables"];
type BookRow = Tables["books"]["Row"];
type ReadingRow = Tables["readings"]["Row"];
type PurchaseRow = Tables["purchases"]["Row"];
type OwnershipRow = Tables["ownerships"]["Row"];

/** Un livre tel que la page de l'année le charge — types dérivés des Rows générés. */
export type YearReviewBookRecord = {
  id: BookRow["id"];
  title: BookRow["title"];
  category: BookRow["category"];
  publisher: BookRow["publisher"];
  seriesName: BookRow["series_name"];
  pageCount: BookRow["page_count"];
  coverUrl: BookRow["cover_url"];
  deletedAt: BookRow["deleted_at"];
  purchases: { purchasedAt: PurchaseRow["purchased_at"]; deletedAt: PurchaseRow["deleted_at"] }[];
  readings: {
    id: ReadingRow["id"];
    status: ReadingRow["status"];
    startedAt: ReadingRow["started_at"];
    finishedAt: ReadingRow["finished_at"];
    rating: ReadingRow["rating"];
    deletedAt: ReadingRow["deleted_at"];
    /** La source de l'emprunt rattaché à cette lecture (#439) — absente ou nulle : aucun emprunt connu. */
    lender?: LoanLender | null;
  }[];
  ownerships: {
    ownedSince: OwnershipRow["owned_since"];
    disposedAt: OwnershipRow["disposed_at"];
    deletedAt: OwnershipRow["deleted_at"];
    /** L'horodatage de la déclaration (#378) — ramené au jour de l'APPAREIL par la règle de pile. */
    declaredAt: string;
    /** La frontière d'épisode d'une possession rouverte (#413). */
    reopenedAfter: OwnershipRow["reopened_after"];
    /**
     * La création de la ligne (#388, review #406). Avec `declaredAt`, elle date la
     * PREMIÈRE trace de la possession : rouvrir un épisode clos remet
     * `declaredAt` à maintenant sur la même ligne, et la fusion garde le plus
     * ancien `created_at` des deux avec le `declaredAt` de l'épisode courant (#387).
     */
    createdAt: OwnershipRow["created_at"];
  }[];
};

/** Une distinction d'un mois de l'année, nommée. */
export type YearReviewPick = { month: Month; kind: PickKind; readingId: string; title: string; coverUrl: string | null };

/** L'œuvre de l'année telle qu'elle est enregistrée (#373) : la lecture élue et son mot facultatif. */
export type YearWorkElection = { readingId: string; comment: string | null };

/** L'œuvre de l'année résolue : la lecture élue, nommée, avec le mois de son coup de cœur. */
export type YearWork = YearWorkElection & { month: Month; title: string; coverUrl: string | null };

/** La longueur maximale du mot facultatif de l'œuvre de l'année — la même borne que la base (`yearly_picks`). */
export const YEAR_WORK_COMMENT_MAX_LENGTH = 500;

/** Les années où une œuvre peut être élue — les bornes de la contrainte SQL (`yearly_picks.year`). */
export const YEAR_WORK_YEAR_RANGE = { min: 2000, max: 2100 } as const;

/** Le type de distinction parmi lequel l'œuvre de l'année s'élit : le coup de cœur (🏆, §4.4). */
export const YEAR_WORK_PICK_KIND: PickKind = "favorite";

/**
 * Les candidates à l'œuvre de l'année : les coups de cœur des mois de l'année,
 * une fois par lecture (review #423). Une lecture coup de cœur de deux mois
 * (`finished_at` édité après coup) reste UNE candidate, au premier mois : on
 * élit une œuvre, pas un mois. Suppose les distinctions triées par mois, comme
 * les sert `deriveYearReview`.
 */
export function yearWorkCandidates(picks: readonly YearReviewPick[]): YearReviewPick[] {
  const seen = new Set<string>();
  return picks.filter((pick) => {
    if (pick.kind !== YEAR_WORK_PICK_KIND || seen.has(pick.readingId)) return false;
    seen.add(pick.readingId);
    return true;
  });
}

/**
 * L'œuvre de l'année résolue parmi les candidates, ou `null` — pure : la
 * dérivation l'appelle sur l'élection enregistrée, la story sur l'élection
 * OPTIMISTE (le tap s'affiche avant la réponse du serveur, epic #330).
 */
export function resolveYearWork(picks: readonly YearReviewPick[], election: YearWorkElection | null): YearWork | null {
  if (election === null) return null;
  const candidate = yearWorkCandidates(picks).find((pick) => pick.readingId === election.readingId);
  return candidate === undefined
    ? null
    : { readingId: candidate.readingId, comment: election.comment, month: candidate.month, title: candidate.title, coverUrl: candidate.coverUrl };
}

export type YearReviewFacts = {
  books: YearReviewBookRecord[];
  /** Objectifs par mois `YYYY-MM` (§4.11). */
  objectivesByMonth: Record<Month, MonthlyObjective>;
  /** Les distinctions du mois (§4.4), tous mois confondus. */
  picks: { month: Month; kind: PickKind; readingId: string }[];
  /** Le journal d'états (abandons, reprises) — vide si son chargement a échoué. */
  readingEvents: ReadingEventFact[];
  /** L'œuvre de l'année ENREGISTRÉE (#373, `yearly_picks`) — `null` si aucune n'est élue. */
  yearWork: YearWorkElection | null;
  /**
   * Le mois d'arrivée dans l'app (`profiles.created_at`), `null` si inconnu. Au
   * fuseau de l'APPAREIL, calculé par l'appelant : une inscription le 1ᵉʳ juillet à
   * 00:30 à Paris est en juillet, pas en juin (UTC).
   */
  arrivalMonth: Month | null;
};

/**
 * Les seuils de la story (décisions du proto, #370). Sous le seuil complet, la
 * story courte « Tes débuts » ; à zéro lecture datée, pas de rétrospective.
 */
export const YEAR_REVIEW_THRESHOLDS = {
  /** Mois d'activité datée (fin, achat ou objectif) pour la story complète. */
  fullMinActiveMonths: 3,
  /** Lectures terminées et datées dans l'année pour la story complète. */
  fullMinFinished: 10,
  /** Tomes d'une même série lus dans l'année pour l'écran « série » — le seuil de §4.17. */
  seriesMinVolumes: MIN_BOOKS_TO_SHOW_SERIES,
  /** Lectures d'un même éditeur dans l'année pour l'écran « éditeur ». */
  publisherMinFinished: 3,
} as const;

export type YearReviewMonth = {
  month: Month;
  /** Lectures terminées dans le mois. */
  finished: number;
  /** Le score du bilan de ce mois (moteur inchangé). */
  score: number;
  /** Le mois précède l'arrivée dans l'app : ses lectures ont été datées après coup. */
  beforeArrival: boolean;
};

export type YearReviewReading = { readingId: string; title: string; coverUrl: string | null; finishedAt: IsoDate };

export type YearReviewData = {
  year: string;
  /** Story complète, ou courte « Tes débuts » sous les seuils. */
  format: "full" | "debut";
  /** Le mois d'arrivée quand il tombe dans l'année — « depuis ton arrivée en juillet ». */
  arrivalMonth: Month | null;
  /** L'arrivée est POSTÉRIEURE à l'année : l'app ne la suivait pas encore, toute lecture y est datée après coup. */
  arrivedAfterYear: boolean;
  /** Les mois de l'année avec une activité datée (fin, achat ou objectif) — « 6 mois de bilans ». */
  activeMonthCount: number;
  volume: {
    /** Lectures terminées et datées dans l'année (une relecture compte deux fois, comme les Stats). */
    finished: number;
    /** Pages des lectures de l'année dont le nombre de pages est connu. */
    pages: number;
    /** Lectures de l'année sans nombre de pages — « sur N où c'est connu ». */
    withoutPageCount: number;
    /** Lectures terminées SANS date, tous temps : elles n'ont pas d'année (§4.13). */
    undatedFinished: number;
  };
  categories: {
    counts: Record<BookCategory, number>;
    points: Record<BookCategory, number>;
    /** La catégorie reine : la plus lue ; à égalité, celle qui rapporte le plus, puis l'ordre du barème. */
    top: TopCategory | null;
  };
  /** Les douze mois, janvier → décembre. */
  months: YearReviewMonth[];
  /** Le mois le plus lu — à égalité, le plus ANCIEN (règle des Stats). */
  bestMonthByFinished: { month: Month; finished: number } | null;
  /** Le meilleur score parmi les mois d'activité — à égalité, le plus RÉCENT (règle de la carte de paliste). */
  bestMonthByScore: { month: Month; score: number } | null;
  /** La somme des douze bilans mensuels — zéro règle de barème nouvelle. */
  score: {
    total: number;
    readingPoints: number;
    purchasePenalty: number;
    unreadPurchaseCount: number;
    objectivesSet: number;
    objectivesAchieved: number;
    objectiveBonus: number;
  };
  /**
   * Le voyage de la pile. Il n'y a PAS de « pile au 1ᵉʳ janvier » connaissable
   * (l'étagère d'avant est sans date) : `start` = la ligne de base non datée +
   * les mouvements datés d'avant l'année ; `end` = la taille fin décembre.
   */
  pile: {
    start: number;
    end: number;
    entries: number;
    exitsRead: number;
    disposals: number;
    /** Lectures de l'année de livres jamais possédés : des points, pas de pile (§4.5). */
    borrowedRead: number;
    /** Parmi elles, celles d'un emprunt à la médiathèque (#439) — le seul décompte qui part à l'antenne. */
    borrowedFromLibrary: number;
    /**
     * La personne qui m'a prêté le plus de livres dans l'année, à partir de 2
     * (#439). Son nom reste DANS L'APP : ni texte d'antenne, ni carte, ni cercle.
     */
    topLender: TopLender | null;
    /**
     * Livres ENTRÉS dans l'année puis sortis sans date (« lecture passée » sans
     * date, #256) : partis avant fin décembre, on ne sait pas quand — ni dans
     * les sorties datées, ni retirés du départ, où ils n'étaient pas.
     */
    undatedExits: number;
  };
  /** Toutes les lectures à la meilleure note de l'année — aucun départage artificiel. */
  topRated: { rating: number; readings: YearReviewReading[] } | null;
  /** Les distinctions des mois de l'année, mois par mois puis dans l'ordre des types. */
  picks: YearReviewPick[];
  /**
   * L'œuvre de l'année (#373) — élue parmi les coups de cœur de l'année ; `null`
   * si aucune ne l'est, ou si l'élue n'est plus candidate (le coup de cœur de
   * son mois a changé, sa lecture a disparu) : rien ne se raconte à tort.
   */
  yearWork: YearWork | null;
  /** La série qui a gagné le plus de tomes lus dans l'année. */
  series: { name: string; readThisYear: number; readTotal: number } | null;
  rhythm: { abandons: number; resumptions: number };
  /** L'éditeur le plus lu dans l'année, au-dessus du seuil. */
  publisher: { name: string; count: number } | null;
};

export type YearReview =
  /** L'année n'est pas finie : la rétrospective ouvre le 1ᵉʳ janvier suivant. */
  | { kind: "not-yet"; year: string }
  /** Aucune lecture datée dans l'année : pas de rétrospective, une carte calme. */
  | { kind: "empty"; year: string }
  | ({ kind: "ready" } & YearReviewData);

const yearOf = (value: string): string => value.slice(0, 4);
const monthOf = (date: IsoDate): Month => date.slice(0, 7);

const zeroByCategory = (): Record<BookCategory, number> =>
  Object.fromEntries(ALL_CATEGORIES.map((category) => [category, 0])) as Record<BookCategory, number>;

/** Les douze mois `YYYY-MM` d'une année, janvier d'abord. */
export const monthsOfYear = (year: string): Month[] =>
  Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);

/**
 * Le jour où l'app a CONNU une possession (#388) : la plus ancienne de ses deux
 * traces, création de la ligne et déclaration (review #406 — ni la réouverture
 * d'un épisode clos ni une fusion ne la rajeunissent). Jour du fuseau de l'app,
 * comme la règle de pile ; `null` si aucune n'est lisible.
 */
function knownSinceDay(ownership: { createdAt: string; declaredAt: string }): IsoDate | null {
  const days = [ownership.createdAt, ownership.declaredAt]
    .map(appDateOfTimestamp)
    .filter((day): day is IsoDate => day !== null)
    .sort();
  return days[0] ?? null;
}

/** L'app connaissait-elle cette possession à ce jour ? Une trace illisible ne retire rien : comme avant. */
const isKnownBy = (ownership: { createdAt: string; declaredAt: string }, day: IsoDate): boolean =>
  (knownSinceDay(ownership) ?? day) <= day;

/** Le compteur maximal d'une table nom → nombre, au-dessus d'un seuil ; égalité → ordre de collation. */
function topNamed(counts: Map<string, number>, threshold: number): { name: string; count: number } | null {
  let top: { name: string; count: number } | null = null;
  for (const [name, count] of counts) {
    if (count < threshold) continue;
    if (top === null || count > top.count || (count === top.count && compareText(name, top.name) < 0)) {
      top = { name, count };
    }
  }
  return top;
}

/**
 * Les lectures de l'année terminées APRÈS l'arrivée dans l'app — le total
 * compte aussi les « déjà lu » rétrodatés d'avant (§4.19, décision 5). La story
 * et le texte d'antenne disent « dont N depuis ton arrivée » avec ce compte.
 */
export const finishedSinceArrival = (review: Pick<YearReviewData, "months">): number =>
  review.months.reduce((sum, point) => (point.beforeArrival ? sum : sum + point.finished), 0);

export function deriveYearReview(year: string, currentMonth: Month, facts: YearReviewFacts): YearReview {
  // L'année n'existe en rétrospective qu'une fois close : décembre doit être passé.
  if (currentMonth <= `${year}-12`) return { kind: "not-yet", year };

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const isInYear = (date: IsoDate | null): date is IsoDate => date !== null && yearOf(date) === year;

  // Les faits du moteur de score, construits UNE fois pour les douze mois.
  const engineReadings: ReadingFact[] = [];
  const enginePurchases: PurchaseFact[] = [];

  const counts = zeroByCategory();
  let finished = 0;
  let pages = 0;
  let withoutPageCount = 0;
  let undatedFinished = 0;
  let borrowedRead = 0;
  const borrowedByLender = emptyLenderTally();
  const lentBooks: LentBook[] = [];
  const finishedByMonth = new Map<Month, number>();
  const publisherCounts = new Map<string, number>();
  const seriesBooksThisYear = new Map<string, Set<string>>();
  const seriesBooksEver = new Map<string, Set<string>>();
  const readingById = new Map<string, { title: string; coverUrl: string | null }>();
  let topRating: number | null = null;
  let topRatedReadings: YearReviewReading[] = [];

  let pileStart = 0;
  let pileEntries = 0;
  let pileExitsRead = 0;
  let pileDisposals = 0;
  let pileUndatedExits = 0;

  const addToSet = (map: Map<string, Set<string>>, key: string, value: string) => {
    const set = map.get(key) ?? new Set<string>();
    set.add(value);
    map.set(key, set);
  };

  // UNE passe sur les livres : chaque lecture terminée n'est visitée qu'une fois.
  for (const book of facts.books) {
    if (book.deletedAt !== null) continue;

    const activePurchases = activePurchasesOf(book.purchases);
    // Possédé À LA FIN DE L'ANNÉE (#388, review #406) — pas au jour d'aujourd'hui :
    // une lecture d'emprunt de 2026 ne cesse pas de l'être parce que le livre est
    // déclaré possédé en janvier 2027. Même borne que le stock de la pile.
    const ownership = activeOwnershipOf(book.ownerships);
    const isOwnedAtYearEnd =
      activePurchases.some((purchase) => purchase.purchasedAt <= yearEnd) ||
      (ownership !== null &&
        (ownership.ownedSince !== null ? ownership.ownedSince <= yearEnd : isKnownBy(ownership, yearEnd)));
    for (const purchase of activePurchases) {
      enginePurchases.push({ bookId: book.id, purchasedAt: purchase.purchasedAt });
    }

    const finishedReadings = finishedReadingsOf(book.readings);
    for (const reading of finishedReadings) {
      readingById.set(reading.id, { title: book.title, coverUrl: book.coverUrl });
      engineReadings.push({
        bookId: book.id,
        category: book.category,
        status: reading.status,
        startedAt: reading.startedAt,
        finishedAt: reading.finishedAt,
      });
      if (book.seriesName !== null) addToSet(seriesBooksEver, book.seriesName, book.id);

      const finishedAt = reading.finishedAt;
      if (finishedAt === null) {
        undatedFinished += 1;
        continue;
      }
      if (!isInYear(finishedAt)) continue;

      finished += 1;
      counts[book.category] += 1;
      const month = monthOf(finishedAt);
      finishedByMonth.set(month, (finishedByMonth.get(month) ?? 0) + 1);
      if (book.pageCount === null) withoutPageCount += 1;
      else pages += book.pageCount;
      if (book.publisher !== null) publisherCounts.set(book.publisher, (publisherCounts.get(book.publisher) ?? 0) + 1);
      if (book.seriesName !== null) addToSet(seriesBooksThisYear, book.seriesName, book.id);
      if (!isOwnedAtYearEnd) {
        borrowedRead += 1;
        countLender(borrowedByLender, reading.lender);
        lentBooks.push({ bookId: book.id, lender: reading.lender ?? null, finishedAt });
      }

      if (reading.rating !== null) {
        const entry = { readingId: reading.id, title: book.title, coverUrl: book.coverUrl, finishedAt };
        if (topRating === null || reading.rating > topRating) {
          topRating = reading.rating;
          topRatedReadings = [entry];
        } else if (reading.rating === topRating) {
          topRatedReadings.push(entry);
        }
      }
    }

    // La pile — la règle partagée (#78), jamais réécrite. Une entrée datée APRÈS
    // l'année n'a pas existé pour elle : le livre est ignoré. Les mouvements sans
    // date forment la ligne de base (l'étagère d'avant), comme la courbe des Stats.
    // L'étagère d'avant lue après sa déclaration y est une sortie lue, comme
    // les autres (#378) : plus rien à dire à part.
    const movement = bookToMovement(book);
    if (movement === null) continue;
    const { entryDate, exited, exitDate, exitVia, entryVia } = movement;
    if (entryDate !== null && entryDate > yearEnd) continue;
    // L'étagère d'avant n'existe pour une année que si l'app la connaissait (#388) :
    // un livre déclaré « je possède » SANS date en mars 2027 n'était pas dans la
    // pile 2026 — sinon la story d'une année close bougerait à chaque scan
    // d'étagère. Borne propre à la rétrospective : la règle de pile partagée
    // (`derivePileStatus`) et l'appartenance du jour ne changent pas. La garde
    // `kind` est défensive : une entrée sans date ne vient que d'une possession.
    if (entryDate === null && entryVia.kind === "ownership" && !isKnownBy(entryVia.ownership, yearEnd)) continue;
    const enteredThisYear = entryDate !== null && entryDate >= yearStart;
    if (enteredThisYear) pileEntries += 1;
    else pileStart += 1;
    if (!exited) continue;
    if (exitDate === null) {
      // Une sortie sans date ne précède jamais son entrée : entré dans l'année, le
      // livre en est sorti DANS l'année ou après — on le compte à part. Entré
      // avant (ou sans date), il rejoint la ligne de base, comme la courbe des Stats.
      if (enteredThisYear) pileUndatedExits += 1;
      else pileStart -= 1;
    } else if (exitDate < yearStart) pileStart -= 1;
    else if (exitDate <= yearEnd) {
      if (exitVia === "disposal") pileDisposals += 1;
      else pileExitsRead += 1;
    }
  }

  if (finished === 0) return { kind: "empty", year };

  // Le score : le moteur INCHANGÉ, mois par mois — la somme des douze bilans.
  const months = monthsOfYear(year);
  const reports: MonthlyReport[] = months.map((month) =>
    computeMonthlyReport(month, {
      readings: engineReadings,
      purchases: enginePurchases,
      objective: facts.objectivesByMonth[month] ?? null,
    }),
  );
  const activeMonths = new Set(
    listClosedActivityMonths(
      { readings: engineReadings, purchases: enginePurchases, objectivesByMonth: facts.objectivesByMonth },
      `${Number(year) + 1}-01`,
    ).filter((month) => yearOf(month) === year),
  );

  // L'arrivée dans l'app : dans l'année (« depuis juillet »), APRÈS l'année
  // (l'app ne la suivait pas encore : tout y est daté après coup), ou avant.
  const arrivalMonth = facts.arrivalMonth !== null && yearOf(facts.arrivalMonth) === year ? facts.arrivalMonth : null;
  const arrivedAfterYear = facts.arrivalMonth !== null && yearOf(facts.arrivalMonth) > year;

  const yearMonths: YearReviewMonth[] = reports.map((report) => ({
    month: report.month,
    finished: finishedByMonth.get(report.month) ?? 0,
    score: report.total,
    beforeArrival: arrivedAfterYear || (arrivalMonth !== null && report.month < arrivalMonth),
  }));

  let bestMonthByFinished: YearReviewData["bestMonthByFinished"] = null;
  let bestMonthByScore: YearReviewData["bestMonthByScore"] = null;
  // Parcours chronologique : `>` garde le plus ancien, `>=` le plus récent.
  for (const point of yearMonths) {
    if (point.finished > 0 && (bestMonthByFinished === null || point.finished > bestMonthByFinished.finished)) {
      bestMonthByFinished = { month: point.month, finished: point.finished };
    }
    if (activeMonths.has(point.month) && (bestMonthByScore === null || point.score >= bestMonthByScore.score)) {
      bestMonthByScore = { month: point.month, score: point.score };
    }
  }

  const score = reports.reduce(
    (sum, report) => ({
      total: sum.total + report.total,
      readingPoints: sum.readingPoints + report.readingPoints,
      purchasePenalty: sum.purchasePenalty + report.purchasePenalty,
      unreadPurchaseCount: sum.unreadPurchaseCount + report.unreadPurchaseCount,
      objectivesSet: sum.objectivesSet + (report.objective === null ? 0 : 1),
      objectivesAchieved: sum.objectivesAchieved + (report.objective?.achieved ? 1 : 0),
      objectiveBonus: sum.objectiveBonus + (report.objective?.bonus ?? 0),
    }),
    { total: 0, readingPoints: 0, purchasePenalty: 0, unreadPurchaseCount: 0, objectivesSet: 0, objectivesAchieved: 0, objectiveBonus: 0 },
  );

  const points = Object.fromEntries(
    ALL_CATEGORIES.map((category) => [category, counts[category] * SCORING_SCALE.pointsByCategory[category]]),
  ) as Record<BookCategory, number>;
  const topCategory = topCategoryOf(counts);

  const picks: YearReviewPick[] = facts.picks
    .filter((pick) => yearOf(pick.month) === year)
    .flatMap((pick) => {
      // Une distinction dont la lecture a disparu (livre retiré) ne se raconte plus.
      const reading = readingById.get(pick.readingId);
      return reading === undefined
        ? []
        : [{ month: pick.month, kind: pick.kind, readingId: pick.readingId, title: reading.title, coverUrl: reading.coverUrl }];
    })
    .sort(
      (left, right) =>
        compareIsoDates(left.month, right.month) || ALL_PICK_KINDS.indexOf(left.kind) - ALL_PICK_KINDS.indexOf(right.kind),
    );

  const seriesCounts = new Map([...seriesBooksThisYear].map(([name, books]) => [name, books.size]));
  const topSeries = topNamed(seriesCounts, YEAR_REVIEW_THRESHOLDS.seriesMinVolumes);

  const events = summarizeReadingEvents(facts.readingEvents);
  const sumYear = (byMonth: Record<Month, number>) =>
    Object.entries(byMonth).reduce((sum, [month, count]) => (yearOf(month) === year ? sum + count : sum), 0);

  const topPublisher = topNamed(publisherCounts, YEAR_REVIEW_THRESHOLDS.publisherMinFinished);

  const isFull =
    activeMonths.size >= YEAR_REVIEW_THRESHOLDS.fullMinActiveMonths && finished >= YEAR_REVIEW_THRESHOLDS.fullMinFinished;

  return {
    kind: "ready",
    year,
    format: isFull ? "full" : "debut",
    arrivalMonth,
    arrivedAfterYear,
    activeMonthCount: activeMonths.size,
    volume: { finished, pages, withoutPageCount, undatedFinished },
    categories: { counts, points, top: topCategory },
    months: yearMonths,
    bestMonthByFinished,
    bestMonthByScore,
    score,
    pile: {
      start: pileStart,
      end: pileStart + pileEntries - pileExitsRead - pileDisposals - pileUndatedExits,
      entries: pileEntries,
      exitsRead: pileExitsRead,
      disposals: pileDisposals,
      borrowedRead,
      borrowedFromLibrary: borrowedByLender.library,
      topLender: topLenderOf(lentBooks),
      undatedExits: pileUndatedExits,
    },
    topRated:
      topRating === null
        ? null
        : {
            rating: topRating,
            readings: topRatedReadings.sort(
              (left, right) => compareIsoDates(right.finishedAt, left.finishedAt) || compareText(left.title, right.title),
            ),
          },
    picks,
    yearWork: resolveYearWork(picks, facts.yearWork),
    series:
      topSeries === null
        ? null
        : { name: topSeries.name, readThisYear: topSeries.count, readTotal: seriesBooksEver.get(topSeries.name)?.size ?? topSeries.count },
    rhythm: { abandons: sumYear(events.abandonsByMonth), resumptions: sumYear(events.resumptionsByMonth) },
    publisher: topPublisher === null ? null : { name: topPublisher.name, count: topPublisher.count },
  };
}
