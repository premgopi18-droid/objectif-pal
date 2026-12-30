import { isInInventory } from "@/lib/library/derive-library";
import { compareText } from "@/lib/locale";
import {
  bookToMovement,
  finishedReadingsOf,
  inProgressReadingsOf,
  ownershipFactOf,
  readingFactOf,
  type OwnershipRow,
  type ReadingRow,
} from "@/lib/pal/derive-pal";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { parseSearchQuery, type OwnBookSearchFields } from "@/lib/search/entry-search";
import { MIN_BOOKS_TO_SHOW_SERIES, seriesVolumeState, type SeriesVolumeState } from "@/lib/series/derive-series";
import type { BookCategory } from "@/lib/scoring/types";
import type { Database } from "@/lib/supabase/database.types";
import { isLoanOpen, type LoanEmbedRow } from "@/lib/loans/open-loan";
import { isWishOpen, type WishEmbedRow } from "@/lib/wishlist/open-wish";

/**
 * La loupe (#382, specs §12) — chercher dans TOUS ses livres d'un coup, sur
 * l'appareil. Logique PURE, testée : la page charge les lignes, ce module en
 * fait des entrées d'index (l'état de chaque livre, dérivé par les règles
 * PARTAGÉES), puis range les réponses. Le filtrage lui-même est celui de toutes
 * les listes (`buildSearchIndex` / `searchIndex`).
 */

type Tables = Database["public"]["Tables"];

/** Exactement la forme de la requête de `/recherche`. */
export type SearchBookRow = Pick<
  Tables["books"]["Row"],
  | "id"
  | "title"
  | "series_name"
  | "series_id"
  | "issue_number"
  | "category"
  | "cover_url"
  | "authors"
  | "publisher"
  | "isbn"
  | "barcode_raw"
> & {
  /** La série du référentiel partagé, embarquée (plusieurs-à-un : jamais plafonnée). */
  series: Pick<Tables["series"]["Row"], "name"> | null;
  readings: ReadingRow[] | null;
  purchases: Pick<Tables["purchases"]["Row"], "purchased_at" | "deleted_at">[] | null;
  ownerships: OwnershipRow[] | null;
  /** Les envies du livre (#384) : une ouverte, et le livre hors inventaire s'affiche « ♡ Envie ». */
  wishlist_items: WishEmbedRow[] | null;
  /** Les emprunts du livre (#164) : un ouvert, et le livre hors inventaire s'affiche « Emprunté · à lire ». */
  loans: LoanEmbedRow[] | null;
};

/**
 * Où en est un livre, vu de la loupe. Dans l'inventaire : en cours, dans la
 * pile (LA règle de pile, `bookToMovement`), lu, ou possédé sans être en pile.
 * Hors inventaire : l'emprunt en cours (#164 — le livre est entre mes mains,
 * à lire), l'envie (#384 — ce qu'on convoite aujourd'hui l'emporte sur
 * l'histoire : un emprunt lu, un livre cédé, puis convoité), l'emprunt passé
 * (lu ou non) et le livre cédé.
 */
export type OwnBookState = "reading" | "pile" | "read" | "owned" | "on-loan" | "wish" | "borrowed-read" | "borrowed" | "disposed";

/** L'ordre d'affichage : ce qu'on lit, ce qui attend, ce qui est fait, puis l'histoire. */
export const OWN_BOOK_STATE_ORDER: readonly OwnBookState[] = [
  "reading",
  "pile",
  "read",
  "owned",
  "on-loan",
  "wish",
  "borrowed-read",
  "borrowed",
  "disposed",
];

export type SearchEntry = OwnBookSearchFields & {
  bookId: string;
  seriesId: string | null;
  /**
   * Le tome VU DE SA SÉRIE (lu · pile · envie · rien), par la règle de la fiche série
   * elle-même (`seriesVolumeState`) : le résumé d'une ligne de série et son
   * repli ne redéduisent rien de `state` (review #385, B1).
   */
  seriesVolumeState: SeriesVolumeState;
  category: BookCategory;
  coverUrl: string | null;
  state: OwnBookState;
  /** La fiche vit dans « Tous » de la Biblio — sinon au Journal, s'il a des lectures. */
  isInInventory: boolean;
  hasReadings: boolean;
};

