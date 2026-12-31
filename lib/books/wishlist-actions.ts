"use server";

import { revalidatePath } from "next/cache";
import type { BookInput, ScanActionResult } from "@/lib/books/actions";
import { attachScanToCodelessBook, type CodelessAttachResult } from "@/lib/books/codeless-attach";
import {
  findOrCreateBook,
  loadPileFacts,
  purchaseBook,
  scheduleManualEntryCache,
  UNIQUE_VIOLATION,
  validateBook,
  validateDate,
} from "@/lib/books/book-writes";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import { isInInventory } from "@/lib/library/derive-library";
import { compareIsoDates, earliestCurrentMonth } from "@/lib/dates";
import { getSessionOrError } from "@/lib/supabase/server";
import { SHEET_WISH_ORIGINS, WISHLIST_COPY, type SheetWishOrigin } from "@/lib/wishlist/copy";

/**
 * Les gestes des envies (#384, specs §4.22). Une envie est une FICHE LIVRE
 * (`findOrCreateBook`, comme tous les gestes du scan) avec une ligne de liste :
 * hors inventaire, hors barème. Écritures par le client SESSION (RLS), filtrées
 * par `user_id` en plus (défense en profondeur, #377).
 */

/** « ♡ Envie » — depuis la feuille du scan, de la recherche ou de la saisie. */
export async function recordWish(input: BookInput, wishedAt: string, origin: SheetWishOrigin): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const date = validateDate(wishedAt);
  if (!date) return { ok: false, error: "Date invalide." };
  // Pas de repérage dans un mois clos (#384, tranché par Prem le 27/12/2026) : la
  // feuille borne au 1ᵉʳ du mois LOCAL ; le serveur, qui ne connaît pas le fuseau de
  // l'appareil, refuse ce qui précède le plus ancien mois courant sur Terre (review #396, M1).
  if (date < `${earliestCurrentMonth()}-01`) return { ok: false, error: WISHLIST_COPY.wishedAtOutOfMonth };
  // L'origine vient du client : seules celles des portes livrées entrent ici. Limite
  // assumée (review #394, N2) : la RLS laisse un compte écrire ses propres envies par
  // PostgREST, `origin` compris — sans enjeu tant que « J'ai résisté » reste hors de
  // l'agrégat du cercle (§4.22) ; à verrouiller (trigger ou GRANT par colonnes) le jour
  // où il y entre.
  if (!SHEET_WISH_ORIGINS.includes(origin)) return { ok: false, error: GENERIC_ERROR_MESSAGE };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  // Un livre déjà à soi n'est pas une envie : LA règle d'inventaire partagée.
  const facts = await loadPileFacts(supabase, user.id, book.bookId);
  if ("error" in facts) return { ok: false, error: facts.error };
  if (isInInventory(facts)) return { ok: false, error: WISHLIST_COPY.alreadyOwned };

  const { error } = await supabase
    .from("wishlist_items")
    .insert({ user_id: user.id, book_id: book.bookId, origin, wished_at: date });
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, error: WISHLIST_COPY.alreadyWished };
    console.error("[wishlist] recordWish:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath("/bibliotheque");
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted };
}

/**
 * « ♡ Je veux l'avoir » (#439) — un emprunt qui a plu devient une envie, au
 * Journal ou au toast de « Rendu sans le lire ». La fiche existe déjà (aucun
 * `BookInput`) ; l'origine est `loan`, posée ici et jamais par le client.
 * Mêmes refus doux que `recordWish` : un livre à soi, une envie déjà ouverte,
 * un repérage hors du mois courant.
 */
