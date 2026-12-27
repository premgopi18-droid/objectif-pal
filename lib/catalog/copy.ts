import type { CatalogSourceName } from "@/lib/catalog/types";

/** Les libellés de la recherche catalogue (#383) — le fichier de copy du domaine (specs §4.18). */

/** Le nom de chaque source, tel que l'écran le crédite (« Connu dans l'app » est fondu dans « Catalogue »). */
export const CATALOG_SOURCE_LABELS: Record<CatalogSourceName, string> = {
  known: "Connu dans l'app",
  bnf: "BnF",
  open_library: "OpenLibrary",
  google_books: "Google Books",
  gcd: "GCD",
};

export const CATALOG_COPY = {
  /** Le sous-plafond quotidien de la recherche Google Books est atteint. */
  googleExhausted: "Google Books a assez cherché pour aujourd'hui — réessaie demain, ou ajoute le livre à la main.",
  /** Une panne de la base pendant « quel numéro ? ». */
  seriesUnavailable: "Impossible d'ouvrir cette série pour le moment — réessaie dans un instant.",
} as const;
