/**
 * La progression dans une série — lus · dans la pile · total (lot A de
 * l'epic #289, specs §4.17). Module PUR : les faits entrent (livres reliés à
 * une série, leurs lectures, achats, possessions ; le fait de série déclaré ;
 * l'indice GCD), la progression sort. Rien n'est stocké : la même règle de
 * pile que la PAL (`derivePileStatus`, §4.6/§4.13) dit qui est « dans la
 * pile », une lecture terminée dit qui est « lu ».
 *
 * Le principe qui gouverne tout : un tome faux serait pire qu'un tome absent.
 * Dès qu'un tome LU n'a pas de numéro exploitable, la jauge et le suivant se
 * taisent (« ≈ approximatif ») plutôt que de mentir.
 */

import type { BookCategory } from "@/lib/scoring/types";
import {
  activeOwnershipOf,
  activePurchasesOf,
  derivePileStatus,
  finishedReadingsOf,
  isInPileNow,
  type OwnershipFact,
  type PurchaseFact,
  type ReadingFact,
} from "@/lib/pal/derive-pal";
import { appDateOfTimestamp } from "@/lib/dates";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { compareText } from "@/lib/locale";

/** Priorité des sources (§4.17-4) : humain > AniList > GCD. */
export type SeriesFactSource = "human" | "gcd" | "anilist";

/** La ligne du référentiel partagé, telle que la page la lit. */
export type SeriesFact = {
  id: string;
  name: string;
  category: BookCategory;
  totalVolumes: number | null;
  isOngoing: boolean;
  factDeclaredBy: string | null;
  factDeclaredAt: string | null;
  /** Qui a posé le fait : un membre, la synchronisation GCD, ou AniList pour le manga (#304). */
  factSource: SeriesFactSource;
  /** La dernière déclaration humaine, conservée quand une source a remplacé le fait (#317) — pour « Garder N ». */
  humanTotalVolumes: number | null;
  humanIsOngoing: boolean | null;
  humanDeclaredBy: string | null;
  humanDeclaredAt: string | null;
  /** Verrouillé : déclaré par-dessus une source, plus aucune source ne repasse (#317). */
  factLockedAt: string | null;
  /** Une source dit la même chose que le fait humain courant (#317). */
  factConfirmedBy: Exclude<SeriesFactSource, "human"> | null;
};

/** Un livre de l'utilisateur relié à une série, avec ses faits. */
export type SeriesBookFact = {
  id: string;
  seriesId: string;
  title: string;
  /** La catégorie du LIVRE — la série affiche celle de la majorité (review #295 : `series.category` n'est jamais révisée). */
  category: BookCategory;
  issueNumber: string | null;
  coverUrl: string | null;
  /** L'éditeur du livre — la fiche s'en sert pour dire POURQUOI aucune source ne connaît la série (#307). */
  publisher: string | null;
  purchases: PurchaseFact[];
  readings: ReadingFact[];
  ownerships: OwnershipFact[];
  /** Une envie OUVERTE sur ce livre (#384, §4.22) : ni comptée, ni manquante — affichée « ♡ Envie ». */
  isWished: boolean;
};

/**
 * Lu · dans la pile · en envie · rien. L'envie ne vaut que pour un tome ni lu ni
 * dans la pile : un emprunt lu puis convoité reste « lu » pour sa série.
 */
export type SeriesVolumeState = "read" | "pile" | "wish" | "other";

/**
 * Un plancher vivant (§4.17-4, #299) : le plus grand numéro connu chez une
 * source — notre import GCD, ou une édition déposée à la BnF (`label` =
 * l'éditeur). Jamais une vérité : il pré-remplit et signale, c'est tout.
 */
export type KnownMax = { source: "gcd" | "bnf"; value: number; label: string | null };

export type SeriesVolume = {
  bookId: string;
  title: string;
  coverUrl: string | null;
  /** Le numéro canonique, ou `null` quand il n'est pas exploitable. */
  number: number | null;
  state: SeriesVolumeState;
};

