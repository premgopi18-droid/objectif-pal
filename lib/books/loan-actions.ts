"use server";

import { revalidatePath } from "next/cache";
import type { BookInput, ScanActionResult } from "@/lib/books/actions";
import {
  findOrCreateBook,
  loadPileFacts,
  type SessionSupabaseClient,
  scheduleManualEntryCache,
  UNIQUE_VIOLATION,
  validateBook,
  validateDate,
} from "@/lib/books/book-writes";
import { attachScanToCodelessBook, type CodelessAttachResult } from "@/lib/books/codeless-attach";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import { LOAN_COPY } from "@/lib/loans/copy";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import { loanRefusalOf } from "@/lib/loans/loan-guard";
import {
  extendedDueDateOf,
  isDueBeforeBorrowed,
  lenderSuggestionsOf,
  loanCompletionOf,
  NO_LENDER,
  normalizeLender,
  type LenderHistoryRow,
  type LoanLender,
  type LoanLenderKind,
} from "@/lib/loans/lender";
import { getSessionOrError } from "@/lib/supabase/server";
import { isValidIsoDate } from "@/lib/dates";

/**
 * Les gestes des emprunts en cours (#164, specs §4.13). Un emprunt est une
 * FICHE LIVRE (`findOrCreateBook`, comme tous les gestes du scan) avec une
 * ligne `loans` : hors inventaire, hors pile, hors barème. Écritures par le
 * client SESSION (RLS), filtrées par `user_id` en plus (défense en profondeur,
 * #377). « Je commence » depuis le segment passe par `startReadingForBook`,
 * qui ferme l'emprunt comme toute lecture qui commence.
 */

/** Ce que la feuille ajoute à un emprunt (#439) : la source et l'échéance, facultatives. */
export type LoanDetailsInput = { lender: LoanLender; dueAt: string | null };

const NO_LOAN_DETAILS: LoanDetailsInput = { lender: NO_LENDER, dueAt: null };

type ValidatedLoanDetails = { lender: LoanLender; dueAt: string | null };

/**
 * La source et l'échéance telles que le serveur les écrit, ou le message du
 * refus. L'échéance ne précède pas l'emprunt (contrainte
 * `loans_due_after_borrowed`) ; elle peut être passée : on note parfois un
 * emprunt en retard.
 */
function validateLoanDetails(details: LoanDetailsInput, borrowedAt: string | null): ValidatedLoanDetails | { error: string } {
  const lender = normalizeLender(details.lender.kind, details.lender.name);
  if (lender === null) return { error: LOAN_SERVER_COPY.invalidLender };
  const dueAt = details.dueAt === null ? null : validateFutureAllowedDate(details.dueAt);
  if (details.dueAt !== null && dueAt === null) return { error: LOAN_SERVER_COPY.invalidDueDate };
  if (isDueBeforeBorrowed(dueAt, borrowedAt)) return { error: LOAN_COPY.dueBeforeBorrowed };
  return { lender, dueAt };
}

/** Une date `YYYY-MM-DD` valide, future comprise : une échéance est dans l'avenir. */
function validateFutureAllowedDate(value: string): string | null {
  return isValidIsoDate(value) ? value : null;
}

/**
 * « Emprunté — à lire » — depuis la feuille du scan. Date FACULTATIVE (§4.13).
 * Re-noter un livre déjà dans les emprunts est IDEMPOTENT : le geste réussit,
 * et le message (« dans tes emprunts ») reste vrai. S'il précise la source ou
 * l'échéance (#439), il complète l'emprunt ouvert, sans effacer ce qu'il savait.
 */
export async function recordLoan(
  input: BookInput,
  borrowedAt: string | null,
  details: LoanDetailsInput = NO_LOAN_DETAILS,
): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const date = borrowedAt === null ? null : validateDate(borrowedAt);
  if (borrowedAt !== null && date === null) return { ok: false, error: "Date d'emprunt invalide." };
  const validated = validateLoanDetails(details, date);
  if ("error" in validated) return { ok: false, error: validated.error };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  const facts = await loadPileFacts(supabase, user.id, book.bookId);
  if ("error" in facts) return { ok: false, error: facts.error };
  const refusal = loanRefusalOf(facts);
  if (refusal) return { ok: false, error: refusal };

  const { data: inserted, error } = await supabase
    .from("loans")
    .insert({
      user_id: user.id,
      book_id: book.bookId,
      borrowed_at: date,
      lender_kind: validated.lender.kind,
      lender_name: validated.lender.name,
      due_at: validated.dueAt,
    })
    .select("id")
    .single();
  // Déjà dans les emprunts : l'index unique refuse le second — c'est le même fait, le geste a réussi.
  if (error && error.code !== UNIQUE_VIOLATION) {
    console.error("[loans] recordLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (error) await completeOpenLoan(supabase, user.id, book.bookId, validated);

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
  if (barcodeRaw === null) return { ok: false, error: LOAN_SERVER_COPY.matchUnavailable };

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
  if (!loan) return { ok: false, error: LOAN_SERVER_COPY.matchUnavailable };

  return attachScanToCodelessBook(supabase, user.id, loan.book_id, { ...input, barcodeRaw }, {
    unavailable: LOAN_SERVER_COPY.matchUnavailable,
    codeTaken: LOAN_SERVER_COPY.matchCodeTaken,
  });
}

/**
 * Le même emprunt re-noté avec plus de détails (#439) : la source et
 * l'échéance données complètent l'emprunt ouvert, jamais ne l'effacent
 * (`loanCompletionOf`, pur et testé : review #440). Jamais bloquant : le geste
 * a réussi, l'emprunt est dans la liste.
 */
async function completeOpenLoan(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  details: ValidatedLoanDetails,
): Promise<void> {
  if (details.lender.kind === null && details.dueAt === null) return;
  const { data: loan, error: readError } = await supabase
    .from("loans")
    .select("id, borrowed_at, lender_kind, lender_name, due_at")
    .eq("user_id", userId)
    .eq("book_id", bookId)
    .is("ended_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) {
    console.error("[loans] completeOpenLoan (lecture):", readError.message);
    return;
  }
  if (!loan) return;
  const patch = loanCompletionOf(loan, details.lender, details.dueAt);
  if (Object.keys(patch).length === 0) return;
  const { error } = await supabase
    .from("loans")
    .update(patch)
    .eq("id", loan.id)
    .eq("user_id", userId)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) console.error("[loans] completeOpenLoan:", error.message);
}

