import { NETWORK_ERROR_MESSAGE } from "@/lib/books/errors";

/**
 * Une Server Action qui REJETTE (réseau coupé, serveur injoignable) devient un
 * refus lisible, jamais un geste muet — l'enveloppe des listes optimistes
 * (envies, emprunts) : la ligne revient et le message le dit.
 */
export async function settleAction<T extends { ok: boolean }>(action: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await action();
  } catch {
    return { ok: false, error: NETWORK_ERROR_MESSAGE };
  }
}
