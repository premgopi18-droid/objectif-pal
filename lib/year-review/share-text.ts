import { CATEGORY_LABELS } from "@/lib/books/categories";
import { ALL_PICK_KINDS } from "@/lib/books/pick-kinds";
import { formatPoints } from "@/lib/scoring/report-text";
import { ALL_CATEGORIES } from "@/lib/scoring/types";
import { PICK_KIND_YEAR_LABELS, YEAR_REVIEW_COPY } from "./copy";
import type { YearReviewData } from "./derive-year-review";

const TEXT = YEAR_REVIEW_COPY.shareText;

/**
 * La rétrospective en TEXTE (#371, specs §4.19) — ce que « Partager mon année »
 * met dans la feuille native ou le presse-papiers. Pure : une rétrospective
 * déjà dérivée en entrée, aucune donnée, aucune horloge.
 *
 * L'ordre suit le bilan du mois (catégories, achats non lus, objectifs, score),
 * puis ce que seule l'année raconte : le meilleur mois et le record de
 * lectures (story complète seulement — « Tes débuts » n'a pas assez de mois
 * pour élire un record), le voyage de la pile, les distinctions mois par mois,
 * et les « déjà lu » sans date, nommés à part (§4.13). Jamais les notes : elles
 * restent à leur auteur (§4.19).
 */
export function yearReviewToText(review: YearReviewData): string {
  const { volume, categories, score, pile } = review;
  const knownPages = volume.finished - volume.withoutPageCount;
  const lines: string[] = [TEXT.title(review.year, review.format, review.arrivalMonth, review.arrivedAfterYear)];

  // Les pages ne se disent que si au moins une lecture les connaît ; « sur N »
  // seulement quand certaines ne les connaissent pas.
  let finishedLine = TEXT.finished(volume.finished);
  if (knownPages > 0) {
    finishedLine += TEXT.pages(volume.pages);
    if (volume.withoutPageCount > 0) finishedLine += TEXT.pagesKnownOn(knownPages);
  }
  lines.push(finishedLine);

  for (const category of ALL_CATEGORIES) {
    const count = categories.counts[category];
    if (count > 0) lines.push(TEXT.category(CATEGORY_LABELS[category], count, formatPoints(categories.points[category])));
  }
  lines.push(TEXT.unread(score.unreadPurchaseCount, formatPoints(score.purchasePenalty)));
  if (score.objectivesSet > 0) {
    lines.push(TEXT.objectives(score.objectivesAchieved, score.objectivesSet, formatPoints(score.objectiveBonus)));
  }
  lines.push(TEXT.score(formatPoints(score.total)));

  // Une lecture datée rend son mois actif : en story complète, le meilleur mois au score existe toujours.
  if (review.format === "full" && review.bestMonthByScore !== null) {
    let recordLine = TEXT.bestScore(review.bestMonthByScore.month, formatPoints(review.bestMonthByScore.score));
    if (review.bestMonthByFinished !== null) {
      recordLine += TEXT.separator + TEXT.bestFinished(review.bestMonthByFinished.month, review.bestMonthByFinished.finished);
    }
    lines.push(recordLine);
  }

  lines.push(TEXT.pile(pile.start, pile.end));

  // Les distinctions déjà triées par mois (dérivation) : regroupées par type, dans l'ordre éditorial.
  for (const kind of ALL_PICK_KINDS) {
    const entries = review.picks.filter((pick) => pick.kind === kind).map((pick) => TEXT.pickEntry(pick.month, pick.title));
    if (entries.length > 0) lines.push(TEXT.picks(PICK_KIND_YEAR_LABELS[kind], entries));
  }

  if (volume.undatedFinished > 0) lines.push(TEXT.undated(volume.undatedFinished));
  return lines.join("\n");
}
