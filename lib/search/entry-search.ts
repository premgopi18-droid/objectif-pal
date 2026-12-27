import { displayableIssueNumber } from "@/lib/books/format";
import { isbn13ToIsbn10 } from "@/lib/resolution/barcode-router";

/**
 * La recherche des listes (issue #222) — LA normalisation commune : la Biblio
 * (en mémoire), la PAL (en mémoire) et l'aiguille du Journal (envoyée au SQL)
 * doivent parler la même langue, sinon « asterix » trouve Astérix sur une
 * page et pas sur l'autre.
 *
 * Parité avec le SQL (`unaccent` de la vue journal_entries) : NFD + strip des
 * diacritiques combinants (la règle historique de la Biblio, #63) NE décompose
 * PAS les ligatures — « cœur » resterait « cœur » quand unaccent dit « coeur ».
 * On mappe donc œ/æ explicitement, des deux côtés du clavier français.
 */

export const normalizeForSearch = (text: string): string =>
  text
    .toLowerCase()
    // Les ligatures d'abord : NFD ne les décompose pas, unaccent (SQL) si.
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    // La plage des diacritiques combinants, en échappé : lisible, et insensible
    // à une normalisation d'encodage accidentelle du fichier (review #63).
    .replace(/[̀-ͯ]/g, "");

/**
 * Les champs qu'une recherche fouille dans une entrée (#382, specs §12) : le
 * titre et la série toujours, le numéro, les auteurs, l'éditeur et les codes
 * quand l'appelant les a. UN prédicat partagé par toutes les listes de ses
 * propres livres (Biblio, PAL, séries, la loupe) — jamais un second.
 */
export type SearchFields<T> = {
  title: (entry: T) => string;
  seriesName: (entry: T) => string | null;
  issueNumber?: (entry: T) => string | null;
  authors?: (entry: T) => string | null;
  publisher?: (entry: T) => string | null;
  /** Code-barres brut, ISBN… : comparés en CHIFFRES, tirets et espaces ignorés. */
  codes?: (entry: T) => readonly (string | null)[];
};

/**
 * Une entrée prête à chercher : ses textes normalisés UNE fois (la loupe les
 * calcule au chargement, jamais à chaque frappe), ses codes sous toutes leurs
 * formes (l'ISBN-10 d'un ISBN-13 en `978` compris).
 */
export type Searchable = { text: string; codes: readonly string[] };

/**
 * L'aiguille comprise UNE fois par frappe :
 * - `code` : 10 à 18 chiffres — de l'ISBN-10 (qui peut finir par X) au
 *   code-barres avec son supplément (UPC + 5) —, tirets et espaces ignorés :
 *   « 978-2205-08911-7 » est un code, pas trois mots ;
 * - `words` : chaque mot doit se trouver dans AU MOINS un champ
 *   (« blacksad canales » : la série, puis l'auteur) ;
 * - `all` : rien à chercher, tout passe.
 */
export type SearchQuery =
  | { kind: "all" }
  /** `text` : l'aiguille normalisée, essayée AUSSI sur les textes — « 2001 2010 2020 » reste un titre possible. */
  | { kind: "code"; code: string; text: string }
  | { kind: "words"; words: string[] };

/** Un caractère qu'aucun mot normalisé ne contient : un mot ne chevauche jamais deux champs. */
const FIELD_SEPARATOR = "\u0000";
const CODE_NEEDLE_PATTERN = /^(\d{10,18}|\d{9}X)$/;

/** Les chiffres d'un code (et le X final d'un ISBN-10), en capitales. */
const codeDigits = (code: string): string => code.replace(/[^\dXx]/g, "").toUpperCase();

export function parseSearchQuery(searchText: string): SearchQuery {
  const trimmed = searchText.trim();
  if (!trimmed) return { kind: "all" };
  const compact = trimmed.replace(/[\s-]/g, "").toUpperCase();
  if (CODE_NEEDLE_PATTERN.test(compact)) return { kind: "code", code: compact, text: normalizeForSearch(trimmed) };
  const words = normalizeForSearch(trimmed).split(/\s+/).filter((word) => word !== "");
  return words.length === 0 ? { kind: "all" } : { kind: "words", words };
}

