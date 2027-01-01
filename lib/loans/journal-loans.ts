import "server-only";

import type { SessionSupabaseClient } from "@/lib/books/book-writes";
import { isInInventory, type InventoryFacts } from "@/lib/library/derive-library";
import type { LoanLender, LoanLenderKind } from "@/lib/loans/lender";

/**
 * Les lectures du Journal qui viennent d'un emprunt (#439) : leur source, et
 * si « ♡ Je veux l'avoir » s'y propose — le livre n'est pas à soi et n'a pas
 * d'envie ouverte.
 *
 * Deux étages de requêtes groupées, jamais une par ligne : les emprunts des
 * lectures de la PAGE, puis, pour les seuls livres concernés (en général 0 à
 * 5), leurs faits d'inventaire et leurs envies. Une page sans emprunt rattaché
 * ne coûte que le premier. Les identifiants partent par lots de
 * `JOURNAL_LOANS_BATCH_SIZE` : le Journal peut afficher 5 000 lectures, et un
 * seul `in(…)` dépasserait la longueur d'URL et le plafond de lignes
 * (#377). Jamais bloquant : en échec, le Journal s'affiche sans les sources.
 */
export type JournalLoan = { lender: LoanLender; canWish: boolean };

export type JournalLoanRow = { reading_id: string | null; book_id: string; lender_kind: LoanLenderKind | null; lender_name: string | null };
export type JournalLoanBookRow = InventoryFacts & {
  id: string;
  wishlist_items: { closed_at: string | null; deleted_at: string | null }[] | null;
};

/** La partie pure : les emprunts et les livres lus → la ligne du Journal de chaque lecture. */
export function journalLoansOf(loans: readonly JournalLoanRow[], books: readonly JournalLoanBookRow[]): Map<string, JournalLoan> {
  const canWishByBook = new Map(
    books.map((book) => [
      book.id,
      !isInInventory(book) && !(book.wishlist_items ?? []).some((wish) => wish.closed_at === null && wish.deleted_at === null),
    ]),
  );
  const byReading = new Map<string, JournalLoan>();
  for (const loan of loans) {
    if (loan.reading_id === null) continue;
    byReading.set(loan.reading_id, {
      lender: { kind: loan.lender_kind, name: loan.lender_name },
      // Un livre qu'on n'a pas pu relire ne propose rien : on n'invite pas à un geste qui serait peut-être refusé.
      canWish: canWishByBook.get(loan.book_id) ?? false,
    });
  }
  return byReading;
}

/**
 * La taille d'un lot d'identifiants : ~7 Ko d'URL, et des réponses loin du
 * plafond de 1 000 lignes (une lecture a un emprunt, un livre une ligne).
 */
export const JOURNAL_LOANS_BATCH_SIZE = 200;

/** Des identifiants en lots — le dernier plus court. */
export function batchesOf<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += size) batches.push(items.slice(start, start + size));
  return batches;
}

/** Toutes les lignes des lots, ou la première erreur. */
async function inBatches<T>(
  ids: readonly string[],
  fetchBatch: (batch: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: null } | { data: null; error: { message: string } }> {
  const results = await Promise.all(batchesOf(ids, JOURNAL_LOANS_BATCH_SIZE).map(fetchBatch));
  const failure = results.find((result) => result.error !== null);
  if (failure?.error) return { data: null, error: failure.error };
  return { data: results.flatMap((result) => result.data ?? []), error: null };
}

export async function loadJournalLoans(
  supabase: SessionSupabaseClient,
  userId: string,
  readingIds: readonly string[],
): Promise<Map<string, JournalLoan>> {
  const { data: loans, error } = await inBatches(readingIds, (batch) =>
    supabase
      .from("loans")
      .select("reading_id, book_id, lender_kind, lender_name")
      .eq("user_id", userId)
      .in("reading_id", batch)
      .is("deleted_at", null),
  );
  if (error) {
    console.error("[journal] emprunts:", error.message);
    return new Map();
  }
  if (loans.length === 0) return new Map();

  const bookIds = [...new Set(loans.map((loan) => loan.book_id))];
  const { data: books, error: booksError } = await inBatches(bookIds, (batch) =>
    supabase
      .from("books")
      .select(
        `id,
         purchases (purchased_at, deleted_at),
         readings (status, started_at, finished_at, deleted_at),
         ownerships (id, owned_since, disposed_at, deleted_at, declared_at, reopened_after),
         wishlist_items (closed_at, deleted_at)`,
      )
      .eq("user_id", userId)
      .in("id", batch),
  );
  if (booksError) {
    // Les sources restent lisibles ; seul « ♡ » se tait.
    console.error("[journal] inventaire des emprunts:", booksError.message);
    return journalLoansOf(loans, []);
  }
  return journalLoansOf(loans, books);
}
