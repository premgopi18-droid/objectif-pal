import { pluralize } from "@/lib/locale";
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
} as const;

/** Le libellé de l'origine d'une envie, sous son titre. */
export const WISH_ORIGIN_LABELS: Record<"scan" | "title_search" | "manual" | "release" | "import", string> = {
  scan: "📷 Scannée",
  title_search: "🔎 Trouvée par recherche",
  manual: "✍️ Saisie à la main",
  release: "🗓 Sortie annoncée",
  import: "📥 Importée",
};

/** La section « Hors barème » du Bilan (§4.22) : le compte du mois, ou ce que veut dire zéro. */
export const RESISTED_COPY = {
  label: "Hors barème",
  none: "Pas de résistance ce mois-ci — la ligne n'apparaît pas dans le bilan partagé.",
  hint: "Repérés ce mois-ci, pas achetés ce mois-ci. Le barème n'en sait rien.",
} as const;

/** « ♡ J'ai résisté à 3 livres repérés » — provisoire tant que le mois court. */
export const resistedLabel = (count: number, isCurrentMonth: boolean): string =>
  `♡ J'ai résisté à ${pluralize(count, "livre repéré", "livres repérés")}${isCurrentMonth ? " — pour l'instant" : ""}.`;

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