export type SeriesNext =
  /** Le prochain à lire est dans la pile. */
  | { kind: "read-next"; number: number; bookId: string }
  /** Le prochain à lire n'est pas possédé. */
  | { kind: "missing"; number: number }
  /** Le prochain à lire est sur la liste d'envies (#384) : jamais « il te manque ». */
  | { kind: "wished"; number: number; bookId: string }
  /** Parution en cours, tout ce qui est paru et connu est lu (#307). */
  | { kind: "up-to-date" }
  /** Total déclaré atteint. */
  | { kind: "complete" };

export type SeriesStatus = "in-progress" | "up-to-date" | "complete" | "unknown-total" | "approximate";

export type SeriesProgress = {
  seriesId: string;
  name: string;
  category: BookCategory;
  read: number;
  pile: number;
  /** Tomes en envie (#384) — affichés, jamais comptés dans le seuil ni dans les manquants. */
  wished: number;
  /** Tomes LUS sans numéro exploitable — au premier, la progression se tait. */
  unnumberedRead: number;
  readNumbers: number[];
  pileNumbers: number[];
  totalVolumes: number | null;
  isOngoing: boolean;
  factDeclaredBy: string | null;
  factDeclaredAt: string | null;
  factSource: SeriesFactSource;
  humanTotalVolumes: number | null;
  humanIsOngoing: boolean | null;
  humanDeclaredBy: string | null;
  humanDeclaredAt: string | null;
  factLockedAt: string | null;
  factConfirmedBy: Exclude<SeriesFactSource, "human"> | null;
  /**
   * L'éditeur majoritaire des tomes de l'utilisateur, valeur BRUTE du livre
   * (« Panini comics (Nice) » et « Panini France (Nice) » sont deux valeurs) —
   * un indice pour les textes, jamais une famille d'éditeur (review #310).
   */
  publisher: string | null;
  /** Les planchers vivants (§4.17-4, #299) : GCD et éditions BnF, du plus grand au plus petit. */
  knownMax: KnownMax[];
  /** La grille des tomes va de 1 à là : le total déclaré, sinon le plus grand entre possédé et plancher (#307). */
  gridMax: number;
  /**
   * Les tomes 1..gridMax ni lus, ni dans la pile, ni en envie (#384 : une envie
   * ne manque pas) — `null` quand rien ne dit ce qui existe (ni total déclaré,
   * ni plancher) : on ne sait pas ce qui manque.
   */
  missing: number | null;
  next: SeriesNext | null;
  status: SeriesStatus;
  /** Le seuil d'apparition (§4.17-6) : deux livres, ou un fait déclaré — jamais une série d'envies seules (#384). */
  isVisible: boolean;
  /**
   * Rien n'y est à l'utilisateur — tous ses tomes sont des envies (#384), ou il
   * n'en a aucun qui laisse une trace (que des emprunts, #164) : la série
   * n'apparaît nulle part, même repliée.
   */
  isWishOnly: boolean;
  /** Rien de lu, des tomes dans la pile (#323) : « à commencer », en tête du segment. */
  isNotStarted: boolean;
  volumes: SeriesVolume[];
};

/** Deux livres, ou un livre et un fait — humain ou posé par une source — ou un livre et un plancher (§4.17-6, décisions du 14/09/2026). */
export const MIN_BOOKS_TO_SHOW_SERIES = 2;

/**
 * Au-delà, un plancher n'est pas une série mais une erreur de saisie chez la
 * source (la RPC GCD accepte cinq chiffres) : il ne borne pas la grille — la
 * même limite que `sync_series_facts_from_gcd` (review #310).
 */
export const MAX_PLAUSIBLE_VOLUMES = 5000;

/**
 * L'état d'un tome VU DE SA SÉRIE — lu (toute lecture finie, même cédé ou
 * emprunté), dans la pile (la règle de pile partagée), en envie (#384), ou
 * rien. Exporté pour que la loupe (#382) résume une série exactement comme sa fiche.
 */
