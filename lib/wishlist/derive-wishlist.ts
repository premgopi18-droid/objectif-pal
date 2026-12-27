import { compareText } from "@/lib/locale";
import type { ReadingRow } from "@/lib/pal/derive-pal";
import type { Database } from "@/lib/supabase/database.types";

/**
 * La liste d'envies (#384, specs §4.22) — pure, testée. La page lit les
 * envies ouvertes avec leur fiche ; ce module en fait les lignes du segment
 * « Envies », la plus récente d'abord.
 */

type Tables = Database["public"]["Tables"];

/** Exactement la forme de la requête du segment « Envies ». */
export type WishlistRow = Pick<Tables["wishlist_items"]["Row"], "id" | "origin" | "wished_at" | "closed_at" | "deleted_at"> & {
  books: Pick<
    Tables["books"]["Row"],
    "id" | "title" | "series_name" | "issue_number" | "category" | "cover_url" | "authors" | "publisher" | "deleted_at"
  > & { readings: ReadingRow[] | null } | null;
};

export type WishEntry = {
  wishId: string;
  bookId: string;
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  category: Tables["books"]["Row"]["category"];
  coverUrl: string | null;
  authors: string | null;
  publisher: string | null;
  origin: Tables["wishlist_items"]["Row"]["origin"];
  wishedAt: string;
  /** Les lectures de la fiche, toutes (le calcul du coût d'achat filtre les supprimées). */
  readings: ReadingRow[];
};

/** Les envies ouvertes, d'une fiche vivante : le repérage le plus récent en tête, puis le titre. */
export function deriveWishlist(rows: readonly WishlistRow[]): WishEntry[] {
  return rows
    .flatMap((row): WishEntry[] => {
      // Défense en profondeur : la requête filtre déjà les envies closes et les fiches retirées.
      const book = row.books;
      if (row.closed_at !== null || row.deleted_at !== null || book === null || book.deleted_at !== null) return [];
      return [
        {
          wishId: row.id,
          bookId: book.id,
          title: book.title,
          seriesName: book.series_name,
          issueNumber: book.issue_number,
          category: book.category,
          coverUrl: book.cover_url,
          authors: book.authors,
          publisher: book.publisher,
          origin: row.origin,
          wishedAt: row.wished_at,
          readings: book.readings ?? [],
        },
      ];
    })
    .sort((left, right) => (left.wishedAt === right.wishedAt ? compareText(left.title, right.title) : left.wishedAt < right.wishedAt ? 1 : -1));
}
