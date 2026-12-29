import { CATEGORY_LABELS } from "@/lib/books/categories";
import { PICK_KIND_LABELS, type PickKind } from "@/lib/books/pick-kinds";
import { formatMonthFrench } from "@/lib/dates";
import { resistedShareLine } from "@/lib/wishlist/resisted-copy";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import type { BookCategory, MonthlyReport } from "@/lib/scoring/types";
import { formatNumber, pluralNoun } from "@/lib/locale";

/**
 * Le bilan en TEXTE — ce que le bouton « Copier pour l'antenne » met dans le
 * presse-papiers (specs §4.5). Pure transformation d'un `MonthlyReport` déjà
 * calculé : aucune donnée, aucune horloge — testable comme le moteur.
 */

/** Une distinction prête pour le texte : le libellé vient de son `kind`. */
export type PickLine = {
  kind: PickKind;
  title: string;
  comment: string | null;
};

/** +7,5 / −2 / 0 — les demi-points existent, la virgule vient de la locale ; le moins est U+2212. */
export const formatPoints = (points: number): string => {
  const text = formatNumber(Math.abs(points));
  if (points > 0) return `+${text}`;
  if (points < 0) return `−${text}`;
  return "0";
};

/**
 * L'unité accordée au nombre de points : « pt » / « pts ». La règle vient de la
 * locale — en `fr`, « pt » sous 2 (0, 0,5, 1 et 1,5 sont singuliers), « pts »
 * à partir de 2 ; le signe ne compte pas.
 */
export const pointsUnit = (points: number): string => pluralNoun(Math.abs(points), "pt", "pts");

/**
 * Le point signé + son unité accordée : « +3 pts », « +1 pt », « +0,5 pt »,
 * « −1 pt ». Sert au toast « Lecture terminée · +N pts » (#73) — N vient
 * toujours du barème réel, jamais recopié en dur.
 */
export const formatPointsLabel = (points: number): string => `${formatPoints(points)} ${pointsUnit(points)}`;

/**
 * Le texte à lire à l'antenne — copiable en un tap. Les distinctions du mois
 * s'ajoutent après le score (décision du 18/07/2026, specs §4.4) : ce qu'on
 * lit à l'antenne n'est pas qu'un décompte. L'appelant les fournit déjà
 * ordonnées (ALL_PICK_KINDS) — la fonction reste pure.
 *
 * « J'ai résisté » (#384, §4.22) suit le score, HORS BARÈME : le compte vient de
 * l'appelant (`countResisted`), jamais du bilan — et la ligne n'existe pas à 0.
 */
export function reportToText(report: MonthlyReport, picks: PickLine[] = [], { resistedCount = 0 }: { resistedCount?: number } = {}): string {
  const lines: string[] = [`Objectif PAL — bilan de ${formatMonthFrench(report.month)}`];
  for (const [category, count] of Object.entries(report.finishedByCategory) as [BookCategory, number][]) {
    if (count === 0) continue;
    const points = count * SCORING_SCALE.pointsByCategory[category];
    lines.push(`${CATEGORY_LABELS[category]} : ${count} (${formatPoints(points)})`);
  }
  if (report.readingPoints === 0) lines.push("Aucune lecture terminée ce mois-ci.");
  lines.push(`Achats non lus : ${report.unreadPurchaseCount} (${formatPoints(report.purchasePenalty)})`);
  if (report.objective) {
    lines.push(`Objectif du mois : ${report.objective.achieved ? `atteint (${formatPoints(report.objective.bonus)})` : "manqué"}`);
  }
  lines.push(`Score du mois : ${formatPoints(report.total)}`);
  if (resistedCount > 0) lines.push(resistedShareLine(resistedCount));
  for (const pick of picks) {
    lines.push(`${PICK_KIND_LABELS[pick.kind]} : ${pick.title}${pick.comment ? ` — ${pick.comment}` : ""}`);
  }
  return lines.join("\n");
}