export function toSearchable<T>(entry: T, fields: SearchFields<T>): Searchable {
  const texts = [
    fields.title(entry),
    fields.seriesName(entry),
    fields.issueNumber?.(entry) ?? null,
    fields.authors?.(entry) ?? null,
    fields.publisher?.(entry) ?? null,
  ].filter((value): value is string => value !== null && value !== "");
  const codes = new Set<string>();
  for (const code of fields.codes?.(entry) ?? []) {
    if (code === null) continue;
    const digits = codeDigits(code);
    if (digits === "") continue;
    codes.add(digits);
    // L'ISBN-10 imprimé sur les vieux livres trouve leur ISBN-13 stocké.
    const isbn10 = isbn13ToIsbn10(digits);
    if (isbn10 !== null) codes.add(isbn10);
  }
  return { text: texts.map(normalizeForSearch).join(FIELD_SEPARATOR), codes: [...codes] };
}

/**
 * Le code est cherché DANS les codes connus : un UPC de 12 chiffres trouve le
 * code-barres de 17 chiffres scanné avec son supplément (numéro, variante).
 */
export function matchesQuery(searchable: Searchable, query: SearchQuery): boolean {
  switch (query.kind) {
    case "all":
      return true;
    case "code":
      return searchable.codes.some((code) => code.includes(query.code)) || searchable.text.includes(query.text);
    case "words":
      return query.words.every((word) => searchable.text.includes(word));
  }
}

/**
 * Un livre à soi, tel que toutes les listes de ses propres livres le voient :
 * la Biblio, la Pile et la loupe portent ces champs, et les fouillent avec LES
 * MÊMES accesseurs (`OWN_BOOK_SEARCH_FIELDS`) — « tous mes Guarnido » trouve
 * la même chose partout (#382).
 */
export type OwnBookSearchFields = {
  title: string;
  seriesName: string | null;
  /**
   * Le nom de la série au référentiel partagé (#291), quand le livre y est
   * relié : « Blake et Mortimer » trouve le tome rangé « Blake & Mortimer »
   * par sa notice — dans TOUTES les listes (review #385, I1).
   */
  referenceSeriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
  publisher: string | null;
  isbn: string | null;
  barcode: string | null;
};

export const OWN_BOOK_SEARCH_FIELDS: SearchFields<OwnBookSearchFields> = {
  title: (book) => book.title,
  seriesName: (book) =>
    book.referenceSeriesName === null || book.referenceSeriesName === book.seriesName
      ? book.seriesName
      : [book.seriesName, book.referenceSeriesName].filter((name) => name !== null).join(" "),
  // Le marqueur GCD « sans numéro » n'est pas un numéro (review #385, N4).
  issueNumber: (book) => displayableIssueNumber(book.issueNumber),
  authors: (book) => book.authors,
  publisher: (book) => book.publisher,
  codes: (book) => [book.isbn, book.barcode],
};

/** Une liste prête à chercher : chaque entrée avec ses textes normalisés UNE fois. */
export type SearchIndex<T> = readonly { entry: T; searchable: Searchable }[];

/**
 * Normalise une liste UNE fois (au chargement, dans un `useMemo`) : la frappe
 * ne fait plus que des `includes` sur des chaînes prêtes (#382).
 */
export function buildSearchIndex<T>(entries: readonly T[], fields: SearchFields<T>): SearchIndex<T> {
  return entries.map((entry) => ({ entry, searchable: toSearchable(entry, fields) }));
}

/** Les entrées de l'index qui répondent à l'aiguille, dans l'ordre de l'index. */
export function searchIndex<T>(index: SearchIndex<T>, searchText: string): T[] {
  const query = parseSearchQuery(searchText);
  if (query.kind === "all") return index.map((item) => item.entry);
  return index.filter((item) => matchesQuery(item.searchable, query)).map((item) => item.entry);
}

/**
 * Le prédicat commun, pour une entrée isolée. Une liste préfère
 * `buildSearchIndex` une fois + `searchIndex` à chaque frappe.
 * NB : le Journal, paginé, cherche côté SQL l'aiguille ENTIÈRE dans titre +
 * série (`journal_entries.search_text`) — il reste hors de cette règle tant
 * qu'il n'a pas d'index en mémoire (specs §12, tranché le 27/12/2026).
 */
export function matchesSearch<T>(entry: T, searchText: string, fields: SearchFields<T>): boolean {
  return matchesQuery(toSearchable(entry, fields), parseSearchQuery(searchText));
}

/**
 * Échappe une aiguille destinée à un motif `ilike` (#222) : `%`, `_` et `\`
 * sont des JOKERS SQL — un titre « 100% » ou « Mister_X » tapé tel quel doit
 * chercher ces caractères, pas ouvrir le motif.
 */
export const escapeIlikePattern = (needle: string): string => needle.replace(/[\\%_]/g, "\\$&");