/**
 * L'état d'UN livre, par les règles partagées seulement : `isInInventory`
 * (la Biblio, le scan) et `bookToMovement` (la Pile, les Stats). `null` = une
 * fiche sans trace, qui n'est plus à personne : la loupe ne la montre pas.
 */
export function deriveOwnBookState(
  row: Pick<SearchBookRow, "readings" | "purchases" | "ownerships" | "wishlist_items" | "loans">,
): OwnBookState | null {
  const readings = (row.readings ?? [])
    .filter((reading) => reading.deleted_at === null)
    .map(readingFactOf);
  const purchases = (row.purchases ?? []).filter((purchase) => purchase.deleted_at === null);
  const ownerships = (row.ownerships ?? []).filter((ownership) => ownership.deleted_at === null);
  const isFinished = finishedReadingsOf(readings).length > 0;

  if (inProgressReadingsOf(readings).length > 0) return "reading";

  if (isInInventory(row)) {
    const movement = bookToMovement({
      purchases: purchases.map((purchase) => ({ purchasedAt: purchase.purchased_at, deletedAt: purchase.deleted_at })),
      readings,
      ownerships: ownerships.map(ownershipFactOf),
    });
    if (movement !== null && !movement.exited) return "pile";
    return isFinished ? "read" : "owned";
  }

  // Hors inventaire : entre mes mains d'abord (l'emprunt en cours, #164), puis
  // convoité (#384) ; sinon il a été à soi (un achat, une possession) — il est
  // parti ; sinon c'est un emprunt passé, s'il a au moins une lecture.
  if (isLoanOpen(row.loans)) return "on-loan";
  if (isWishOpen(row.wishlist_items)) return "wish";
  if (purchases.length > 0 || ownerships.length > 0) return "disposed";
  if (isFinished) return "borrowed-read";
  if (readings.length > 0) return "borrowed";
  return null;
}

export function deriveSearchEntries(rows: readonly SearchBookRow[]): SearchEntry[] {
  const entries: SearchEntry[] = [];
  for (const row of rows) {
    const state = deriveOwnBookState(row);
    if (state === null) continue;
    const readings = (row.readings ?? []).filter((reading) => reading.deleted_at === null);
    entries.push({
      bookId: row.id,
      title: row.title,
      seriesName: row.series_name,
      seriesId: row.series_id,
      referenceSeriesName: row.series?.name ?? null,
      issueNumber: row.issue_number,
      authors: row.authors,
      publisher: row.publisher,
      isbn: row.isbn,
      barcode: row.barcode_raw,
      category: row.category,
      coverUrl: row.cover_url,
      state,
      seriesVolumeState: seriesVolumeState({
        readings: readings.map(readingFactOf),
        purchases: (row.purchases ?? [])
          .filter((purchase) => purchase.deleted_at === null)
          .map((purchase) => ({ purchasedAt: purchase.purchased_at, deletedAt: purchase.deleted_at })),
        ownerships: (row.ownerships ?? [])
          .filter((ownership) => ownership.deleted_at === null)
          .map(ownershipFactOf),
        isWished: isWishOpen(row.wishlist_items),
      }),
      isInInventory: isInInventory(row),
      hasReadings: readings.length > 0,
    });
  }
  return entries;
}

/**
 * Ce que la fiche série compte (lus + pile, §4.17) — la même règle que son
 * seuil `isVisible` : un tome qui n'est ni l'un ni l'autre (cédé non lu,
 * emprunt abandonné, envie — #384) ne fait pas une série (review #295, review #385 S1).
 */
const countsInSeries = (entry: SearchEntry): boolean =>
  entry.seriesVolumeState === "read" || entry.seriesVolumeState === "pile";

export type SeriesSummary = { read: number; pile: number };

export type SearchResult =
  | {
      kind: "series";
      seriesId: string;
      name: string;
      coverUrl: string | null;
      /** Le tome qui prête sa couverture — `BookCover` s'en sert pour la réparer. */
      coverBookId: string | null;
      /** Les tomes qui répondent, rangés par numéro. */
      matchingVolumes: SearchEntry[];
      /** Toute la série chez soi, pas seulement les tomes trouvés. */
      summary: SeriesSummary;
    }
  | { kind: "book"; entry: SearchEntry };

const volumeOrder = (entry: SearchEntry): number => {
  const volume = parseVolumeNumber(entry.issueNumber);
  return volume === null ? Number.POSITIVE_INFINITY : Number(volume);
};

