import { CATEGORY_LABELS } from "@/lib/books/categories";
import { PICK_KIND_LABELS, type PickKind } from "@/lib/books/pick-kinds";
import { formatMonthFrench } from "@/lib/dates";
import { pluralize } from "@/lib/locale";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import type { BookCategory, MonthlyReport } from "@/lib/scoring/types";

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

/** +7,5 / −2 / 0 — les demi-points existent, la virgule est française. */
export const formatPoints = (points: number): string => {
  const text = String(Math.abs(points)).replace(".", ",");
  if (points > 0) return `+${text}`;
  if (points < 0) return `−${text}`;
  return "0";
};

/**
 * Le point signé + son unité accordée : « +3 pts », « +1 pt », « +0,5 pt »,
 * « −1 pt ». Le pluriel suit le français : « pt » sous 2, « pts » à partir de 2
 * (0, 0,5 et 1 restent singuliers). Sert au toast « Lecture terminée · +N pts »
 * (#73) — N vient toujours du barème réel, jamais recopié en dur.
 */
export const formatPointsLabel = (points: number): string =>
  `${formatPoints(points)} ${Math.abs(points) >= 2 ? "pts" : "pt"}`;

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
  if (resistedCount > 0) lines.push(`♡ J'ai résisté : ${pluralize(resistedCount, "livre repéré", "livres repérés")} (hors barème)`);
  for (const pick of picks) {
    lines.push(`${PICK_KIND_LABELS[pick.kind]} : ${pick.title}${pick.comment ? ` — ${pick.comment}` : ""}`);
  }
  return lines.join("\n");
}