export const seriesVolumeState = (
  book: Pick<SeriesBookFact, "purchases" | "readings" | "ownerships" | "isWished">,
): SeriesVolumeState => {
  if (finishedReadingsOf(book.readings).length > 0) return "read";
  const ownership = activeOwnershipOf(book.ownerships);
  const status = derivePileStatus({
    purchaseDates: activePurchasesOf(book.purchases).map((purchase) => purchase.purchasedAt),
    // Sans lecture finie (cf. ci-dessus), le jour de déclaration ne décide de rien (#378) : on le passe pour la forme.
    ownership: ownership
      ? {
          ownedSince: ownership.ownedSince,
          disposedAt: ownership.disposedAt,
          declaredOn: appDateOfTimestamp(ownership.declaredAt),
          reopenedAfter: ownership.reopenedAfter,
        }
      : null,
    // Aucune lecture finie ici (retour anticipé ci-dessus) : ni fin, ni lecture du jour.
    finishedDates: [],
    sameDayReadDates: [],
    hasUndatedFinish: false,
  });
  if (isInPileNow(status)) return "pile";
  return book.isWished ? "wish" : "other";
};

/**
 * Un livre SANS AUCUNE trace — ni achat, ni lecture, ni possession (même
 * close), ni envie ouverte — n'est pas un tome de sa série : l'emprunt en cours
 * (#164 : il n'est sur aucune autre surface que le segment « Emprunts »),
 * l'emprunt rendu sans être lu, la fiche d'un achat annulé. Compté « rien », il
 * rendait sa série visible dès qu'un fait ou un plancher existait (review #425,
 * B1 : un One Piece emprunté, 107 tomes « manquants » dont celui qu'on tient).
 */
const leavesATrace = (book: SeriesBookFact): boolean =>
  activePurchasesOf(book.purchases).length > 0 ||
  book.readings.some((reading) => reading.deletedAt === null) ||
  book.ownerships.some((ownership) => ownership.deletedAt === null) ||
  book.isWished;

const toVolume = (book: SeriesBookFact): SeriesVolume => {
  const parsed = parseVolumeNumber(book.issueNumber);
  return {
    bookId: book.id,
    title: book.title,
    coverUrl: book.coverUrl,
    number: parsed === null ? null : Number(parsed),
    state: seriesVolumeState(book),
  };
};

const sortedUnique = (numbers: number[]): number[] => [...new Set(numbers)].sort((left, right) => left - right);

/** La valeur majoritaire (égalité : la première rencontrée), `null` sans valeur. */
const majority = <T>(values: readonly (T | null)[]): T | null => {
  const counts = new Map<T, number>();
  for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: T | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
};

/** La catégorie de la majorité des tomes de l'utilisateur. */
const majorityCategory = (books: SeriesBookFact[]): BookCategory | null => majority(books.map((book) => book.category));

/**
 * Les tomes qui décident de la catégorie et de l'éditeur : les lus et ceux de la
 * pile — une envie à la catégorie devinée ne repeint pas la série (review #395,
 * N1). Sans eux (que des cédés), tous les tomes, comme avant.
 */
const decidingBooks = (books: SeriesBookFact[]): SeriesBookFact[] => {
  const counted = books.filter((book) => {
    const state = seriesVolumeState(book);
    return state === "read" || state === "pile";
  });
  return counted.length > 0 ? counted : books;
};

/** L'ordre de priorité d'un numéro porté par plusieurs fiches : ce qui est à soi avant ce qu'on convoite. */
const VOLUME_STATE_PRIORITY: Record<SeriesVolumeState, number> = { read: 0, pile: 1, wish: 2, other: 3 };

/**
 * Le tome affiché pour chaque numéro (review #395, M1) : deux fiches au même
 * numéro (une envie sans code puis le livre scanné, avant le rapprochement
 * #393), et c'est la plus avancée qui l'emporte — jamais l'ordre des `id`.
 */
export function volumeByNumberOf(volumes: readonly SeriesVolume[]): Map<number, SeriesVolume> {
  const byNumber = new Map<number, SeriesVolume>();
  for (const volume of volumes) {
    if (volume.number === null) continue;
    const current = byNumber.get(volume.number);
    if (current === undefined || VOLUME_STATE_PRIORITY[volume.state] < VOLUME_STATE_PRIORITY[current.state]) {
      byNumber.set(volume.number, volume);
    }
  }
  return byNumber;
}