export async function recordWishFromBook(bookId: string, wishedAt: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const date = validateDate(wishedAt);
  if (!date) return { ok: false, error: "Date invalide." };
  if (compareIsoDates(date, `${earliestCurrentMonth()}-01`) < 0) return { ok: false, error: WISHLIST_COPY.wishedAtOutOfMonth };

  // La fiche doit être à soi et vivante : la RLS refuserait l'insert, mais sans dire pourquoi.
  const [{ data: book, error: bookError }, facts] = await Promise.all([
    supabase.from("books").select("id").eq("id", bookId).eq("user_id", user.id).is("deleted_at", null).maybeSingle(),
    loadPileFacts(supabase, user.id, bookId),
  ]);
  if (bookError) {
    console.error("[wishlist] recordWishFromBook (fiche):", bookError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!book) return { ok: false, error: GENERIC_ERROR_MESSAGE };
  if ("error" in facts) return { ok: false, error: facts.error };
  if (isInInventory(facts)) return { ok: false, error: WISHLIST_COPY.alreadyOwned };

  const { error } = await supabase.from("wishlist_items").insert({ user_id: user.id, book_id: bookId, origin: "loan", wished_at: date });
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, error: WISHLIST_COPY.alreadyWished };
    console.error("[wishlist] recordWishFromBook:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  return { ok: true };
}

/** « Retirer » — l'envie quitte la liste (« Annuler » la remet). */
export async function dropWish(wishId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { error, count } = await session.supabase
    .from("wishlist_items")
    .update({ closed_at: new Date().toISOString(), close_reason: "dropped" }, { count: "exact" })
    .eq("id", wishId)
    .eq("user_id", session.user.id)
    .is("closed_at", null)
    .is("deleted_at", null);
  if (error) {
    console.error("[wishlist] dropWish:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: WISHLIST_COPY.noLongerListed };
  revalidatePath("/bibliotheque");
  return { ok: true };
}

/**
 * « Annuler » après « Retirer » : seule une envie RETIRÉE se rouvre — jamais une
 * achetée ou possédée — et jamais sur un livre devenu à soi entre-temps (review
 * #394, N3) : la même règle d'inventaire que `recordWish`.
 */
export async function restoreWish(wishId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { data: wish, error: readError } = await session.supabase
    .from("wishlist_items")
    .select("book_id")
    .eq("id", wishId)
    .eq("user_id", session.user.id)
    .eq("close_reason", "dropped")
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) {
    console.error("[wishlist] restoreWish (lecture):", readError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!wish) return { ok: false, error: WISHLIST_COPY.noLongerListed };
  const facts = await loadPileFacts(session.supabase, session.user.id, wish.book_id);
  if ("error" in facts) return { ok: false, error: facts.error };
  if (isInInventory(facts)) return { ok: false, error: WISHLIST_COPY.alreadyOwned };

  const { error, count } = await session.supabase
    .from("wishlist_items")
    .update({ closed_at: null, close_reason: null }, { count: "exact" })
    .eq("id", wishId)
    .eq("user_id", session.user.id)
    .eq("close_reason", "dropped")
    .is("deleted_at", null);
  if (error) {
    // Une autre envie a été notée pour ce livre entre-temps : l'index unique refuse la seconde.
    if (error.code === UNIQUE_VIOLATION) return { ok: false, error: WISHLIST_COPY.alreadyWished };
    console.error("[wishlist] restoreWish:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: WISHLIST_COPY.noLongerListed };
  revalidatePath("/bibliotheque");
  return { ok: true };
}

/**
 * « J'achète » depuis la liste : l'achat porte sur la MÊME fiche (aucune
 * nouvelle), le −1 s'applique normalement, l'envie se clôt et le livre entre
 * dans la pile (`purchaseBook`, le même chemin que le scan).
 */
export async function purchaseWish(wishId: string, purchasedAt: string): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const date = validateDate(purchasedAt);
  if (!date) return { ok: false, error: "Date d'achat invalide." };

  const { data: wish, error } = await supabase
    .from("wishlist_items")
    .select("book_id, books!inner (deleted_at)")
    .eq("id", wishId)
    .eq("user_id", user.id)
    .is("closed_at", null)
    .is("deleted_at", null)
    .is("books.deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[wishlist] purchaseWish:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!wish) return { ok: false, error: WISHLIST_COPY.noLongerListed };

  const purchase = await purchaseBook(supabase, user.id, wish.book_id, date);
  if ("error" in purchase) return { ok: false, error: purchase.error };
  return { ok: true, bookId: wish.book_id, bookAlreadyExisted: true, purchaseId: purchase.purchaseId };
}

/**
 * « Oui, c'est elle » (#393) : le livre d'une envie SANS code reçoit le code
 * scanné (`attachScanToCodelessBook`). L'envie reste OUVERTE — le geste choisi
 * ensuite dans la feuille (acheter, posséder…) trouve désormais ce livre par
 * son code et la clôt, comme pour toute envie.
 */
export async function attachScanToWish(wishId: string, input: BookInput): Promise<CodelessAttachResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const validationError = validateBook(input);
  if (validationError) return { ok: false, error: validationError };
  const { barcodeRaw } = input;
  if (barcodeRaw === null) return { ok: false, error: WISHLIST_COPY.matchUnavailable };

  const { data: wish, error } = await supabase
    .from("wishlist_items")
    .select("book_id")
    .eq("id", wishId)
    .eq("user_id", user.id)
    .is("closed_at", null)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[wishlist] attachScanToWish:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!wish) return { ok: false, error: WISHLIST_COPY.matchUnavailable };

  return attachScanToCodelessBook(supabase, user.id, wish.book_id, { ...input, barcodeRaw }, {
    unavailable: WISHLIST_COPY.matchUnavailable,
    codeTaken: WISHLIST_COPY.matchCodeTaken,
  });
}
