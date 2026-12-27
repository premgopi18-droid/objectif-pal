import type { Database } from "@/lib/supabase/database.types";
import type { IsoDate, Month, PurchaseFact } from "@/lib/scoring/types";

/**
 * « J'ai résisté » (#384, specs §4.22) — pure, testée. HORS BARÈME : le moteur
 * de score ne la lit jamais, le Bilan l'affiche à côté et le texte d'antenne
 * l'ajoute après le score.
 *
 * La règle, en miroir du malus : une envie REPÉRÉE dans le mois résiste si le
 * livre n'est pas ACHETÉ ce mois-là (repérée et achetée en décembre : pas de
 * résistance ; repérée en novembre, achetée en décembre : celle de novembre
 * reste acquise). Elle se dérive des achats du livre, pas de la clôture de l'envie :
 *  - « Retirer » ne défait pas une résistance déjà comptée ;
 *  - « je le possède déjà » (un cadeau) non plus, tant qu'aucun achat ne suit ;
 *  - un achat annulé (« Je ne l'ai pas acheté ») rend la résistance.
 * Le mois de l'ACHAT décide, pas son jour : un achat antidaté avant le repérage
 * dans le même mois reste un achat du mois. Le mois courant est provisoire,
 * comme le score. On compte des LIVRES : deux envies du même livre dans le mois
 * n'en font qu'une.
 */

type WishOrigin = Database["public"]["Enums"]["wishlist_origin"];

/** Une envie telle que le Bilan la charge : non supprimée, d'une fiche vivante. */
export type ResistWish = { bookId: string; origin: WishOrigin; wishedAt: IsoDate };

/**
 * Les repérages vécus. Exclues : `import` (une liste importée n'est pas une
 * résistance du mois de l'import, §12) et `release` (une sortie annoncée ne se
 * résiste qu'une fois parue — S2, encore ouvert, avec le calendrier).
 */
const RESISTING_ORIGINS: ReadonlySet<WishOrigin> = new Set<WishOrigin>(["scan", "title_search", "manual"]);

/** `2026-12-20` → `2026-12`. La comparaison lexicographique de `YYYY-MM` est chronologique. */
const monthOf = (date: IsoDate): Month => date.slice(0, 7);

export function countResisted(wishes: readonly ResistWish[], purchases: readonly PurchaseFact[], month: Month): number {
  const ofMonth = wishes.filter((wish) => RESISTING_ORIGINS.has(wish.origin) && monthOf(wish.wishedAt) === month);
  if (ofMonth.length === 0) return 0;

  const boughtThisMonth = new Set(
    purchases.filter((purchase) => monthOf(purchase.purchasedAt) === month).map((purchase) => purchase.bookId),
  );
  return new Set(ofMonth.map((wish) => wish.bookId).filter((bookId) => !boughtThisMonth.has(bookId))).size;
}
