import type { Database } from "@/lib/supabase/database.types";
import type { IsoDate, Month, PurchaseFact } from "@/lib/scoring/types";

/**
 * « J'ai résisté » (#384, specs §4.22) — pure, testée. HORS BARÈME : le moteur
 * de score ne la lit jamais, le Bilan l'affiche à côté et le texte d'antenne
 * l'ajoute après le score.
 *
 * La règle, en miroir du malus : une envie REPÉRÉE dans le mois résiste si le
 * livre n'est pas ACHETÉ d'ici la fin du mois (repérée et achetée en décembre :
 * pas de résistance ; repérée en novembre, achetée en décembre : celle de
 * novembre reste acquise). « Acheté » = un achat actif du livre daté DANS le
 * mois, ou l'achat qui a CLOS cette envie, daté au plus tard à la fin du mois —
 * celui-là même antidaté avant le mois (« J'achète » le 03/01, daté du 28/12 :
 * pas de résistance en janvier, review #395 M3). Un achat d'un mois antérieur
 * qui n'a pas clos l'envie est un autre épisode (acheté, cédé, re-convoité) :
 * il ne défait rien. La règle se dérive des achats, pas de la clôture :
 *  - « Retirer » ne défait pas une résistance déjà comptée ;
 *  - « je le possède déjà » (un cadeau) non plus, tant qu'aucun achat ne suit ;
 *  - un achat annulé (« Je ne l'ai pas acheté ») rend la résistance : il n'est
 *    plus actif, et l'envie rouverte n'a plus d'achat qui la clôt.
 * Le mois courant est provisoire, comme le score. On compte des LIVRES : deux
 * envies du même livre dans le mois n'en font qu'une.
 */

type WishOrigin = Database["public"]["Enums"]["wishlist_origin"];

/** Une envie telle que le Bilan la charge : non supprimée, d'une fiche vivante. */
export type ResistWish = {
  bookId: string;
  origin: WishOrigin;
  wishedAt: IsoDate;
  /** La date de l'achat ACTIF qui a clos l'envie (`purchase_id`), sinon `null`. */
  closingPurchasedAt: IsoDate | null;
};

/**
 * Les repérages vécus. Exclues : `import` (une liste importée n'est pas une
 * résistance du mois de l'import, §12) et `release` (une sortie annoncée ne se
 * résiste qu'une fois parue — S2, encore ouvert, avec le calendrier).
 */
const RESISTING_ORIGINS: ReadonlySet<WishOrigin> = new Set<WishOrigin>(["scan", "title_search", "manual"]);

/** `2026-12-20` → `2026-12`. La comparaison lexicographique de `YYYY-MM` est chronologique. */
const monthOf = (date: IsoDate): Month => date.slice(0, 7);

const countsAsResistance = (wish: ResistWish): boolean => RESISTING_ORIGINS.has(wish.origin);

/** Le premier mois où une envie peut compter — `null` sans envie qui compte (une liste importée seule). */
export function firstResistMonth(wishes: readonly ResistWish[]): Month | null {
  const months = wishes.filter(countsAsResistance).map((wish) => monthOf(wish.wishedAt));
  return months.length === 0 ? null : months.reduce((earliest, candidate) => (candidate < earliest ? candidate : earliest));
}

export function countResisted(wishes: readonly ResistWish[], purchases: readonly PurchaseFact[], month: Month): number {
  const ofMonth = wishes.filter((wish) => countsAsResistance(wish) && monthOf(wish.wishedAt) === month);
  if (ofMonth.length === 0) return 0;

  const boughtThisMonth = new Set(
    purchases.filter((purchase) => monthOf(purchase.purchasedAt) === month).map((purchase) => purchase.bookId),
  );
  const isBought = (wish: ResistWish): boolean =>
    boughtThisMonth.has(wish.bookId) || (wish.closingPurchasedAt !== null && monthOf(wish.closingPurchasedAt) <= month);
  return new Set(ofMonth.filter((wish) => !isBought(wish)).map((wish) => wish.bookId)).size;
}