/** Ce que la petite feuille du segment réécrit d'un emprunt en cours (#439). */
export type LoanEditInput = LoanDetailsInput & { borrowedAt: string | null };

/**
 * La source, la date d'emprunt et l'échéance d'un emprunt EN COURS, depuis le
 * segment « Emprunts » (#439) : les anciens emprunts se complètent ainsi. Les
 * trois champs sont réécrits tels quels : vider un champ, c'est l'effacer.
 */
export async function updateLoanDetails(loanId: string, edit: LoanEditInput): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const borrowedAt = edit.borrowedAt === null ? null : validateDate(edit.borrowedAt);
  if (edit.borrowedAt !== null && borrowedAt === null) return { ok: false, error: "Date d'emprunt invalide." };
  const validated = validateLoanDetails(edit, borrowedAt);
  if ("error" in validated) return { ok: false, error: validated.error };

  const { error, count } = await session.supabase
    .from("loans")
    .update(
      {
        borrowed_at: borrowedAt,
        lender_kind: validated.lender.kind,
        lender_name: validated.lender.name,
        due_at: validated.dueAt,
      },
      { count: "exact" },
    )
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[loans] updateLoanDetails:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: LOAN_COPY.noLongerOpen };
  revalidatePath("/bibliotheque");
  return { ok: true };
}

/**
 * « Prolonger » (#439) : 21 jours de plus, comptés depuis la date prévue. Seul
 * un emprunt en cours ET daté se prolonge. `expectedDueAt` est l'échéance que
 * l'écran affichait : si la base en a une autre (un premier tap déjà passé),
 * rien ne bouge et l'échéance réelle est rendue (review #440). La nouvelle
 * échéance est rendue pour que l'écran l'affiche sans relire.
 */
export async function extendLoan(
  loanId: string,
  expectedDueAt: string,
): Promise<{ ok: true; dueAt: string } | { ok: false; error: string; dueAt?: string | null }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { data: loan, error: readError } = await session.supabase
    .from("loans")
    .select("due_at")
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .is("ended_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) {
    console.error("[loans] extendLoan (lecture):", readError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!loan) return { ok: false, error: LOAN_COPY.noLongerOpen };
  if (loan.due_at === null) return { ok: false, error: LOAN_SERVER_COPY.extendWithoutDueDate };
  // L'échéance de l'écran et celle de la base doivent être la même : sinon, un
  // premier « Prolonger » est déjà passé (ou l'emprunt a été modifié ailleurs).
  if (loan.due_at !== expectedDueAt) return { ok: false, error: LOAN_SERVER_COPY.extendConflict, dueAt: loan.due_at };

  const dueAt = extendedDueDateOf(loan.due_at);
  // L'échéance lue fait partie du filtre : deux « Prolonger » simultanés n'en font qu'un.
  const { error, count } = await session.supabase
    .from("loans")
    .update({ due_at: dueAt }, { count: "exact" })
    .eq("id", loanId)
    .eq("user_id", session.user.id)
    .eq("due_at", loan.due_at)
    .is("ended_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[loans] extendLoan:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: LOAN_SERVER_COPY.extendConflict };
  revalidatePath("/bibliotheque");
  return { ok: true, dueAt };
}

/** Combien d'emprunts passés la suggestion de noms relit, au plus. */
const LENDER_HISTORY_LIMIT = 200;

/**
 * Les noms déjà donnés à chaque source (#439), pour la feuille : les miens
 * seulement (RLS + filtre), les plus récents d'abord, sans doublon.
 */
export async function loadLenderSuggestions(): Promise<Record<LoanLenderKind, string[]>> {
  const suggestionsOf = (rows: LenderHistoryRow[]) =>
    ({ library: lenderSuggestionsOf(rows, "library"), person: lenderSuggestionsOf(rows, "person") }) satisfies Record<
      LoanLenderKind,
      string[]
    >;
  const empty = suggestionsOf([]);
  const session = await getSessionOrError();
  if (!session) return empty;

  const { data, error } = await session.supabase
    .from("loans")
    .select("lender_kind, lender_name, created_at")
    .eq("user_id", session.user.id)
    .not("lender_name", "is", null)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(LENDER_HISTORY_LIMIT);
  if (error) {
    console.error("[loans] loadLenderSuggestions:", error.message);
    return empty;
  }
  return suggestionsOf(data ?? []);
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