/** La progression d'UNE série à partir de ses tomes chez l'utilisateur. */
export function deriveSeriesProgress(
  series: SeriesFact,
  allBooks: SeriesBookFact[],
  knownMax: readonly KnownMax[] = [],
): SeriesProgress {
  const books = allBooks.filter(leavesATrace);
  const volumes = books
    .map(toVolume)
    .sort((left, right) => (left.number ?? Number.MAX_SAFE_INTEGER) - (right.number ?? Number.MAX_SAFE_INTEGER));

  const readVolumes = volumes.filter((volume) => volume.state === "read");
  const pileVolumes = volumes.filter((volume) => volume.state === "pile");
  const wishVolumes = volumes.filter((volume) => volume.state === "wish");
  const unnumberedRead = readVolumes.filter((volume) => volume.number === null).length;
  const readNumbers = sortedUnique(readVolumes.flatMap((volume) => (volume.number === null ? [] : [volume.number])));
  const pileNumbers = sortedUnique(pileVolumes.flatMap((volume) => (volume.number === null ? [] : [volume.number])));
  // Les envies ne bornent pas la grille et ne comptent pas (§4.22) : elles s'y affichent si elle les atteint.
  const wishNumbers = sortedUnique(wishVolumes.flatMap((volume) => (volume.number === null ? [] : [volume.number])));
  const ownedMax = Math.max(0, ...readNumbers, ...pileNumbers);
  // Sans total déclaré, le plus grand plancher (GCD, édition BnF) borne la
  // grille : un tome paru et connu manque même si personne ne le possède
  // (#307, vécu sur Absolute Superman : tome 2 chez Urban, fiche arrêtée au 1).
  // Un plancher par édition peut être plus bas que le possédé : le max le neutralise.
  const floorMax = Math.max(0, ...knownMax.filter((known) => known.value <= MAX_PLAUSIBLE_VOLUMES).map((known) => known.value));
  const gridMax = series.totalVolumes ?? Math.max(ownedMax, floorMax);
  const hasFact = series.factDeclaredAt !== null;
  // Une envie ne manque pas (#384) : elle est connue, et choisie.
  const notMissing = new Set([...readNumbers, ...pileNumbers, ...wishNumbers]);
  // « Pas possédés » n'a de sens que si quelque chose dit ce qui existe : un
  // total déclaré, ou un plancher. Sinon on ne sait pas ce qui manque.
  const missing =
    series.totalVolumes === null && floorMax === 0
      ? null
      : Array.from({ length: gridMax }, (_, index) => index + 1).filter((number) => !notMissing.has(number)).length;

  const next = resolveNext({ series, readNumbers, pileNumbers, pileVolumes, wishVolumes, gridMax, unnumberedRead });
  // Aucun tome tracé (que des emprunts) compte comme « que des envies » : rien n'est à soi.
  const isWishOnly = wishVolumes.length === volumes.length;

  let status: SeriesStatus;
  if (unnumberedRead > 0) status = "approximate";
  else if (next?.kind === "complete") status = "complete";
  else if (next?.kind === "up-to-date") status = "up-to-date";
  else if (series.totalVolumes === null && !series.isOngoing) status = "unknown-total";
  else status = "in-progress";

  return {
    seriesId: series.id,
    name: series.name,
    category: majorityCategory(decidingBooks(books)) ?? series.category,
    read: readVolumes.length,
    pile: pileVolumes.length,
    wished: wishVolumes.length,
    unnumberedRead,
    readNumbers,
    pileNumbers,
    totalVolumes: series.totalVolumes,
    isOngoing: series.isOngoing,
    factDeclaredBy: series.factDeclaredBy,
    factDeclaredAt: series.factDeclaredAt,
    factSource: series.factSource,
    humanTotalVolumes: series.humanTotalVolumes,
    humanIsOngoing: series.humanIsOngoing,
    humanDeclaredBy: series.humanDeclaredBy,
    humanDeclaredAt: series.humanDeclaredAt,
    factLockedAt: series.factLockedAt,
    factConfirmedBy: series.factConfirmedBy,
    publisher: majority(decidingBooks(books).map((book) => book.publisher)),
    knownMax: [...knownMax].sort((left, right) => right.value - left.value),
    gridMax,
    missing,
    next,
    status,
    // Ce que la carte affiche (lus + pile) décide de l'apparition — deux tomes
    // cédés ne font pas une série à suivre (review #295). Un tome isolé y entre
    // dès qu'un fait existe, quelle qu'en soit la source (décision de Prem du
    // 14/09/2026 : « un bouquin d'une série dans la biblio doit suffire »), ou
    // dès qu'un plancher borne la grille (#307 : « il te manque le tome 2 » est
    // une information — Dungeon Crawler Carl, 1 lu, BnF en connaît 3). Seul un
    // tome dont personne ne sait rien reste replié.
    // Une envie ne compte pas dans le seuil (le compte ci-dessus l'ignore déjà),
    // et une série d'envies seules n'apparaît jamais, fait ou plancher compris
    // (tranché par Prem le 27/12/2026, §4.22).
    isVisible: !isWishOnly && (readVolumes.length + pileVolumes.length >= MIN_BOOKS_TO_SHOW_SERIES || hasFact || floorMax > 0),
    isWishOnly,
    isNotStarted: readVolumes.length === 0 && pileVolumes.length > 0,
    volumes,
  };
}

