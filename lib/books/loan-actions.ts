"use server";

import { revalidatePath } from "next/cache";
import type { BookInput, ScanActionResult } from "@/lib/books/actions";
import {
  findOrCreateBook,
  loadPileFacts,
  scheduleManualEntryCache,
  UNIQUE_VIOLATION,
  validateBook,
  validateDate,
} from "@/lib/books/book-writes";
import { attachScanToCodelessBook, type CodelessAttachResult } from "@/lib/books/codeless-attach";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import { LOAN_COPY } from "@/lib/loans/copy";
import { loanRefusalOf } from "@/lib/loans/loan-guard";
import { getSessionOrError } from "@/lib/supabase/server";

/**
 * Les gestes des emprunts en cours (#164, specs §4.13). Un emprunt est une
 * FICHE LIVRE (`findOrCreateBook`, comme tous les gestes du scan) avec une
 * ligne `loans` : hors inventaire, hors pile, hors barème. Écritures par le
 * client SESSION (RLS), filtrées par `user_id` en plus (défense en profondeur,
 * #377). « Je commence » depuis le segment passe par `startReadingForBook`,
 * qui ferme l'emprunt comme toute lecture qui commence.
 */

/**
 * « Emprunté — à lire » — depuis la feuille du scan. Date FACULTATIVE (§4.13).
 * Re-noter un livre déjà dans les emprunts est IDEMPOTENT : le geste réussit,
 * et le message (« dans tes emprunts ») reste vrai.
 */
export async function recordLoan(input: BookInput, borrowedAt: string | null): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const date = borrowedAt === null ? null : validateDate(borrowedAt);
  if (borrowedAt !== null && date === null) return { ok: false, error: "Date d'emprunt invalide." };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  const facts = await loadPileFacts(supabase, user.id, book.bookId);
  if ("error" in facts) return { ok: false, error: facts.error };
  const refusal = loanRefusalOf(facts);
  if (refusal) return { ok: false, error: refusal };

  const { data: inserted, error } = await supabase
    .from("loans")
    .insert({ user_id: user.id, book_id: book.bookId, borrowed_at: date })
    .select("id")
    .single();
  // Déjà dans les emprunts : l'index unique refuse le second — c'est le même fait, le geste a réussi.
  if (error && error.code !== UNIQUE_VIOLATION) {
    console.error("[loans] recordLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath("/bibliotheque");
  // La vérité de la fiche (review #425, N8) : c'est l'écran qui choisit de ne pas
  // dire « déjà dans ta bibliothèque » d'un livre qui n'y est pas (`asNewToLibrary`).
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted, loanId: inserted?.id ?? null };
}

/**
 * « Je me suis trompé de livre » en rafale (#164), sur une fiche qui EXISTAIT
 * avant le scan (`burstUndoOf`) : l'emprunt que le scan vient de noter
 * s'efface — suppression douce (§7) —, la fiche et son passé restent. Pas
 * `softDeleteBook` : un livre réemprunté pour être relu a des lectures et des
 * points que l'erreur de tap ne doit pas emporter. Seul un emprunt encore
 * OUVERT s'efface — commencé entre-temps, il appartient à la lecture.
 */
export async function cancelLoan(loanId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { error, count } = await session.supabase
    .from("loans")
    .update({ deleted_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[loans] cancelLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: LOAN_COPY.noLongerOpen };
  revalidatePath("/bibliotheque");
  return { ok: true };
}

/**
 * « Oui, c'est lui » (#426) : le livre d'un emprunt SANS code (l'étiquette de la
 * médiathèque cachait le code) reçoit le code scanné
 * (`attachScanToCodelessBook`). L'emprunt reste OUVERT — le geste choisi
 * ensuite (acheter, posséder, commencer) le ferme par les portes existantes
 * (`closeOpenLoan` en `acquired` ou `started`). Seul un emprunt EN COURS se
 * rapproche : rendu ou commencé entre-temps, le livre sera noté à part.
 */
export async function attachScanToLoan(loanId: string, input: BookInput): Promise<CodelessAttachResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const { barcodeRaw } = input;
  if (barcodeRaw === null) return { ok: false, error: LOAN_COPY.matchUnavailable };

  const { data: loan, error } = await supabase
    .from("loans")
    .select("book_id")
    .eq("id", loanId)
    .eq("user_id", user.id)
    .is("ended_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[loans] attachScanToLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!loan) return { ok: false, error: LOAN_COPY.matchUnavailable };

  return attachScanToCodelessBook(supabase, user.id, loan.book_id, { ...input, barcodeRaw }, {
    unavailable: LOAN_COPY.matchUnavailable,
    codeTaken: LOAN_COPY.matchCodeTaken,
  });
}

/** « Rendu sans le lire » — l'emprunt se ferme, la fiche reste (« Annuler » le rouvre). */
export async function returnLoan(loanId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { error, count } = await session.supabase
    .from("loans")
    .update({ ended_at: new Date().toISOString(), end_reason: "returned" }, { count: "exact" })
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[loans] returnLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: LOAN_COPY.noLongerOpen };
  revalidatePath("/bibliotheque");
  return { ok: true };
}

/**
 * « Annuler » après « Rendu » : seul un emprunt RENDU se rouvre — jamais un
 * commencé ou un acquis —, et jamais sur un livre devenu à soi ou en lecture
 * entre-temps : la même garde que `recordLoan`.
 */
export async function restoreLoan(loanId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { data: loan, error: readError } = await session.supabase
    .from("loans")
    .select("book_id")
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .eq("end_reason", "returned")
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) {
    console.error("[loans] restoreLoan (lecture):", readError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!loan) return { ok: false, error: LOAN_COPY.noLongerOpen };
  const facts = await loadPileFacts(session.supabase, session.user.id, loan.book_id);
  if ("error" in facts) return { ok: false, error: facts.error };
  const refusal = loanRefusalOf(facts);
  if (refusal) return { ok: false, error: refusal };

  const { error, count } = await session.supabase
    .from("loans")
    .update({ ended_at: null, end_reason: null }, { count: "exact" })
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .eq("end_reason", "returned")
    .is("deleted_at", null);
  if (error) {
    // Un autre emprunt a été noté pour ce livre entre-temps : c'est le même fait, il est déjà dans la liste.
    if (error.code !== UNIQUE_VIOLATION) {
      console.error("[loans] restoreLoan:", error.message);
      return { ok: false, error: GENERIC_ERROR_MESSAGE };
    }
  } else if (!count) {
    return { ok: false, error: LOAN_COPY.noLongerOpen };
  }
  revalidatePath("/bibliotheque");
  return { ok: true };
}
