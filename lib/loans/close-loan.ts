import "server-only";

import type { SessionSupabaseClient } from "@/lib/books/book-writes";
import type { LoanLender } from "@/lib/loans/lender";
import { pastReadingEndsLoan } from "@/lib/loans/open-loan";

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
 *
 * `readingId` (#439) : la lecture que l'emprunt devient, pour `started`.
 * C'est elle qui portera la source de l'emprunt dans les Stats. La policy de
 * `loans` exige une lecture du même livre et du même compte.
 */
export type LoanClosure = "started" | "acquired";

export async function closeOpenLoan(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  reason: LoanClosure,
  readingId: string | null = null,
): Promise<boolean> {
  const { error, count } = await supabase
    .from("loans")
    .update(
      { ended_at: new Date().toISOString(), end_reason: reason, ...(reason === "started" && readingId ? { reading_id: readingId } : {}) },
      { count: "exact" },
    )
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

/**
 * La lecture passée déclarée (« Lu — emprunt ») ferme l'emprunt en cours, sauf
 * une lecture d'AVANT l'emprunt (`pastReadingEndsLoan`). Même contrat que
 * `closeOpenLoan` : jamais bloquant, vrai s'il en a fermé un.
 *
 * L'emprunt fermé se rattache à la lecture (#439). Il garde sa source ; s'il
 * n'en avait pas, il prend celle que la feuille vient de donner.
 */
export async function closeLoanReadInThePast(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  finishedAt: string | null,
  readingId: string,
  lender: LoanLender,
): Promise<boolean> {
  const { data: loan, error } = await supabase
    .from("loans")
    .select("id, borrowed_at, created_at, lender_kind")
    .eq("user_id", userId)
    .eq("book_id", bookId)
    .is("ended_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[loans] closeLoanReadInThePast:", error.message);
    return false;
  }
  if (!loan || !pastReadingEndsLoan({ borrowedAt: loan.borrowed_at, createdAt: loan.created_at }, finishedAt)) return false;
  const adoptsLender = loan.lender_kind === null && lender.kind !== null;
  const { error: closeError, count } = await supabase
    .from("loans")
    .update(
      {
        ended_at: new Date().toISOString(),
        end_reason: "started",
        reading_id: readingId,
        ...(adoptsLender ? { lender_kind: lender.kind, lender_name: lender.name } : {}),
      },
      { count: "exact" },
    )
    .eq("id", loan.id)
    .eq("user_id", userId)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (closeError) {
    console.error("[loans] closeLoanReadInThePast:", closeError.message);
    return false;
  }
  return (count ?? 0) > 0;
}