/**
 * Le tome suivant = le plus petit numéro non lu (règle de #30, §4.17-8) :
 * « à lire » s'il est dans la pile, « sur ta liste » s'il est en envie (#384 :
 * jamais « il te manque »), « il te manque » sinon — jusqu'à gridMax,
 * donc jusqu'au plancher d'une source quand rien n'est déclaré (#307). Silence
 * si un tome lu n'a pas de numéro. « Complète » seulement avec un total
 * déclaré ; « À jour » seulement en parution en cours, quand tout ce qui est
 * paru et connu est lu.
 */
function resolveNext(input: {
  series: SeriesFact;
  readNumbers: number[];
  pileNumbers: number[];
  pileVolumes: SeriesVolume[];
  wishVolumes: SeriesVolume[];
  gridMax: number;
  unnumberedRead: number;
}): SeriesNext | null {
  const { series, readNumbers, pileNumbers, pileVolumes, wishVolumes, gridMax, unnumberedRead } = input;
  if (unnumberedRead > 0) return null;

  const read = new Set(readNumbers);
  const inPile = new Set(pileNumbers);
  // « Complète » = les tomes 1..total sont lus. Un tome 0 (prologue, #0 des
  // comics) ne compte pas dans le total (review #295).
  const totalVolumes = series.totalVolumes;
  if (totalVolumes !== null && readNumbers.filter((number) => number >= 1 && number <= totalVolumes).length >= totalVolumes) {
    return { kind: "complete" };
  }
  for (let number = 1; number <= gridMax; number += 1) {
    if (read.has(number)) continue;
    if (inPile.has(number)) {
      const volume = pileVolumes.find((candidate) => candidate.number === number);
      return { kind: "read-next", number, bookId: volume?.bookId ?? "" };
    }
    const wished = wishVolumes.find((candidate) => candidate.number === number);
    if (wished) return { kind: "wished", number, bookId: wished.bookId };
    return { kind: "missing", number };
  }
  // Tout est lu jusqu'au bout de la grille, et le tome d'après est en envie
  // (Blacksad : 6 lus, le T.7 convoité) : c'est lui, le suivant — sans que
  // l'envie ait élargi la grille, donc sans « il te manque » entre les deux.
  const wishedAfter = wishVolumes.find((candidate) => candidate.number === gridMax + 1);
  if (wishedAfter) return { kind: "wished", number: gridMax + 1, bookId: wishedAfter.bookId };
  if (series.isOngoing && pileVolumes.length === 0) return { kind: "up-to-date" };
  return null;
}

/** La moisson pour les Stats (lot C, maquette cadran B) : compteurs, dette, à lire ensuite. */
export type SeriesSummary = {
  inProgress: number;
  upToDate: number;
  complete: number;
  /** Les tomes possédés pas lus, toutes séries visibles confondues. */
  debt: number;
  /** Les plus grosses dettes, décroissantes. */
  topDebt: { seriesId: string; name: string; pile: number }[];
  /** Les tomes suivants connus — dans la pile ou à acheter. */
  nextToRead: { seriesId: string; name: string; coverUrl: string | null; next: Extract<SeriesNext, { kind: "read-next" | "missing" }>; read: number; totalVolumes: number | null }[];
};

