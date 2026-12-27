import { CATALOG_BOOK_SOURCES, type CatalogBook } from "@/lib/catalog/types";
import { normalizeForSearch } from "@/lib/search/entry-search";

/**
 * La fusion des sources de la recherche catalogue (#383) — pure, client-safe :
 * le serveur s'en sert pour la recherche à la frappe, l'écran pour y ajouter
 * les résultats Google Books demandés au tap sans doublonner.
 */

/** Les livres rendus par recherche : de quoi choisir, pas un catalogue à parcourir. */
export const CATALOG_BOOKS_LIMIT = 20;

/**
 * L'ordre des sources à pertinence égale, et celle qui GAGNE un doublon : ce
 * que l'app a déjà résolu (couverture et série comprises), puis le dépôt légal,
 * puis OpenLibrary, puis Google Books. C'est aussi l'ordre de `CATALOG_BOOK_SOURCES`.
 */
const sourceRank = (book: CatalogBook): number => CATALOG_BOOK_SOURCES.indexOf(book.source);

/** Les champs qu'un doublon de rang inférieur peut COMBLER (la BnF n'a jamais de couverture, OpenLibrary si). */
const FILLABLE_FIELDS = ["seriesName", "issueNumber", "authors", "publisher", "publishedDate", "pageCount", "coverUrl"] as const;

/** Les mots d'un texte, normalisés comme toutes les recherches de l'app (accents, ligatures, casse). */
const wordsOf = (text: string): string[] => normalizeForSearch(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * La pertinence d'un livre pour la requête, de 4 à 0 : titre exact, titre qui
 * commence par la requête, tous les mots dans le titre, tous les mots dans
 * titre + série + auteurs, rien de tout ça. Un mot de la requête vaut pour un
 * mot du livre qui COMMENCE par lui (« aster » trouve « Astérix ») : la
 * recherche part pendant la frappe.
 */
export function catalogRelevance(book: Pick<CatalogBook, "title" | "seriesName" | "authors">, query: string): number {
  const queryWords = wordsOf(query);
  if (queryWords.length === 0) return 0;
  const titleWords = wordsOf(book.title);
  const queryText = queryWords.join(" ");
  const titleText = titleWords.join(" ");
  if (titleText === queryText) return 4;
  if (titleText.startsWith(queryText)) return 3;
  const containsAll = (words: string[]) => queryWords.every((queryWord) => words.some((word) => word.startsWith(queryWord)));
  if (containsAll(titleWords)) return 2;
  if (containsAll(wordsOf([book.title, book.seriesName, book.authors].filter(Boolean).join(" ")))) return 1;
  return 0;
}

/**
 * Fusionne les résultats de plusieurs sources : un livre par code (le rang de
 * source le plus fort gagne, les autres comblent ses trous), classé par
 * pertinence, puis par source, puis l'édition la plus récente d'abord (la
 * BnF rend chaque réédition), puis l'ordre d'arrivée. Borné à `limit`.
 */
export function mergeCatalogBooks(groups: readonly (readonly CatalogBook[])[], query: string, limit: number = CATALOG_BOOKS_LIMIT): CatalogBook[] {
  const arrivals = groups.flat();
  const byBarcode = new Map<string, { book: CatalogBook; arrival: number }>();
  // Le plus fort d'abord : le premier vu d'un code est le gagnant, les suivants comblent.
  const bySourceRank = arrivals.map((book, arrival) => ({ book, arrival })).sort((left, right) => sourceRank(left.book) - sourceRank(right.book) || left.arrival - right.arrival);
  for (const { book, arrival } of bySourceRank) {
    const current = byBarcode.get(book.barcode);
    if (!current) {
      byBarcode.set(book.barcode, { book: { ...book }, arrival });
      continue;
    }
    for (const field of FILLABLE_FIELDS) {
      if (current.book[field] === null && book[field] !== null) Object.assign(current.book, { [field]: book[field] });
    }
  }

  return [...byBarcode.values()]
    .map((entry) => ({ ...entry, relevance: catalogRelevance(entry.book, query) }))
    .sort(
      (left, right) =>
        right.relevance - left.relevance ||
        sourceRank(left.book) - sourceRank(right.book) ||
        compareRecentFirst(left.book.publishedDate, right.book.publishedDate) ||
        left.arrival - right.arrival,
    )
    .slice(0, limit)
    .map((entry) => entry.book);
}

/** ISO partiel : l'ordre des chaînes EST l'ordre chronologique. Les sans-date en dernier. */
function compareRecentFirst(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left < right ? 1 : -1;
}