const byVolumeThenTitle = (left: SearchEntry, right: SearchEntry): number =>
  volumeOrder(left) - volumeOrder(right) || compareText(left.title, right.title);

const stateRank = (state: OwnBookState): number => OWN_BOOK_STATE_ORDER.indexOf(state);

/** Les numéros tapés en toutes lettres de chiffres (« one piece 10 » → « 10 »), sous la forme de `parseVolumeNumber`. */
function typedVolumeNumbers(searchText: string): Set<string> {
  const query = parseSearchQuery(searchText);
  if (query.kind !== "words") return new Set();
  return new Set(query.words.filter((word) => /^\d+$/.test(word)).map((word) => String(Number(word))));
}

/**
 * Range les réponses :
 * 1. les tomes dont le NUMÉRO est tapé tel quel (« one piece 10 » → le T.10) :
 *    la réponse précise, jamais avalée par la ligne de sa série (review #385, I2) ;
 * 2. les séries — deux tomes trouvés ou plus, rangés DANS sa ligne ;
 * 3. les autres livres, par état, puis par série et numéro, puis par titre.
 * `allEntries` donne le résumé de chaque série — lus et dans la pile sur TOUTE
 * la série, exactement comme sa fiche (`seriesVolumeState`).
 */
export function groupSearchResults(
  matches: readonly SearchEntry[],
  allEntries: readonly SearchEntry[],
  searchText: string,
): SearchResult[] {
  const typedNumbers = typedVolumeNumbers(searchText);
  const isTypedVolume = (entry: SearchEntry): boolean => {
    const volume = parseVolumeNumber(entry.issueNumber);
    return volume !== null && typedNumbers.has(volume);
  };

  const volumesBySeries = new Map<string, SearchEntry[]>();
  for (const entry of matches) {
    if (entry.seriesId === null || entry.referenceSeriesName === null || !countsInSeries(entry) || isTypedVolume(entry)) continue;
    const volumes = volumesBySeries.get(entry.seriesId) ?? [];
    volumes.push(entry);
    volumesBySeries.set(entry.seriesId, volumes);
  }
  const foldedSeries = new Map([...volumesBySeries].filter(([, volumes]) => volumes.length >= MIN_BOOKS_TO_SHOW_SERIES));
  const isFolded = (entry: SearchEntry): boolean =>
    entry.seriesId !== null && foldedSeries.get(entry.seriesId)?.includes(entry) === true;

  const summaries = new Map<string, SeriesSummary>();
  for (const entry of allEntries) {
    if (entry.seriesId === null || !foldedSeries.has(entry.seriesId)) continue;
    const summary = summaries.get(entry.seriesId) ?? { read: 0, pile: 0 };
    if (entry.seriesVolumeState === "read") summary.read += 1;
    if (entry.seriesVolumeState === "pile") summary.pile += 1;
    summaries.set(entry.seriesId, summary);
  }

  const seriesResults: SearchResult[] = [...foldedSeries]
    .map(([seriesId, volumes]) => {
      const sorted = [...volumes].sort(byVolumeThenTitle);
      const coverVolume = sorted.find((volume) => volume.coverUrl !== null) ?? null;
      return {
        kind: "series" as const,
        seriesId,
        name: sorted[0].referenceSeriesName as string,
        coverUrl: coverVolume?.coverUrl ?? null,
        coverBookId: coverVolume?.bookId ?? null,
        matchingVolumes: sorted,
        summary: summaries.get(seriesId) ?? { read: 0, pile: 0 },
      };
    })
    .sort((left, right) => compareText(left.name, right.name));

  const byStateThenSeries = (left: SearchEntry, right: SearchEntry): number =>
    stateRank(left.state) - stateRank(right.state) ||
    compareText(left.seriesName ?? "", right.seriesName ?? "") ||
    byVolumeThenTitle(left, right);
  const toBook = (entry: SearchEntry): SearchResult => ({ kind: "book", entry });

  const unfolded = matches.filter((entry) => !isFolded(entry));
  const typedVolumes = unfolded.filter(isTypedVolume).sort(byStateThenSeries).map(toBook);
  const otherBooks = unfolded.filter((entry) => !isTypedVolume(entry)).sort(byStateThenSeries).map(toBook);

  return [...typedVolumes, ...seriesResults, ...otherBooks];
}