export const SERIES_SUMMARY_LIST_LIMIT = 5;

/** Agrège une liste déjà filtrée au seuil (`deriveSeries`) — pur, borné. */
export function summarizeSeries(list: readonly SeriesProgress[]): SeriesSummary {
  const counted = (status: SeriesStatus) => list.filter((progress) => progress.status === status).length;
  const nextToRead = list.flatMap((progress) => {
    const next = progress.next;
    if (next === null || (next.kind !== "read-next" && next.kind !== "missing")) return [];
    const cover = progress.volumes.find((volume) => volume.state === "read" || volume.state === "pile")?.coverUrl ?? null;
    return [{ seriesId: progress.seriesId, name: progress.name, coverUrl: cover, next, read: progress.read, totalVolumes: progress.totalVolumes }];
  });
  return {
    inProgress: counted("in-progress") + counted("unknown-total") + counted("approximate"),
    upToDate: counted("up-to-date"),
    complete: counted("complete"),
    debt: list.reduce((sum, progress) => sum + progress.pile, 0),
    topDebt: list
      .filter((progress) => progress.pile > 0)
      .slice()
      .sort((left, right) => right.pile - left.pile || compareText(left.name, right.name))
      .slice(0, SERIES_SUMMARY_LIST_LIMIT)
      .map((progress) => ({ seriesId: progress.seriesId, name: progress.name, pile: progress.pile })),
    // Ceux qui sont dans la pile d'abord (on peut lire ce soir), puis les manquants.
    nextToRead: nextToRead
      .sort((left, right) => Number(right.next.kind === "read-next") - Number(left.next.kind === "read-next"))
      .slice(0, SERIES_SUMMARY_LIST_LIMIT),
  };
}

/** Les livres « à lire ensuite » déjà dans la pile — le vivier du mode « on continue une série » de la roulette (§4.16). */
export function nextInPileBookIds(list: readonly SeriesProgress[]): Set<string> {
  return new Set(list.flatMap((progress) => (progress.next?.kind === "read-next" ? [progress.next.bookId] : [])));
}

/** L'ordre des groupes du segment (ordre de Prem, #325) : en cours (à déclarer et approximatif compris), à commencer, à jour, complètes. */
const listRank = (progress: Pick<SeriesProgress, "status" | "isNotStarted">): number => {
  if (progress.isNotStarted) return 1;
  if (progress.status === "up-to-date") return 2;
  if (progress.status === "complete") return 3;
  return 0;
};

/** Toutes les séries de l'utilisateur, triées par groupe puis par dette décroissante (la plus grosse dette d'abord — c'est elle qu'on vient regarder). */
export function deriveSeries(
  seriesList: SeriesFact[],
  books: SeriesBookFact[],
  knownMaxBySeriesId: ReadonlyMap<string, readonly KnownMax[]> = new Map(),
  options: { includeHidden?: boolean } = {},
): SeriesProgress[] {
  const booksBySeries = new Map<string, SeriesBookFact[]>();
  for (const book of books) booksBySeries.set(book.seriesId, [...(booksBySeries.get(book.seriesId) ?? []), book]);

  return seriesList
    .map((series) =>
      deriveSeriesProgress(series, booksBySeries.get(series.id) ?? [], knownMaxBySeriesId.get(series.id) ?? []),
    )
    // Les séries sous le seuil (un tome, aucun fait) sortent par défaut ; le
    // segment les demande pour les replier en bas — sinon un tome isolé n'a
    // aucune porte vers sa fiche, donc aucun moyen d'être déclaré (vécu sur
    // Dungeon Crawler Carl, 14/09/2026).
    // Une série d'envies seules n'a même pas de place repliée (#384) : rien n'est à toi.
    .filter((progress) => !progress.isWishOnly && (options.includeHidden || progress.isVisible))
    .sort(
      (left, right) =>
        Number(right.isVisible) - Number(left.isVisible) ||
        // Par groupe (#325, ordre de Prem) : en cours, à commencer, à jour,
        // complètes — « Toutes » montre d'abord ce qui reste à lire ; puis la dette.
        listRank(left) - listRank(right) ||
        right.pile - left.pile ||
        right.read - left.read ||
        compareText(left.name, right.name),
    );
}
