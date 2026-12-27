import { pluralize } from "@/lib/locale";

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
} as const;

/** Le libellé de l'origine d'une envie, sous son titre. */
export const WISH_ORIGIN_LABELS: Record<"scan" | "title_search" | "manual" | "release" | "import", string> = {
  scan: "📷 Scannée",
  title_search: "🔎 Trouvée par recherche",
  manual: "✍️ Saisie à la main",
  release: "🗓 Sortie annoncée",
  import: "📥 Importée",
};

/** « 3 envies » — le compte du segment. */
export const wishCountLabel = (count: number): string => pluralize(count, "envie");

/** L'achat confirmé, avec le malus du barème (jamais recopié). */
export const wishPurchasedMessage = (penaltyPoints: number): string =>
  `Acheté (−${penaltyPoints}, effaçable) : il entre dans ta pile.`;
