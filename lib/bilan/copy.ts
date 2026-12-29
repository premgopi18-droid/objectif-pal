import { pluralNoun } from "@/lib/locale";
import { formatPointsLabel } from "@/lib/scoring/report-text";
import type { YearToDate } from "@/lib/scoring/year-to-date";

/**
 * Les mots de « ton année en direct » (#368) — une ligne du Bilan, pour moi
 * seul : jamais dans le texte copiable, la carte image ni le cercle.
 */
export const YEAR_TO_DATE_COPY = {
  /** « Ton année 2027 : +14 pts » */
  total: (yearToDate: YearToDate) => `Ton année ${yearToDate.year} : ${formatPointsLabel(yearToDate.total)}`,
  /**
   * La part du mois en cours, toujours dite provisoire : « dont +4 pts ce
   * mois-ci, provisoires » ; en janvier, « tout est en cours, provisoires ».
   * L'accord suit celui de « pt/pts » (la règle de la locale).
   */
  provisional: (yearToDate: YearToDate) => {
    const provisional = pluralNoun(Math.abs(yearToDate.currentMonthTotal), "provisoire");
    return yearToDate.closedMonthCount === 0
      ? `tout est en cours, ${provisional}`
      : `dont ${formatPointsLabel(yearToDate.currentMonthTotal)} ce mois-ci, ${provisional}`;
  },
} as const;
