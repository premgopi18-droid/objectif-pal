import { addMonths } from "@/lib/dates";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import type { Month, MonthlyObjective, PurchaseFact, ReadingFact } from "@/lib/scoring/types";

/**
 * « Ton année en direct » (#368) — le cumul de l'année civile, mois en cours
 * compris, pour moi seul. Logique PURE, testée.
 *
 * Zéro règle nouvelle : la somme des bilans de janvier au mois en cours, par le
 * moteur existant (`computeMonthlyReport`), mois par mois. Les mois clos y
 * valent exactement leur bilan ; le mois en cours vaut ce qu'affiche le score
 * du mois au même instant — provisoire (un achat le fait baisser, la lecture
 * du livre le fait remonter). Jamais partagé : le mois en cours reste secret
 * pour le cercle (#243).
 */
export type YearToDate = {
  /** `YYYY`, celle du mois en cours. */
  year: string;
  /** La somme des mois clos de l'année (janvier → mois précédent). */
  closedTotal: number;
  /** Le score du mois en cours, provisoire. */
  currentMonthTotal: number;
  total: number;
  /** Combien de mois clos dans l'année — 0 en janvier : « tout est en cours ». */
  closedMonthCount: number;
};

/**
 * Le cumul sous un AUTRE score du mois en cours — l'objectif posé au tap le
 * change avant la réponse du serveur (#363) ; les mois clos, eux, ne bougent pas.
 */
export const withCurrentMonthTotal = (yearToDate: YearToDate, currentMonthTotal: number): YearToDate => ({
  ...yearToDate,
  currentMonthTotal,
  total: yearToDate.closedTotal + currentMonthTotal,
});

export function computeYearToDate(
  currentMonth: Month,
  facts: { readings: ReadingFact[]; purchases: PurchaseFact[] },
  objectivesByMonth: Record<Month, MonthlyObjective>,
): YearToDate {
  const year = currentMonth.slice(0, 4);
  const reportOf = (month: Month) =>
    computeMonthlyReport(month, {
      readings: facts.readings,
      purchases: facts.purchases,
      objective: objectivesByMonth[month] ?? null,
    }).total;

  let closedTotal = 0;
  let closedMonthCount = 0;
  // `YYYY-MM` : l'ordre lexicographique est l'ordre chronologique.
  for (let month = `${year}-01`; month < currentMonth; month = addMonths(month, 1)) {
    closedTotal += reportOf(month);
    closedMonthCount += 1;
  }
  const currentMonthTotal = reportOf(currentMonth);
  return { year, closedTotal, currentMonthTotal, total: closedTotal + currentMonthTotal, closedMonthCount };
}
