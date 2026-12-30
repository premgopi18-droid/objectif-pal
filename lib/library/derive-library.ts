import { bookToMovement, isReopenedByLaterPurchase, ownershipFactOf, readingFactOf, type OwnershipRow, type ReadingRow } from "@/lib/pal/derive-pal";
import { buildSearchIndex, OWN_BOOK_SEARCH_FIELDS, searchIndex, type SearchIndex } from "@/lib/search/entry-search";
import { sortEntriesBy, sortWrappedEntriesBy, type EntrySortFields, type EntrySortOption } from "@/lib/sort/entry-sort";
import type { BookCategory } from "@/lib/scoring/types";
import type { Database } from "@/lib/supabase/database.types";

/**
 * La Bibliothèque — TOUS les livres, pas leurs projections (issue #49) : le
 * journal montre les livres à travers leurs lectures, la PAL à travers leurs
 * achats — ici, la table `books` elle-même, y compris les livres sans aucune
 * trace active (l'angle mort qui a motivé le ticket). Logique PURE, testée ;
 * la page ne fait que charger.
 */

type Tables = Database["public"]["Tables"];

/** Exactement la forme de la requête de la page — types dérivés de la base, comme derivePal. */
export type LibraryBookRow = Pick<
  Tables["books"]["Row"],
  | "id"
  | "title"
  | "series_name"
  | "issue_number"
  | "category"
  | "cover_url"
  | "created_at"
  // Non affichés dans la liste — ils remplissent le formulaire d'édition (#100).
  | "authors"
  | "publisher"
  | "page_count"
  | "barcode_raw"
> & {
  /** Le verrou du choix de couverture (#275) — optionnel : les fixtures et les requêtes anciennes n'en ont pas. */
  cover_chosen_at?: string | null;
  /** La date de parution (#357) — optionnelle pour la même raison. */
  published_date?: string | null;
  /** La série du référentiel partagé (#291) — optionnel pour la même raison. */
  series_id?: string | null;
  /** L'ISBN, cherché par la loupe et la recherche de la liste (#382) — optionnel pour la même raison. */
  isbn?: string | null;
  /** La série au référentiel, en embed plusieurs-à-un (#382) — optionnelle pour la même raison. */
  series?: Pick<Tables["series"]["Row"], "name"> | null;
  // `finished_at` et `purchased_at` sont nécessaires au réducteur de pile
  // partagé (il raisonne sur des dates, pas sur des comptages).
  readings: Pick<Tables["readings"]["Row"], "status" | "started_at" | "finished_at" | "deleted_at">[] | null;
  purchases: Pick<Tables["purchases"]["Row"], "purchased_at" | "deleted_at">[] | null;
  ownerships?: OwnershipRow[] | null;
};

/**
 * L'état d'un livre VU DE L'INVENTAIRE (#152) : une lecture en cours domine ;
 * sinon déjà terminé ; sinon possédé non lu = « Dans la PAL » (§4.6 —
 * l'abandon n'en sort pas, une fiche sans lecture non plus). Trois états
 * seulement : dans un inventaire du possédé, « abandonné » et « sans
 * activité » sont des sous-cas de la pile — un possédé jamais fini est à
 * lire, point. Les cédés et les emprunts ne sont plus DANS la liste (#114,
 * #152) : leur histoire vit au Journal et au Bilan.
 */
export type LibraryStatus = "reading" | "finished" | "in-pile";

export type LibraryEntry = {
  bookId: string;
  title: string;
  seriesName: string | null;
  /** La série du référentiel partagé (#291), `null` tant que le livre n'y est pas relié. */
  seriesId: string | null;
  /** Son nom au référentiel — cherché par la recherche (#382). */
  referenceSeriesName: string | null;
  issueNumber: string | null;
  category: BookCategory;
  coverUrl: string | null;
  /** Daté = couverture CHOISIE par l'utilisateur (#275) ; la feuille s'en sert pour proposer le retour à l'automatique. */
  coverChosenAt: string | null;
  createdAt: string;
  status: LibraryStatus;
  /** Les traces actives — le geste « retirer » les annonce avant de masquer. */
  activeReadingCount: number;
  activePurchaseCount: number;
  /** Le livre est-il possédé aujourd'hui ? Sinon c'est un emprunt, ou un livre parti (#101). */
  isOwned: boolean;
  /** Les champs éditables (#100) — portés jusqu'au formulaire, jamais affichés en liste. */
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  /** La date de parution de l'édition (#357), ISO partiel — trie la liste et s'édite (#100). */
  publishedDate: string | null;
  /**
   * Un livre SANS code-barres ne peut pas être rescanné : l'édition est sa
   * seule voie de correction (#100). La vue s'en sert pour le dire.
   */
  hasBarcode: boolean;
  /** Les codes du livre, que la recherche compare en chiffres (#382). */
  barcode: string | null;
  isbn: string | null;
  /**
   * La DERNIÈRE activité du livre (#146) : max de la création de fiche, des
   * débuts/fins de lecture et des achats. C'est elle qui ordonne « Récents » —
   * la fiche créée avant-hier mais commencée hier remonte. Comparaison
   * lexicographique : dates ISO et timestamps se classent ensemble.
   */
  lastActivityAt: string;
};

/** Les faits minimaux de la règle d'inventaire — la forme des embeds PostgREST. */
export type InventoryFacts = {
  readings: ReadingRow[] | null;
  purchases: Pick<Tables["purchases"]["Row"], "purchased_at" | "deleted_at">[] | null;
  ownerships?: OwnershipRow[] | null;
};

