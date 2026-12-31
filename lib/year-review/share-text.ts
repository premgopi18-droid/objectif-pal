import { CATEGORY_LABELS } from "@/lib/books/categories";
import { ALL_PICK_KINDS } from "@/lib/books/pick-kinds";
import { formatPoints } from "@/lib/scoring/report-text";
import { ALL_CATEGORIES } from "@/lib/scoring/types";
import { PICK_KIND_YEAR_LABELS, YEAR_REVIEW_COPY } from "./copy";
import { finishedSinceArrival, type YearReviewData } from "./derive-year-review";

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
 * restent à leur auteur (§4.19) ; jamais l'œuvre de l'année non plus (#373) :
 * elle n'est pas faite pour l'antenne, elle reste dans l'app. Ni le prêteur de
 * l'année (#439) : un nom de personne ne part pas à l'antenne.
 */
export function yearReviewToText(review: YearReviewData): string {
  const { volume, categories, score, pile } = review;
  const knownPages = volume.finished - volume.withoutPageCount;
  const sinceArrival = finishedSinceArrival(review);
  const lines: string[] = [TEXT.title(review.year, review.format, review.arrivedAfterYear)];

  // « dont N depuis mon arrivée » quand le total compte des rétrodatées (même
  // règle que la story) ; les pages si au moins une lecture les connaît, « sur
  // N » seulement quand certaines ne les connaissent pas.
  lines.push(
    TEXT.finished(
      volume.finished,
      review.arrivalMonth !== null && sinceArrival < volume.finished ? { count: sinceArrival, month: review.arrivalMonth } : null,
      knownPages > 0 ? { total: volume.pages, knownOn: volume.withoutPageCount > 0 ? knownPages : null } : null,
    ),
  );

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
    lines.push(
      TEXT.records({ month: review.bestMonthByScore.month, points: formatPoints(review.bestMonthByScore.score) }, review.bestMonthByFinished),
    );
  }

  lines.push(TEXT.pile(pile.start, pile.end));
  // La médiathèque à l'antenne (#439) — et elle seule : le prêteur de l'année reste dans l'app.
  if (pile.borrowedFromLibrary > 0) lines.push(TEXT.borrowed(pile.borrowedRead, pile.borrowedFromLibrary));

  // Les distinctions déjà triées par mois (dérivation) : regroupées par type, dans l'ordre éditorial.
  for (const kind of ALL_PICK_KINDS) {
    const entries = review.picks.filter((pick) => pick.kind === kind).map((pick) => TEXT.pickEntry(pick.month, pick.title));
    if (entries.length > 0) lines.push(TEXT.picks(PICK_KIND_YEAR_LABELS[kind], entries));
  }

  if (volume.undatedFinished > 0) lines.push(TEXT.undated(volume.undatedFinished));
  return lines.join("\n");
}
