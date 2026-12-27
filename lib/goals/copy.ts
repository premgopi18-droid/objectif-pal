import { formatMonthFrench } from "@/lib/dates";
import type { Month } from "@/lib/scoring/types";

/**
 * Les textes de la reprise d'objectif (#363, specs §4.11). Le composant pose,
 * il ne formule pas : les libellés vivent ici (convention i18n §4.18).
 */

export const OBJECTIVE_CARRY_COPY = {
  empty: "Pas encore d'objectif ce mois-ci.",
  carry: "Reprendre ces cibles",
  other: "Autre objectif",
  undo: "Annuler",
} as const;

/** L'encart qui montre les cibles proposées : « Comme en décembre 2026 ». */
export const carriedFromLabel = (month: Month) => `Comme en ${formatMonthFrench(month)}`;

/** Le toast après la reprise, celui qui porte « Annuler ». */
export const carriedToastMessage = (month: Month) => `Cibles de ${formatMonthFrench(month)} reprises ✓`;
