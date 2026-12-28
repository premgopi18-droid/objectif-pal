import { classifyScannedCode, isBareUpc } from "@/lib/resolution/barcode-router";
import type { GcdIssue, GcdProvider } from "@/lib/resolution/providers/gcd";

/**
 * Qui peut entrer dans le PARTAGÉ (#399) — le cache de résolutions et le pool
 * de couvertures servent tous les comptes, et une erreur n'y guérit pas
 * d'elle-même. Un ISBN, un EAN de produit ou un UPC complet (supplément de 5
 * compris) désignent UN livre : admis. Un UPC nu désigne souvent la série
 * entière (`isBareUpc`) : admis seulement si GCD le connaît pour un seul
 * fascicule — sinon il reste au compte qui l'a scanné (décision du 28/12/2026).
 */

/** Les formes sous lesquelles GCD indexe un UPC nu : imprimée, ou EAN-13 (un zéro devant). */
export const gcdFormsOfBareUpc = (upc: string): string[] => [upc, `0${upc}`];

/** Les fascicules DISTINCTS d'un lot de lignes GCD : une série, un numéro — les variantes d'un numéro comptent une fois. */
export const countDistinctIssues = (issues: readonly Pick<GcdIssue, "seriesId" | "number">[]): number =>
  new Set(issues.map((issue) => `${issue.seriesId}|${issue.number}`)).size;

export type BarcodeIssueLookup = Pick<GcdProvider, "findIssuesByBarcode">;

/**
 * Vrai si le code peut alimenter le partagé. Ne consulte GCD que pour un UPC
 * nu ; une panne de GCD REFUSE (fermé par défaut) : mieux vaut une couverture
 * qui reste privée qu'un fascicule arbitraire servi à tout le monde.
 */
export async function isShareableBarcode(raw: string, gcd: BarcodeIssueLookup): Promise<boolean> {
  const code = classifyScannedCode(raw);
  if (code.type === "invalid") return false;
  if (!isBareUpc(code)) return true;
  try {
    return countDistinctIssues(await gcd.findIssuesByBarcode(gcdFormsOfBareUpc(code.raw))) === 1;
  } catch (error) {
    console.error("[shared-barcode] GCD:", error instanceof Error ? error.message : error);
    return false;
  }
}
