import "server-only";

import type { CodelessCandidate } from "@/lib/books/match-codeless";
import { fetchAllRowsOrError } from "@/lib/supabase/pagination";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/** Ce que la candidate montre et compare : les champs du livre embarqué. */
type CodelessBookRow = {
  title: string;
  series_name: string | null;
  issue_number: string | null;
  authors: string | null;
};

const candidateOf = (kind: CodelessCandidate["kind"], id: string, bookId: string, book: CodelessBookRow): CodelessCandidate => ({
  kind,
  id,
  bookId,
  title: book.title,
  seriesName: book.series_name,
  issueNumber: book.issue_number,
  authors: book.authors,
});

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
async function loadCodelessWishes(supabase: SessionSupabaseClient, userId: string): Promise<CodelessCandidate[]> {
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
  return data.map((row) => candidateOf("wish", row.id, row.book_id, row.books));
}

/**
 * Les emprunts EN COURS dont le livre n'a ni code-barres ni ISBN (#426) :
 * l'étiquette de la médiathèque cachait le code, on l'a noté à la main. Mêmes
 * règles que les envies — paginé, du plus ancien au plus récent
 * (`created_at`, toujours connu, contrairement à `borrowed_at`), jamais bloquant.
 */
async function loadCodelessLoans(supabase: SessionSupabaseClient, userId: string): Promise<CodelessCandidate[]> {
  const { data, error } = await fetchAllRowsOrError((from, to) =>
    supabase
      .from("loans")
      .select("id, book_id, books!inner (title, series_name, issue_number, authors)")
      .eq("user_id", userId)
      .is("ended_at", null)
      .is("deleted_at", null)
      .is("books.deleted_at", null)
      .is("books.barcode_raw", null)
      .is("books.isbn", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  if (error) {
    console.error("[loans] loadCodelessLoans:", error.message);
    return [];
  }
  return data.map((row) => candidateOf("loan", row.id, row.book_id, row.books));
}

/**
 * Les candidates du rapprochement au scan (#393, #426), les EMPRUNTS D'ABORD :
 * le rapprochement propose la première qui ressemble (`matchCodelessBook`), et
 * le livre qu'on tient est plus sûrement celui qu'on a emprunté que celui qu'on
 * convoitait. Deux requêtes en parallèle, chacune jamais bloquante.
 */
export async function loadCodelessCandidates(supabase: SessionSupabaseClient, userId: string): Promise<CodelessCandidate[]> {
  const [loans, wishes] = await Promise.all([loadCodelessLoans(supabase, userId), loadCodelessWishes(supabase, userId)]);
  return [...loans, ...wishes];
}
