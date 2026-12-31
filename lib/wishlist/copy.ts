import { pluralize } from "@/lib/locale";
import type { Database } from "@/lib/supabase/database.types";
import { formatPointsLabel } from "@/lib/scoring/report-text";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import type { WishPurchaseOutcome } from "@/lib/wishlist/purchase-outcome";

/**
 * Les textes des envies (#384, specs §4.22) — le fichier de copy du domaine
 * (§4.18) : le composant pose, il ne formule pas.
 */

/** Les origines qu'une envie peut avoir aujourd'hui (lot 3). `release` et `import` viendront avec leurs portes. */
export const SHEET_WISH_ORIGINS = ["scan", "title_search", "manual"] as const;
export type SheetWishOrigin = (typeof SHEET_WISH_ORIGINS)[number];

export const WISHLIST_COPY = {
  segment: "Envies",
  alreadyOwned: "Ce livre est déjà dans ta bibliothèque — pas besoin d'en avoir envie.",
  alreadyWished: "Ce livre est déjà sur ta liste d'envies.",
  noLongerListed: "Cette envie n'est plus sur ta liste.",
  wishedAtOutOfMonth: "Une envie se note dans le mois en cours — « J'ai résisté » ne réécrit pas un mois clos.",
  saved: "♡ Noté sur ta liste d'envies.",
  dropped: "Retirée de ta liste.",
  undo: "Annuler",
  restored: "Remise sur ta liste.",
  purchaseCta: "J'achète",
  purchaseDateLabel: "Acheté le",
  purchaseConfirm: "Enregistrer l'achat",
  dropCta: "Retirer",
  cancel: "Annuler",
  empty:
    "Aucune envie pour l'instant. Au scan, en librairie ou dans la recherche, « ♡ Envie » note un livre sans l'acheter — il n'entre ni dans ta pile ni dans ton score.",
  intro: "Ce que tu convoites, sans l'avoir acheté : hors pile, hors barème.",
  onYourList: "♡ Sur ta liste d'envies — c'est le moment de l'acheter ?",
  loadError: "Impossible de charger tes envies — réessaie.",
  backToWishlist: "Retiré de ta bibliothèque — il retourne sur ta liste d'envies.",
  // Le rapprochement au scan d'une envie sans code (#393).
  matchQuestion: "♡ C'est l'envie que tu avais notée ?",
  matchAccept: "Oui, c'est elle",
  matchDecline: "Non",
  matchDeclineLabel: "Non, ce n'est pas cette envie",
  matchUnavailable: "Cette envie a changé entre-temps — ce livre sera noté à part.",
  matchCodeTaken: "Ce livre est déjà dans ta bibliothèque, sur une autre fiche — le geste ira sur elle, l'envie reste à part.",
} as const;

/** La question, avec le titre de l'envie ou de l'emprunt : l'utilisateur reconnaît ce qu'il a noté. */
export const codelessMatchTitle = (title: string): string => `« ${title} »`;

/** Le libellé de l'origine d'une envie, sous son titre. */
export const WISH_ORIGIN_LABELS: Record<Database["public"]["Enums"]["wishlist_origin"], string> = {
  scan: "📷 Scannée",
  title_search: "🔎 Trouvée par recherche",
  manual: "✍️ Saisie à la main",
  release: "🗓 Sortie annoncée",
  import: "📥 Importée",
  // « ♡ Je veux l'avoir » après un emprunt (#439).
  loan: "📚 Après un emprunt",
};

/** « 3 envies » — le compte du segment. */
export const wishCountLabel = (count: number): string => pluralize(count, "envie");

/** Le malus du barème, formaté par la règle partagée — jamais recopié (CLAUDE.md). */
const PENALTY_LABEL = formatPointsLabel(SCORING_SCALE.unreadPurchasePenalty);

/** Le bouton de confirmation : le malus n'est annoncé que s'il s'applique (review #394, M2). */
export const wishPurchaseConfirmLabel = (outcome: WishPurchaseOutcome): string =>
  outcome.penalized ? `${WISHLIST_COPY.purchaseConfirm} · ${PENALTY_LABEL}` : WISHLIST_COPY.purchaseConfirm;

/** L'achat confirmé : ce qu'il fait VRAIMENT à la pile et au score. */
export const wishPurchasedMessage = (outcome: WishPurchaseOutcome): string => {
  const pile = outcome.entersPile ? "il entre dans ta pile" : "déjà lu, il n'entre pas dans ta pile";
  return outcome.penalized ? `Acheté : ${pile} (${PENALTY_LABEL}, effaçable).` : `Acheté : ${pile}.`;
};

/** Les noms accessibles des gestes d'une ligne — N envies, N boutons qu'un lecteur d'écran distingue (review #394, N7). */
export const wishPurchaseAriaLabel = (title: string): string => `J'achète « ${title} »`;
export const wishDropAriaLabel = (title: string): string => `Retirer « ${title} » de ta liste d'envies`;
