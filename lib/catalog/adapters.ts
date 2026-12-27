import { normalizePartialDate } from "@/lib/books/published-date";
import type { CatalogBook, CatalogSeries } from "@/lib/catalog/types";
import type { BnfSearchBook } from "@/lib/resolution/providers/bnf";
import type { GoogleBooksSearchBook } from "@/lib/resolution/providers/google-books";
import type { OpenLibrarySearchBook } from "@/lib/resolution/providers/open-library";
import { sanitizePageCount } from "@/lib/resolution/types";

/**
 * Chaque source → `CatalogBook` (#383) — pur, testé sans réseau. Les dates
 * passent toutes par `normalizePartialDate` : la forme stockée est la même
 * quelle que soit la source, comme au scan (#357).
 */

const blankToNull = (value: string | null | undefined): string | null => (value?.trim() ? value.trim() : null);

export const catalogBookFromBnf = (book: BnfSearchBook): CatalogBook | null => {
  const title = blankToNull(book.title);
  if (!title) return null;
  return {
    barcode: book.isbn,
    title,
    seriesName: book.seriesName,
    issueNumber: book.issueNumber,
    authors: book.authors,
    publisher: book.publisher,
    publishedDate: normalizePartialDate(book.publishedDate),
    pageCount: sanitizePageCount(book.pageCount),
    // La BnF identifie mais n'illustre pas (specs §5.2) : OpenLibrary comble à la fusion.
    coverUrl: null,
    source: "bnf",
  };
};

export const catalogBookFromOpenLibrary = (book: OpenLibrarySearchBook): CatalogBook => ({
  barcode: book.isbn,
  title: book.title,
  seriesName: null,
  issueNumber: null,
  authors: book.authors,
  publisher: book.publisher,
  publishedDate: normalizePartialDate(book.publishedDate),
  pageCount: null,
  coverUrl: book.coverUrl,
  source: "open_library",
});

export const catalogBookFromGoogle = (book: GoogleBooksSearchBook): CatalogBook => ({
  barcode: book.isbn,
  title: book.title,
  seriesName: null,
  issueNumber: null,
  authors: book.authors,
  publisher: blankToNull(book.publisher),
  publishedDate: normalizePartialDate(book.publishedDate),
  pageCount: sanitizePageCount(book.pageCount),
  coverUrl: book.coverUrl,
  source: "google_books",
});

/** Une ligne de `search_barcode_cache` (le cache partagé, saisies manuelles exclues en SQL). */
export type KnownBookRow = {
  barcode: string;
  title: string | null;
  series_name: string | null;
  issue_number: string | null;
  authors: string | null;
  publisher: string | null;
  page_count: number | null;
  published_date: string | null;
  cover_url: string | null;
};

export const catalogBookFromKnown = (row: KnownBookRow): CatalogBook | null => {
  const title = blankToNull(row.title) ?? blankToNull(row.series_name);
  if (!title) return null;
  return {
    barcode: row.barcode,
    title,
    seriesName: blankToNull(row.series_name),
    issueNumber: blankToNull(row.issue_number),
    authors: blankToNull(row.authors),
    publisher: blankToNull(row.publisher),
    publishedDate: normalizePartialDate(row.published_date),
    pageCount: sanitizePageCount(row.page_count),
    coverUrl: blankToNull(row.cover_url),
    source: "known",
  };
};

/** Une ligne de `search_gcd_series`. */
export type GcdSeriesRow = {
  id: number;
  name: string | null;
  publisher: string | null;
  year_began: number | null;
  language_id: number | null;
  issue_count: number | null;
};

export const catalogSeriesFromGcd = (row: GcdSeriesRow, frenchLanguageId: number): CatalogSeries | null => {
  const name = blankToNull(row.name);
  // Une série sans fascicule n'ouvrirait qu'une liste vide.
  if (!name || !row.issue_count) return null;
  return {
    seriesId: row.id,
    name,
    publisher: blankToNull(row.publisher),
    yearBegan: row.year_began,
    issueCount: row.issue_count,
    isFrench: row.language_id === frenchLanguageId,
  };
};

/** Le filtre commun des adaptateurs qui peuvent écarter une ligne. */
export const presentOnly = <T>(values: readonly (T | null)[]): T[] => values.filter((value): value is T => value !== null);
