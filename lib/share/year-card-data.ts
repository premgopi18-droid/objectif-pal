import { CATEGORY_LABELS } from "@/lib/books/categories";
import { APP_LOCALE, formatNumber } from "@/lib/locale";
import { formatPoints } from "@/lib/scoring/report-text";
import { ALL_CATEGORIES } from "@/lib/scoring/types";
import { formatSignedCount, MONTH_INITIALS, YEAR_REVIEW_COPY } from "@/lib/year-review/copy";
import type { YearReviewData } from "@/lib/year-review/derive-year-review";

/**
 * La carte image de l'ANNÉE — dérivation PURE de ce que le moteur écrit
 * (#371, specs §4.19). Le pendant de `deriveShareCardData` (carte du mois) :
 * une rétrospective déjà calculée + un pseudo → des chaînes prêtes à dessiner.
 * Aucun barème recopié : les points viennent du moteur (`deriveYearReview`),
 * leur écriture de `formatPoints`, l'ordre des lignes d'`ALL_CATEGORIES`.
 *
 * Comme le texte d'antenne : jamais les notes (la mieux notée reste à son
 * auteur), et la colonne des points SOMME au score — catégories, malus des
 * achats non lus, bonus des objectifs.
 */

const COPY = YEAR_REVIEW_COPY.shareCard;
const upper = (text: string): string => text.toLocaleUpperCase(APP_LOCALE);

export type YearShareCardRow = { label: string; count: string; points: number };

export type YearShareCardData = {
  brand: string;
  /** Le pseudo, en capitales — et son initiale sert de repli à la photo. */
  name: string;
  /** « 2026 », « 2026 · ARRIVÉE EN JUILLET », « MES DÉBUTS 2026 »… */
  dateLabel: string;
  scoreLabel: string;
  /** « +85,5 », « −1 », « 0 ». */
  score: string;
  /** Lectures, pages, variation de la pile — dans cet ordre (colonnes de la grille). */
  trio: { value: string; label: string }[];
  /** 12 barres, janvier → décembre : la part du mois record (0 → 1). */
  graph: { initial: string; ratio: number; beforeArrival: boolean }[];
  tableHeaders: { label: string; count: string; points: string };
  /** 8 lignes : les 6 catégories, l'achat non lu, les objectifs atteints. */
  rows: YearShareCardRow[];
  /** La note de bas de carte (pages partielles, barres pâles), ou null. */
  footnote: string | null;
};

export function deriveYearShareCardData(review: YearReviewData, displayName: string): YearShareCardData {
  const { volume, score, pile, categories } = review;
  const knownPagesOn = volume.finished - volume.withoutPageCount;
  const partialPages = knownPagesOn > 0 && volume.withoutPageCount > 0;
  const peak = Math.max(0, ...review.months.map((point) => point.finished));
  const hasRetroBars = !review.arrivedAfterYear && review.months.some((point) => point.beforeArrival && point.finished > 0);

  const arrival = review.arrivedAfterYear
    ? ({ kind: "after" } as const)
    : review.arrivalMonth !== null && review.months.some((point) => point.beforeArrival)
      ? ({ kind: "during", month: review.arrivalMonth } as const)
      : null;

  const footnotes = [
    partialPages ? COPY.pagesFootnote(knownPagesOn) : null,
    hasRetroBars ? COPY.retroFootnote : null,
  ].filter((note): note is string => note !== null);

  return {
    brand: upper(COPY.brand),
    name: upper(displayName),
    dateLabel: upper(COPY.dateLabel(review.year, review.format, arrival)),
    scoreLabel: upper(COPY.scoreLabel),
    score: formatPoints(score.total),
    trio: [
      { value: formatNumber(volume.finished), label: upper(COPY.finishedLabel) },
      { value: knownPagesOn > 0 ? formatNumber(volume.pages) : COPY.missing, label: upper(COPY.pagesLabel(partialPages)) },
      { value: formatSignedCount(pile.end - pile.start), label: upper(COPY.pileLabel) },
    ],
    graph: review.months.map((point) => ({
      initial: MONTH_INITIALS[Number(point.month.slice(5, 7)) - 1] ?? "",
      ratio: peak > 0 ? point.finished / peak : 0,
      beforeArrival: point.beforeArrival,
    })),
    tableHeaders: {
      label: upper(COPY.tableHeaders.label),
      count: upper(COPY.tableHeaders.count),
      points: upper(COPY.tableHeaders.points),
    },
    rows: [
      ...ALL_CATEGORIES.map((category) => ({
        label: CATEGORY_LABELS[category],
        count: formatNumber(categories.counts[category]),
        points: categories.points[category],
      })),
      { label: COPY.unreadLabel, count: formatNumber(score.unreadPurchaseCount), points: score.purchasePenalty },
      {
        label: COPY.objectivesLabel,
        count: score.objectivesSet > 0 ? COPY.objectivesCount(score.objectivesAchieved, score.objectivesSet) : COPY.missing,
        points: score.objectiveBonus,
      },
    ],
    footnote: footnotes.length > 0 ? footnotes.join(COPY.footnoteSeparator) : null,
  };
}
