import { isInInventory } from "@/lib/library/derive-library";
import { compareText } from "@/lib/locale";
import { bookToMovement, finishedReadingsOf, inProgressReadingsOf } from "@/lib/pal/derive-pal";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { OWN_BOOK_SEARCH_FIELDS, type OwnBookSearchFields, type SearchFields } from "@/lib/search/entry-search";
import type { BookCategory } from "@/lib/scoring/types";
import type { Database } from "@/lib/supabase/database.types";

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
  readings: Pick<Tables["readings"]["Row"], "status" | "finished_at" | "deleted_at">[] | null;
  purchases: Pick<Tables["purchases"]["Row"], "purchased_at" | "deleted_at">[] | null;
  ownerships: Pick<Tables["ownerships"]["Row"], "owned_since" | "disposed_at" | "deleted_at">[] | null;
};

/**
 * Où en est un livre, vu de la loupe. Dans l'inventaire : en cours, dans la
 * pile (LA règle de pile, `bookToMovement`), lu, ou possédé sans être en pile.
 * Hors inventaire : l'emprunt (lu ou non) et le livre cédé. L'envie (lot 3,
 * #384) sera un état de plus — jamais de l'inventaire.
 */
export type OwnBookState = "reading" | "pile" | "read" | "owned" | "borrowed-read" | "borrowed" | "disposed";

/** L'ordre d'affichage : ce qu'on lit, ce qui attend, ce qui est fait, puis l'histoire. */
export const OWN_BOOK_STATE_ORDER: readonly OwnBookState[] = [
  "reading",
  "pile",
  "read",
  "owned",
  "borrowed-read",
  "borrowed",
  "disposed",
];

export type SearchEntry = OwnBookSearchFields & {
  bookId: string;
  seriesId: string | null;
  /** Le nom de la série au référentiel — il peut différer du `series_name` du livre. */
  referenceSeriesName: string | null;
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
export function deriveOwnBookState(row: Pick<SearchBookRow, "readings" | "purchases" | "ownerships">): OwnBookState | null {
  const readings = (row.readings ?? [])
    .filter((reading) => reading.deleted_at === null)
    .map((reading) => ({ status: reading.status, finishedAt: reading.finished_at, deletedAt: reading.deleted_at }));
  const purchases = (row.purchases ?? []).filter((purchase) => purchase.deleted_at === null);
  const ownerships = (row.ownerships ?? []).filter((ownership) => ownership.deleted_at === null);
  const isFinished = finishedReadingsOf(readings).length > 0;

  if (inProgressReadingsOf(readings).length > 0) return "reading";

  if (isInInventory(row)) {
    const movement = bookToMovement({
      purchases: purchases.map((purchase) => ({ purchasedAt: purchase.purchased_at, deletedAt: purchase.deleted_at })),
      readings,
      ownerships: ownerships.map((ownership) => ({
        ownedSince: ownership.owned_since,
        disposedAt: ownership.disposed_at,
        deletedAt: ownership.deleted_at,
      })),
    });
    if (movement !== null && !movement.exited) return "pile";
    return isFinished ? "read" : "owned";
  }

  // Hors inventaire : il a été à soi (un achat, une possession) — il est parti ;
  // sinon c'est un emprunt, s'il a au moins une lecture.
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
      isInInventory: isInInventory(row),
      hasReadings: (row.readings ?? []).some((reading) => reading.deleted_at === null),
    });
  }
  return entries;
}

/**
 * Les champs de LA recherche commune, plus le nom de série du référentiel :
 * « Blake et Mortimer » trouve le tome rangé « Blake & Mortimer » par sa
 * notice. Même prédicat, un texte de plus.
 */
export const SEARCH_ENTRY_FIELDS: SearchFields<SearchEntry> = {
  ...OWN_BOOK_SEARCH_FIELDS,
  seriesName: (entry) =>
    [entry.seriesName, entry.referenceSeriesName]
      .filter((name, index, names): name is string => name !== null && names.indexOf(name) === index)
      .join(" ") || null,
};

/** Une série remonte dès que DEUX de ses tomes répondent — le seuil d'apparition des séries (§4.17). */
export const MIN_MATCHING_VOLUMES_FOR_SERIES = 2;

/** Les états qu'une série affiche (lus + pile) : un tome cédé ne fait pas une série à suivre (review #295). */
const COUNTS_IN_SERIES: ReadonlySet<OwnBookState> = new Set(["reading", "pile", "read", "owned", "borrowed-read", "borrowed"]);

export type SeriesSummary = { read: number; pile: number };

export type SearchResult =
  | {
      kind: "series";
      seriesId: string;
      name: string;
      coverUrl: string | null;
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

/**
 * Range les réponses : d'abord les séries (deux tomes trouvés ou plus, ses
 * tomes rangés DANS sa ligne), puis les livres, par état, puis par série et
 * numéro, puis par titre. `allEntries` donne le résumé de chaque série — lus
 * et dans la pile sur TOUTE la série, pas sur les seuls tomes trouvés.
 */
export function groupSearchResults(matches: readonly SearchEntry[], allEntries: readonly SearchEntry[]): SearchResult[] {
  const volumesBySeries = new Map<string, SearchEntry[]>();
  for (const entry of matches) {
    if (entry.seriesId === null || entry.referenceSeriesName === null || !COUNTS_IN_SERIES.has(entry.state)) continue;
    const volumes = volumesBySeries.get(entry.seriesId) ?? [];
    volumes.push(entry);
    volumesBySeries.set(entry.seriesId, volumes);
  }
  const foldedSeries = new Map([...volumesBySeries].filter(([, volumes]) => volumes.length >= MIN_MATCHING_VOLUMES_FOR_SERIES));

  const summaries = new Map<string, SeriesSummary>();
  for (const entry of allEntries) {
    if (entry.seriesId === null || !foldedSeries.has(entry.seriesId)) continue;
    const summary = summaries.get(entry.seriesId) ?? { read: 0, pile: 0 };
    if (entry.state === "read" || entry.state === "borrowed-read") summary.read += 1;
    if (entry.state === "pile" || entry.state === "reading") summary.pile += 1;
    summaries.set(entry.seriesId, summary);
  }

  const seriesResults: SearchResult[] = [...foldedSeries]
    .map(([seriesId, volumes]) => {
      const sorted = [...volumes].sort(byVolumeThenTitle);
      return {
        kind: "series" as const,
        seriesId,
        name: sorted[0].referenceSeriesName as string,
        coverUrl: sorted.find((volume) => volume.coverUrl !== null)?.coverUrl ?? null,
        matchingVolumes: sorted,
        summary: summaries.get(seriesId) ?? { read: 0, pile: 0 },
      };
    })
    .sort((left, right) => compareText(left.name, right.name));

  const bookResults: SearchResult[] = matches
    .filter((entry) => entry.seriesId === null || !foldedSeries.has(entry.seriesId) || !COUNTS_IN_SERIES.has(entry.state))
    .sort(
      (left, right) =>
        stateRank(left.state) - stateRank(right.state) ||
        compareText(left.seriesName ?? "", right.seriesName ?? "") ||
        byVolumeThenTitle(left, right),
    )
    .map((entry) => ({ kind: "book" as const, entry }));

  return [...seriesResults, ...bookResults];
}
