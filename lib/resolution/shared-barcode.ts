import { classifyScannedCode, isBareUpc } from "@/lib/resolution/barcode-router";
import type { GcdIssue, GcdProvider } from "@/lib/resolution/providers/gcd";
import { GCD_UNNUMBERED_ISSUE_NUMBER } from "@/lib/resolution/types";

/**
 * Qui peut entrer dans le PARTAGÉ (#399) — le cache de résolutions et le pool
 * de couvertures servent tous les comptes, et une erreur n'y guérit pas
 * d'elle-même. Un ISBN, un EAN de produit ou un UPC complet (supplément de 5
 * compris) désignent UN livre : admis. Un UPC nu désigne souvent la série
 * entière (`isBareUpc`) : admis seulement si GCD le connaît pour un seul
 * fascicule — sinon il reste au compte qui l'a scanné (décision du 28/12/2026).
 * La règle vaut à l'écriture ET à la relecture : une série qui démarre n'a
 * qu'un numéro sous son UPC nu, le dump suivant lui en ajoute (review #400, I2).
 */

/**
 * Les codes sous lesquels GCD peut indexer un UPC : le code et sa base, sous
 * leur forme imprimée ou EAN-13 (un zéro devant). LA liste de la cascade
 * (match exact) et de la règle d'admission — les deux comptent sur les mêmes
 * lignes (review #400, M1/M2).
 */
export const gcdLookupCodes = (raw: string, base: string): string[] => [...new Set([raw, `0${raw}`, base, `0${base}`])];

/**
 * Les fascicules DISTINCTS d'un lot de lignes GCD : une série, un numéro — les
 * variantes d'un numéro comptent une fois. Un fascicule SANS numéro est
 * compté pour lui-même (review #400, M3) : deux spéciaux d'une même série
 * sous un même code ne sont pas un seul livre.
 */
export const countDistinctIssues = (issues: readonly Pick<GcdIssue, "gcdId" | "seriesId" | "number">[]): number =>
  new Set(
    issues.map((issue) =>
      issue.number === "" || issue.number === GCD_UNNUMBERED_ISSUE_NUMBER ? `gcd:${issue.gcdId}` : `${issue.seriesId}|${issue.number}`,
    ),
  ).size;

export type BarcodeIssueLookup = Pick<GcdProvider, "findIssuesByBarcode">;

/**
 * Vrai si le code peut alimenter le partagé. Ne consulte GCD que pour un UPC
 * nu ; une panne de GCD REFUSE (fermé par défaut) : mieux vaut une couverture
 * qui reste privée qu'un fascicule arbitraire servi à tout le monde.
 */
export async function isShareableBarcode(raw: string, gcd: BarcodeIssueLookup): Promise<boolean> {
  const code = classifyScannedCode(raw);
  if (code.type === "invalid") return false;
  if (code.type !== "upc" || !isBareUpc(code)) return true;
  try {
    return countDistinctIssues(await gcd.findIssuesByBarcode(gcdLookupCodes(code.raw, code.base))) === 1;
  } catch (error) {
    console.error("[shared-barcode] GCD:", error instanceof Error ? error.message : error);
    return false;
  }
}