/**
 * LA règle d'appartenance à l'inventaire (#152, #160) — écrite UNE fois,
 * consommée par la Biblio ET le scan (« Déjà dans ta bibliothèque »). Un livre
 * appartient à l'inventaire s'il est possédé (possession active, possession
 * close mais rachetée après sa cession — le filet #117, le MÊME prédicat que la
 * règle de pile, review #424 —, ou achat actif non cédé : la possession
 * déclarée fait autorité), OU s'il est en pile par le mouvement.
 * Une fiche qui existe SANS ça (emprunt lu, cédé, historique) n'est PAS
 * « ta bibliothèque » — c'était le mensonge du scan (#160, vu en prod).
 */
export function isInInventory(facts: InventoryFacts): boolean {
  const readings = (facts.readings ?? []).filter((reading) => reading.deleted_at === null);
  const purchases = (facts.purchases ?? []).filter((purchase) => purchase.deleted_at === null);
  const ownerships = (facts.ownerships ?? []).filter((ownership) => ownership.deleted_at === null);
  const purchaseDates = purchases.map((purchase) => purchase.purchased_at);
  const isDisposed = ownerships.some((ownership) => ownership.disposed_at !== null);
  const isOwned =
    ownerships.some((o) => o.disposed_at === null || isReopenedByLaterPurchase(o.disposed_at, purchaseDates)) ||
    (purchases.length > 0 && !isDisposed);
  if (isOwned) return true;
  const movement = bookToMovement({
    purchases: purchases.map((purchase) => ({ purchasedAt: purchase.purchased_at, deletedAt: purchase.deleted_at })),
    readings: readings.map(readingFactOf),
    ownerships: ownerships.map(ownershipFactOf),
  });
  return movement !== null && !movement.exited;
}

export function deriveLibrary(rows: LibraryBookRow[]): LibraryEntry[] {
  const entries: LibraryEntry[] = [];
  for (const row of rows) {
    // Défense en profondeur : la requête filtre déjà les embeds supprimés.
    const readings = (row.readings ?? []).filter((reading) => reading.deleted_at === null);
    const purchases = (row.purchases ?? []).filter((purchase) => purchase.deleted_at === null);

    // LA règle d'inventaire partagée (#152/#160) — voir isInInventory : une
    // fiche hors inventaire vit au Journal et au Bilan, pas ici.
    if (!isInInventory(row)) continue;

    const status: LibraryStatus = readings.some((reading) => reading.status === "reading")
      ? "reading"
      : readings.some((reading) => reading.status === "finished")
        ? "finished"
        : "in-pile"; // possédé, jamais fini — à lire (l'abandon n'en sort pas, §4.6)

    // La dernière activité (#146) — created_at existe toujours : jamais vide.
    const lastActivityAt = [
      row.created_at,
      ...readings.flatMap((reading) => [reading.started_at, reading.finished_at]),
      ...purchases.map((purchase) => purchase.purchased_at),
    ]
      .filter((date): date is string => date !== null)
      .sort()
      .at(-1) as string;

    entries.push({
      bookId: row.id,
      title: row.title,
      seriesName: row.series_name,
      seriesId: row.series_id ?? null,
      referenceSeriesName: row.series?.name ?? null,
      issueNumber: row.issue_number,
      category: row.category,
      coverUrl: row.cover_url,
      coverChosenAt: row.cover_chosen_at ?? null,
      createdAt: row.created_at,
      status,
      activeReadingCount: readings.length,
      activePurchaseCount: purchases.length,
      // Tout ce qui reste est possédé (le filtre #152 est passé) — sauf le
      // cas du filet du rachat, couvert par le mouvement.
      isOwned: true,
      authors: row.authors,
      publisher: row.publisher,
      pageCount: row.page_count,
      publishedDate: row.published_date ?? null,
      hasBarcode: row.barcode_raw !== null,
      barcode: row.barcode_raw,
      isbn: row.isbn ?? null,
      lastActivityAt,
    });
  }
  return entries;
}

/**
 * La recherche en mémoire — déléguée au module commun (#222, #382) : titre,
 * série, numéro, auteurs, éditeur et codes, avec les accents et les ligatures
 * de la parité SQL. La vue garde l'index dans un `useMemo` ; cette forme
 * d'un coup sert les appelants ponctuels et les tests.
 */
export function filterLibraryEntries(entries: LibraryEntry[], searchText: string): LibraryEntry[] {
  return searchIndex(buildSearchIndex(entries, OWN_BOOK_SEARCH_FIELDS), searchText);
}

export type LibrarySortOrder = EntrySortOption;

/**
 * Le tri de l'inventaire — délégué au comparateur commun (#217). « activite »
 * garde la sémantique historique de la Biblio (#146) : dernière ACTIVITÉ, pas
 * seulement la création de fiche — la fiche d'avant-hier commencée hier
 * remonte, une rafale n'enterre plus le livre qu'on vient de finir.
 */
const LIBRARY_SORT_FIELDS: EntrySortFields<LibraryEntry> = {
  createdAt: (entry) => entry.createdAt,
  title: (entry) => entry.title,
  activityAt: (entry) => entry.lastActivityAt,
  publishedDate: (entry) => entry.publishedDate,
};

export function sortLibraryEntries(entries: readonly LibraryEntry[], order: LibrarySortOrder): LibraryEntry[] {
  return sortEntriesBy(entries, order, LIBRARY_SORT_FIELDS);
}

/** L'index de recherche de la Biblio, retrié sans renormaliser (#333, item 6). */
export function sortLibraryIndex(index: SearchIndex<LibraryEntry>, order: LibrarySortOrder): SearchIndex<LibraryEntry> {
  return sortWrappedEntriesBy(index, order, LIBRARY_SORT_FIELDS);
}
