import { mergeCatalogBooks } from "@/lib/catalog/merge";
import type { CatalogBook, CatalogBookSource } from "@/lib/catalog/types";
import { EAN13_LENGTH, isBooklandCode, normalizeIsbn, RAW_BARCODE_PATTERN } from "@/lib/resolution/barcode-router";
import { guessCategoryFromPublisher } from "@/lib/resolution/guess-category";
import type { MetadataSource, ResolvedBook } from "@/lib/resolution/types";

/**
 * Le choix d'un résultat du catalogue (#383, PR B) — pur, client-safe, testé.
 * L'écran filtre les éditions déjà à soi, reconnaît un code tapé dans le
 * champ, et prépare la feuille d'actions quand la cascade du scan ne connaît
 * pas le livre que le catalogue, lui, a trouvé.
 */

/**
 * Les codes de ses propres livres, sous les deux formes qu'un résultat peut
 * porter : l'EAN-13 d'un ISBN (une édition saisie en ISBN-10 ou avec tirets
 * reste la même) et le code brut (un fascicule du cache partagé).
 */
export function ownCatalogCodes(books: readonly { isbn: string | null; barcode: string | null }[]): Set<string> {
  const codes = new Set<string>();
  for (const book of books) {
    for (const code of [book.isbn, book.barcode]) {
      if (!code) continue;
      codes.add(code);
      const isbn = normalizeIsbn(code);
      if (isbn !== null) codes.add(isbn);
    }
  }
  return codes;
}

/**
 * Les éditions encore à découvrir, et le compte de celles qui sont déjà à soi :
 * elles sont plus haut, dans « Ta bibliothèque » — les répéter ferait croire
 * à un autre livre.
 */
export function partitionOwnedCatalogBooks(
  books: readonly CatalogBook[],
  ownCodes: ReadonlySet<string>,
): { fresh: CatalogBook[]; ownedCount: number } {
  const fresh = books.filter((book) => !ownCodes.has(book.barcode));
  return { fresh, ownedCount: books.length - fresh.length };
}

/** Un code tapé dans le champ : des chiffres, des espaces ou des tirets, et la clé d'un ISBN-10 en dernier. */
const CODE_LIKE_QUERY = /^[\d\s-]+[xX]?$/;

/**
 * Le code qu'une requête désigne, ou `null` : un code ne se cherche pas par
 * titre, il part dans la cascade du scan (`/api/lookup`) — un ISBN valide
 * (tirets et ISBN-10 compris, rendu en EAN-13), ou un code brut de 8 à 18
 * chiffres (un UPC de fascicule).
 */
export function catalogCodeQuery(query: string): string | null {
  const trimmed = query.trim();
  if (!CODE_LIKE_QUERY.test(trimmed)) return null;
  const compact = trimmed.replace(/[\s-]/g, "");
  return normalizeIsbn(compact) ?? (RAW_BARCODE_PATTERN.test(compact) ? compact : null);
}

/**
 * La source portée au livre créé depuis un résultat. `known` (le cache
 * partagé) ne dit pas à l'écran de quelle source il tient le livre : c'est
 * alors une saisie pré-remplie, `manual` — que l'alimentation du cache
 * n'écrit jamais par-dessus une vraie source (`cacheManualEntry`).
 */
const METADATA_SOURCE_OF: Record<CatalogBookSource, MetadataSource> = {
  known: "manual",
  bnf: "bnf",
  open_library: "open_library",
  google_books: "google_books",
};

/**
 * Un résultat du catalogue que la cascade du scan ne connaît pas (OpenLibrary
 * seule, un introuvable mis en cache négatif…) → le livre de la feuille
 * d'actions, avec la catégorie devinée comme au scan (l'éditeur, sinon roman
 * pour un ISBN, fascicule pour un UPC) — corrigeable en un tap.
 */
export function catalogBookToResolvedBook(book: CatalogBook): ResolvedBook {
  const isIsbn = isBooklandCode(book.barcode);
  return {
    title: book.title,
    seriesName: book.seriesName,
    issueNumber: book.issueNumber,
    seriesRef: null, // un résultat de recherche ne porte aucune notice de série
    authors: book.authors,
    publisher: book.publisher,
    pageCount: book.pageCount,
    publishedDate: book.publishedDate,
    coverUrl: book.coverUrl,
    suggestedCategory: guessCategoryFromPublisher(book.publisher) ?? (isIsbn ? "roman" : "issue"),
    source: METADATA_SOURCE_OF[book.source],
    sourceId: null,
    barcodeType: isIsbn ? "isbn" : "upc",
    barcode: book.barcode,
    isbn: isIsbn ? book.barcode.slice(0, EAN13_LENGTH) : null,
  };
}

/**
 * Les éditions affichées dans un ordre STABLE (review #392, N5) : celles de la
 * frappe gardent leur place quand Google Books répond, les siennes s'ajoutent
 * dessous. La fusion sert à dédoublonner et à combler (une couverture Google
 * pour une notice BnF), pas à reclasser sous le doigt.
 */
export function appendCatalogBooks(keystroke: readonly CatalogBook[], google: readonly CatalogBook[], query: string): { books: CatalogBook[]; added: number } {
  if (google.length === 0) return { books: [...keystroke], added: 0 };
  const merged = mergeCatalogBooks([keystroke, google], query, keystroke.length + google.length);
  const byBarcode = new Map(merged.map((book) => [book.barcode, book]));
  const shown = new Set(keystroke.map((book) => book.barcode));
  const added = merged.filter((book) => !shown.has(book.barcode));
  return { books: [...keystroke.map((book) => byBarcode.get(book.barcode) ?? book), ...added], added: added.length };
}
