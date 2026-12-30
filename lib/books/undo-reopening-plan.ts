import { appDateOfTimestamp } from "@/lib/dates";
import type { OwnershipRow } from "@/lib/pal/derive-pal";
import type { IsoDate } from "@/lib/scoring/types";

/**
 * « Annuler » un rachat qui avait ROUVERT une possession cédée (review #424) —
 * pur, testé ; \`softDeletePurchase\` ne fait que l'exécuter.
 *
 * Le rachat rouvre la ligne en gardant la cession comme frontière (#413). Si
 * l'achat annulé était la SEULE acquisition de l'épisode courant, la
 * réouverture n'a plus de raison d'être : la cession revient, et le livre
 * retrouve l'histoire qu'il avait avant le mauvais tap (hors pile, sa cession
 * dans les flux). Sinon l'épisode courant tient par autre chose, et rien ne
 * bouge :
 *  - un autre achat actif après la frontière, ou une date d'acquisition
 *    déclarée après elle ;
 *  - une réouverture par DÉCLARATION (« possédé, déjà lu », redéclaration) :
 *    elle remet le jour de déclaration à neuf, après la frontière — le rachat,
 *    lui, garde celui de l'étagère close. C'est ce jour qui les distingue.
 */
export function planReopeningUndo(
  ownership: Pick<OwnershipRow, "owned_since" | "disposed_at" | "deleted_at" | "declared_at" | "reopened_after"> | null,
  remainingPurchaseDates: readonly IsoDate[],
  undonePurchaseDate: IsoDate,
): { disposedAt: IsoDate } | null {
  if (ownership === null || ownership.deleted_at !== null || ownership.disposed_at !== null) return null;
  const boundary = ownership.reopened_after;
  if (boundary === null || undonePurchaseDate <= boundary) return null;
  if (remainingPurchaseDates.some((purchasedAt) => purchasedAt > boundary)) return null;
  if (ownership.owned_since !== null && ownership.owned_since > boundary) return null;
  const declaredOn = appDateOfTimestamp(ownership.declared_at);
  if (declaredOn !== null && declaredOn > boundary) return null;
  return { disposedAt: boundary };
}
