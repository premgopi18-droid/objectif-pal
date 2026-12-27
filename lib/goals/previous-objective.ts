import { ALL_CATEGORIES } from "@/lib/scoring/types";
import type { BookCategory, Month, MonthlyObjective } from "@/lib/scoring/types";

/**
 * Reprendre l'objectif d'un mois précédent (#363, specs §4.11) — la partie
 * PURE : retrouver les cibles à proposer, et les lister dans l'ordre du barème.
 */

/** Un objectif déclaré, avec le mois d'où il vient (pour le nommer à l'écran). */
export type CarriedObjective = { month: Month; objective: MonthlyObjective };

const hasActiveTarget = (objective: MonthlyObjective) =>
  Object.values(objective).some((target) => (target ?? 0) > 0);

/**
 * Le DERNIER objectif déclaré strictement avant `month` — pas forcément M-1 :
 * un mois oublié (octobre 2026) ne doit pas faire perdre les cibles d'avant.
 * Les mois sont des `YYYY-MM` : l'ordre lexicographique est l'ordre du
 * calendrier. Un objectif sans aucune cible > 0 ne compte pas (en base il
 * n'existe pas, mais l'entrée reste défensive).
 */
export function findLatestObjectiveBefore(
  objectivesByMonth: Readonly<Record<Month, MonthlyObjective>>,
  month: Month,
): CarriedObjective | null {
  let latest: CarriedObjective | null = null;
  for (const [candidateMonth, objective] of Object.entries(objectivesByMonth)) {
    if (candidateMonth >= month || !hasActiveTarget(objective)) continue;
    if (latest === null || candidateMonth > latest.month) latest = { month: candidateMonth, objective };
  }
  return latest;
}

/** Une mise à jour optimiste : l'objectif d'un mois posé, ou retiré (`null`). */
export type ObjectiveUpdate = { month: Month; objective: MonthlyObjective | null };

/** Le réducteur de `useOptimistic` côté Bilan — ne mute jamais l'état reçu. */
export function applyObjectiveUpdate(
  current: Readonly<Record<Month, MonthlyObjective>>,
  { month, objective }: ObjectiveUpdate,
): Record<Month, MonthlyObjective> {
  const next = { ...current };
  if (objective) next[month] = objective;
  else delete next[month];
  return next;
}

/** Les cibles visées (> 0), dans l'ordre du barème — pour les pastilles. */
export function listActiveTargets(objective: MonthlyObjective): { category: BookCategory; target: number }[] {
  return ALL_CATEGORIES.flatMap((category) => {
    const target = objective[category] ?? 0;
    return target > 0 ? [{ category, target }] : [];
  });
}
