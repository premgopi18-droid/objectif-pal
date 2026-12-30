import "server-only";

import type { SessionSupabaseClient } from "@/lib/books/book-writes";

/**
 * Fermer l'emprunt OUVERT d'un livre quand la vie continue (#164, specs §4.13) :
 *  - `started` : une lecture du livre commence (ou une lecture passée est
 *    déclarée) — l'app suit la lecture, pas la garde physique du livre ;
 *  - `acquired` : le livre devient à soi (achat, « je possède », « possédé,
 *    déjà lu ») — on n'est pas emprunteur de ce qu'on possède.
 *
 * Jamais bloquant, comme la clôture d'une envie : le geste a déjà eu lieu, il
 * ne doit pas échouer parce que la liste a toussé. Un emprunt resté ouvert par
 * erreur se rend d'un tap. Rend vrai s'il en a fermé un : l'appelant revalide
 * alors la Biblio (le segment « Emprunts »), et seulement alors.
 */
export type LoanClosure = "started" | "acquired";

export async function closeOpenLoan(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  reason: LoanClosure,
): Promise<boolean> {
  const { error, count } = await supabase
    .from("loans")
    .update({ ended_at: new Date().toISOString(), end_reason: reason }, { count: "exact" })
    .eq("user_id", userId)
    .eq("book_id", bookId)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[loans] closeOpenLoan:", error.message);
    return false;
  }
  return (count ?? 0) > 0;
}
