import { isBookInPile } from "@/lib/books/pile-guard";
import { finishedDatesOf, readingFactOf, type ReadingRow } from "@/lib/pal/derive-pal";
import { isPurchasePenalized } from "@/lib/scoring/monthly-report";
import type { IsoDate } from "@/lib/scoring/types";

/**
 * Ce que coûterait « J'achète » sur une envie, à cette date (#384, review #394
 * M2) — pure, testée. Une envie n'est pas de l'inventaire : ses seuls faits
 * sont les lectures de la fiche (un emprunt lu, puis convoité). On ne réécrit
 * aucune règle : la pile passe par le réducteur partagé (`isBookInPile`, avec
 * l'achat hypothétique), le malus par la règle 3 du barème.
 */
export type WishPurchaseOutcome = {
  /** Le livre entre (et reste) dans la pile — faux pour un déjà-lu (§3.3). */
  entersPile: boolean;
  /** Le −1 du mois s'applique — faux si une fin datée de ce mois ou d'avant l'efface. */
  penalized: boolean;
};

export function wishPurchaseOutcome(readings: readonly ReadingRow[], purchasedAt: IsoDate): WishPurchaseOutcome {
  return {
    entersPile: isBookInPile([{ purchased_at: purchasedAt, deleted_at: null }], [...readings]),
    penalized: isPurchasePenalized(purchasedAt, finishedDatesOf(readings.map(readingFactOf))),
  };
}
