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
   * mois-ci, provisoires » — l'accord suit celui de « pt/pts » (la règle de la
   * locale). En janvier, tout vient du mois en cours : « tout est provisoire »
   * (invariable — il n'y a pas de points à qui s'accorder, review #407).
   */
  provisional: (yearToDate: YearToDate) =>
    yearToDate.closedMonthCount === 0
      ? "tout est provisoire"
      : `dont ${formatPointsLabel(yearToDate.currentMonthTotal)} ce mois-ci, ${pluralNoun(Math.abs(yearToDate.currentMonthTotal), "provisoire")}`,
} as const;
