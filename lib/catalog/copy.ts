import type { CatalogBook, CatalogSeries, CatalogSourceName } from "@/lib/catalog/types";
import { pluralize } from "@/lib/locale";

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

/**
 * Les textes de la section « Catalogue » de la recherche et de l'entrée du
 * Scanner (#383, PR B). Le composant pose, il ne formule pas : les pluriels
 * et les nombres passent par `lib/locale.ts` (§4.18).
 */
export const CATALOG_SCREEN_COPY = {
  scannerEntry: "🔎 Pas de code-barres ? Cherche-le",
  section: "Catalogue",
  tooShort: "Encore une lettre ou deux : les catalogues partent dès 3 lettres.",
  tooLong: "C'est long pour un titre : raccourcis, les catalogues cherchent jusqu'à 100 caractères.",
  codeQuery: "Un code-barres : il passe par la cascade du scan, pas par la recherche par titre.",
  codeLookup: "Chercher ce code",
  googleIdle: "Google Books · au tap",
  googleButton: "🔭 Chercher plus loin · Google Books",
  googleWhy: "Un appel, seulement quand tu le demandes : la clé Google Books sert d'abord au scan de tout le monde.",
  googleNothing: "Google Books n'a rien de plus.",
  rateLimitedAside: "Ta bibliothèque, elle, répond toujours.",
  failed: "Les catalogues n'ont pas répondu — réessaie dans un instant.",
  retry: "Réessayer",
  manualEntry: "Pas trouvé ? Saisis-le à la main",
  loadingLabel: "Recherche dans les catalogues…",
} as const;

/** La pastille d'une source qui a répondu : « ✓ BnF ». */
export const sourceAnsweredLabel = (label: string): string => `✓ ${label}`;

/** La pastille d'une source en rade — panne, quota ou délai : jamais « rien trouvé » (#175). */
export const sourceDownLabel = (label: string): string => `✕ ${label} ne répond pas`;

/** « Pas trouvé ? Saisis-le à la main (pré-rempli avec « blacksad ») ». */
export const manualEntryLabel = (query: string): string =>
  query.trim() ? `${CATALOG_SCREEN_COPY.manualEntry} (pré-rempli avec « ${query.trim()} »)` : CATALOG_SCREEN_COPY.manualEntry;

/**
 * « 2 éditions sont déjà dans ta bibliothèque. » — l'inventaire seulement (un
 * emprunt ou un livre cédé n'est pas « à toi », §4.13), et sans promettre
 * « plus haut » : la recherche locale ne fouille pas les mêmes champs.
 */
export const ownedEditionsLabel = (count: number): string =>
  `${pluralize(
    count,
    "édition est déjà dans ta bibliothèque : on ne la répète pas ici",
    "éditions sont déjà dans ta bibliothèque : on ne les répète pas ici",
  )}.`;

/** « 7 résultats dans les catalogues » — l'annonce polie des lecteurs d'écran. */
export const catalogResultCountLabel = (count: number): string => `${pluralize(count, "résultat")} dans les catalogues`;

/** « Google Books a ajouté 3 éditions. » */
export const googleAddedLabel = (count: number): string =>
  count === 0 ? CATALOG_SCREEN_COPY.googleNothing : `Google Books a ajouté ${pluralize(count, "édition")}.`;

/** « Rien dans les catalogues pour « zelda ». » */
export const noCatalogResultMessage = (query: string): string => `Rien dans les catalogues pour « ${query.trim()} ».`;

/** La méta d'une série GCD : « Dargaud · 1946 · 24 numéros ». */
export const catalogSeriesMeta = (series: Pick<CatalogSeries, "publisher" | "yearBegan" | "issueCount">): string =>
  [series.publisher, series.yearBegan === null ? null : String(series.yearBegan), pluralize(series.issueCount, "numéro")]
    .filter((part) => part !== null)
    .join(" · ");

/** La méta d'un livre trouvé : « Andy Weir · Bragelonne · 2015 ». */
export const catalogBookMeta = (book: Pick<CatalogBook, "authors" | "publisher" | "publishedDate">): string =>
  [book.authors, book.publisher, book.publishedDate?.slice(0, 4) ?? null].filter((part) => part !== null).join(" · ");

/** Le nom du geste d'une ligne, pour les lecteurs d'écran : « Choisir « Seul sur Mars » ». */
export const chooseCatalogBookLabel = (title: string): string => `Choisir « ${title} »`;

/** « Choisir la série « Blacksad » » — son tap ouvre « quel numéro ? ». */
export const chooseCatalogSeriesLabel = (name: string): string => `Choisir la série « ${name} »`;
