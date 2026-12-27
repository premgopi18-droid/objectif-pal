import "server-only";

import type { SessionSupabaseClient } from "@/lib/books/book-writes";

/**
 * Clore l'envie ACTIVE d'un livre quand il devient à soi (#384, specs §4.22) :
 * acheté (le −1 s'applique normalement, l'achat la référence) ou possédé
 * (« je le possède déjà », le cadeau reçu). « Je commence » et « Lu — emprunt »
 * ne touchent pas à la liste : lire n'est pas posséder.
 *
 * Jamais bloquant : le geste d'acquisition a déjà eu lieu, il ne doit pas
 * échouer parce que la liste a toussé. Une envie restée ouverte par erreur se
 * retire d'un tap, et le compteur « J'ai résisté » se dérive des ACHATS du
 * livre, pas de la clôture.
 */
export type WishClosure = { reason: "purchased"; purchaseId: string } | { reason: "owned" };

export async function closeActiveWish(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  closure: WishClosure,
): Promise<void> {
  const { error } = await supabase
    .from("wishlist_items")
    .update({
      closed_at: new Date().toISOString(),
      close_reason: closure.reason,
      purchase_id: closure.reason === "purchased" ? closure.purchaseId : null,
    })
    .eq("user_id", userId)
    .eq("book_id", bookId)
    .is("closed_at", null)
    .is("deleted_at", null);
  if (error) console.error("[wishlist] closeActiveWish:", error.message);
}
