import type { BookInput } from "@/lib/books/actions";
import type { CodelessAttachResult } from "@/lib/books/codeless-attach";
import { attachScanToLoan } from "@/lib/books/loan-actions";
import type { CodelessKind } from "@/lib/books/match-codeless";
import { attachScanToWish } from "@/lib/books/wishlist-actions";

/**
 * La porte qui donne le code scanné à la fiche sans code — une par nature
 * (#393, #426). Testée (review #432, S2) : deux portes de même signature, une
 * erreur d'aiguillage passerait le typage et ferait échouer chaque « oui ».
 */
export const ATTACH_SCAN_TO: Record<CodelessKind, (id: string, input: BookInput) => Promise<CodelessAttachResult>> = {
  wish: attachScanToWish,
  loan: attachScanToLoan,
};
