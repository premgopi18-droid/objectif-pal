import type { BookCategory } from "@/lib/scoring/types";
import { formatNumber, pluralSelect, pluralize } from "@/lib/locale";

/**
 * L'alignement de catégorie par série (#257) — la partie PURE : ce que la
 * feuille de proposition affiche, et rien d'autre. Le ciblage du lot vit en
 * SQL (`applyCategoryToSeries` : même `series_id` du référentiel partagé
 * depuis #291 — plus une égalité de texte —, catégorie différente, scopé
 * user) ; le COMPTE vient du serveur (`updateBookDetails` le renvoie avec
 * l'enregistrement, compté en même temps que lui, et seulement quand la
 * catégorie a changé — #333, item 12-c) — la Biblio n'affiche que l'inventaire, un compte client
 * aurait raté les emprunts lus de la même série.
 */

/** Ce que l'enregistrement d'une fiche renvoie quand la série diverge. */
export type SeriesAlignProposal = {
  /** La série du référentiel (#291) — la clé exacte du lot. */
  seriesId: string;
  /** Le nom affiché dans la feuille. */
  seriesName: string;
  category: BookCategory;
  /** Les AUTRES livres de la série qui portent une autre catégorie. */
  divergentCount: number;
};

/**
 * Les textes de la feuille — accordés au compte, le libellé de catégorie en
 * paramètre (la vérité des libellés reste CATEGORY_LABELS, pas ici).
 */
export function seriesAlignSheetCopy(
  proposal: SeriesAlignProposal,
  categoryLabel: string,
): { title: string; body: string; cta: string } {
  const { seriesName, divergentCount } = proposal;
  return {
    title: `Toute la série en « ${categoryLabel} » ?`,
    body: pluralSelect(divergentCount, {
      one: `${formatNumber(divergentCount)} autre tome de « ${seriesName} » a une autre catégorie. Les points de ses lectures suivront la nouvelle.`,
      other: `${formatNumber(divergentCount)} autres tomes de « ${seriesName} » ont une autre catégorie. Les points de leurs lectures suivront la nouvelle.`,
    }),
    cta: pluralSelect(divergentCount, {
      exactlyOne: "Appliquer à l'autre tome",
      one: `Appliquer à ${formatNumber(divergentCount)} tome`,
      other: `Appliquer aux ${formatNumber(divergentCount)} tomes`,
    }),
  };
}

/**
 * Le toast après application — sur le compte RÉEL renvoyé par l'UPDATE, jamais
 * sur celui de la proposition : entre la feuille et le tap, un autre onglet a
 * pu bouger.
 */
export function seriesAlignedToastMessage(updated: number, categoryLabel: string): string {
  // 0 = un autre onglet a déjà aligné entre la proposition et le tap : un
  // fait à annoncer, pas un « 0 tome passé » qui sonnerait comme un échec.
  if (updated === 0) return "La série était déjà alignée.";
  return `${pluralize(updated, "tome passé", "tomes passés")} en « ${categoryLabel} » ✓`;
}
