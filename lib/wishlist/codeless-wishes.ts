import "server-only";

import { fetchAllRowsOrError } from "@/lib/supabase/pagination";
import type { createServerSupabaseClient } from "@/lib/supabase/server";
import type { CodelessWish } from "@/lib/wishlist/match-wish";

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/**
 * Les envies OUVERTES de l'utilisateur dont le livre n'a ni code-barres ni ISBN
 * (#393) — les seules qu'un scan peut rapprocher : une envie qui a un code, le
 * scan la retrouve déjà par la bibliothèque (`findBookInLibrary`).
 *
 * Paginé (#377) et trié de la plus ancienne à la plus récente (`wished_at`,
 * puis `id` pour une clé unique) : le rapprochement propose la première.
 * `user_id` en défense en profondeur en plus de la RLS. Jamais bloquant : une
 * erreur rend une liste vide, le scan continue sans proposition.
 */
export async function loadCodelessWishes(supabase: SessionSupabaseClient, userId: string): Promise<CodelessWish[]> {
  const { data, error } = await fetchAllRowsOrError((from, to) =>
    supabase
      .from("wishlist_items")
      .select("id, book_id, books!inner (title, series_name, issue_number, authors)")
      .eq("user_id", userId)
      .is("closed_at", null)
      .is("deleted_at", null)
      .is("books.deleted_at", null)
      .is("books.barcode_raw", null)
      .is("books.isbn", null)
      .order("wished_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  if (error) {
    console.error("[wishlist] loadCodelessWishes:", error.message);
    return [];
  }
  return data.map((row) => ({
    wishId: row.id,
    bookId: row.book_id,
    title: row.books.title,
    seriesName: row.books.series_name,
    issueNumber: row.books.issue_number,
    authors: row.books.authors,
  }));
}
