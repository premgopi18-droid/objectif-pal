/**
 * La recherche catalogue (#383, epic #381, specs §4.21) : trouver un livre
 * SANS code-barres — par titre ou auteur — et l'ajouter par les mêmes gestes
 * que le scan. Une recherche, plusieurs portes (décision de Prem du
 * 27/12/2026) : la loupe et le Scanner partagent ce moteur.
 *
 * Client-safe : ces types voyagent jusqu'à l'écran.
 */

/**
 * D'où vient un livre trouvé. `known` = déjà résolu une fois dans l'app (le
 * cache partagé des résolutions de sources) : fondu dans « Catalogue » avec
 * les autres, pas une section à part (décision de Prem du 27/12/2026).
 */
export const CATALOG_BOOK_SOURCES = ["known", "bnf", "open_library", "google_books"] as const;
export type CatalogBookSource = (typeof CATALOG_BOOK_SOURCES)[number];

/** Toutes les sources interrogées, séries GCD comprises. */
export type CatalogSourceName = CatalogBookSource | "gcd";

/** `unavailable` = panne, quota ou délai dépassé — jamais « rien trouvé » (panne ≠ absence, #175). */
export type CatalogSourceStatus = "ok" | "unavailable";

/** Un livre trouvé : de quoi l'afficher, et le code qui le résoudra comme un scan. */
export type CatalogBook = {
  /**
   * Le code à rendre à `/api/lookup/[code]` au tap : l'EAN-13 d'un ISBN
   * (toujours valide — un résultat sans ISBN fiable n'est pas proposé), ou le
   * code brut du cache pour un fascicule déjà connu.
   */
  barcode: string;
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
  publisher: string | null;
  /** ISO partiel (`2015`, `2015-10`…), comme `books.published_date`. */
  publishedDate: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  source: CatalogBookSource;
};

/** Une série GCD trouvée : son tap ouvre « quel numéro ? » (`/api/catalog/gcd-series/[id]`). */
export type CatalogSeries = {
  seriesId: number;
  name: string;
  publisher: string | null;
  yearBegan: number | null;
  issueCount: number;
  /** Une édition française chez GCD (la BD franco-belge y est). */
  isFrench: boolean;
};

export type CatalogSearchResponse = {
  query: string;
  books: CatalogBook[];
  series: CatalogSeries[];
  /** L'état de chaque source interrogée — l'écran dit honnêtement ce qui manque. */
  sources: Partial<Record<CatalogSourceName, CatalogSourceStatus>>;
};
