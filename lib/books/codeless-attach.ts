import "server-only";

import { revalidatePath } from "next/cache";
import type { BookInput } from "@/lib/books/actions";
import { adoptScannedCode } from "@/lib/books/book-writes";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { findLibraryBookById, type LibraryMatch } from "@/lib/books/library-lookup";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

export type CodelessAttachResult = { ok: true; match: LibraryMatch } | { ok: false; error: string };

/** Les deux refus que l'utilisateur lit, dans les mots du domaine (envie ou emprunt). */
export type CodelessAttachMessages = { unavailable: string; codeTaken: string };

/**
 * « Oui, c'est elle / lui » (#393, #426) : le livre d'une fiche SANS code reçoit
 * le code scanné (`adoptScannedCode`, la règle de `merge_books`). L'envie ou
 * l'emprunt reste OUVERT — le geste choisi ensuite dans la feuille (acheter,
 * posséder, commencer…) trouve désormais ce livre par son code et le ferme par
 * les portes existantes, comme pour tout livre.
 *
 * Rend le livre tel que le scan le retrouverait, relu par son ID (review #396,
 * M2) : la feuille se rouvre sur LUI, avec ses faits. L'appelant a déjà
 * authentifié, validé l'entrée et vérifié que la fiche désignée est ouverte et à soi.
 */
export async function attachScanToCodelessBook(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  input: BookInput & { barcodeRaw: string },
  messages: CodelessAttachMessages,
): Promise<CodelessAttachResult> {
  const adopted = await adoptScannedCode(supabase, userId, bookId, input);
  if (!adopted.ok) {
    if (adopted.reason === "code-taken") return { ok: false, error: messages.codeTaken };
    if (adopted.reason === "not-codeless") return { ok: false, error: messages.unavailable };
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath("/bibliotheque");
  const match = await findLibraryBookById(supabase, userId, bookId);
  return match ? { ok: true, match } : { ok: false, error: GENERIC_ERROR_MESSAGE };
}
