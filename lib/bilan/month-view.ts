import { openingBilanMonth } from "@/lib/bilan/routes";
import { ALL_PICK_KINDS, type PickKind } from "@/lib/books/pick-kinds";
import { compareText } from "@/lib/locale";
import type { BilanReadingFact } from "@/lib/scoring/closed-months";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import type { PickLine } from "@/lib/scoring/report-text";
import type { IsoDate, Month, MonthlyObjective, MonthlyReport, PurchaseFact } from "@/lib/scoring/types";
import { computeYearToDate, type YearToDate } from "@/lib/scoring/year-to-date";
import { countResisted, firstResistMonth, type ResistWish } from "@/lib/wishlist/derive-resisted";
import { yearReviewAnnouncement, type YearReviewAnnouncement } from "@/lib/year-review/availability";

/**
 * Le Bilan d'UN mois, dérivé côté SERVEUR (#333, item 11). Logique PURE, testée.
 *
 * La page charge tous les faits (le contrat du moteur : les lectures terminées
 * de tous les mois, pour l'annulation du malus) mais n'envoie au navigateur que
 * ce que le mois affiché montre. Avant, toutes les lectures de tous les mois
 * descendaient au client avec six métadonnées par livre, et chaque changement
 * de mois rejouait le moteur sur l'appareil. Zéro règle nouvelle : tout vient
 * des moteurs existants.
 */

/** Une distinction telle que la page la charge (mois en `YYYY-MM`). */
export type MonthlyPickRecord = {
  month: string;
  kind: PickKind;
  readingId: string;
  comment: string | null;
};

export type BilanMonthFacts = {
  readings: readonly BilanReadingFact[];
  purchases: readonly PurchaseFact[];
  /** Les envies, tous mois (#384) — « J'ai résisté », hors barème. Absentes si leur lecture a échoué. */
  wishes: readonly ResistWish[];
  objectivesByMonth: Readonly<Record<Month, MonthlyObjective>>;
  picks: readonly MonthlyPickRecord[];
};

export type BilanMonthView = {
  /** Le mois affiché. */
  month: Month;
  /** Le jour de la vue — celui de l'appareil (`viewDayOf`), le jour de l'app à défaut. */
  today: IsoDate;
  /** Le mois courant de la vue, celui de `today`. */
  currentMonth: Month;
  /** Le bilan du mois, sous l'objectif ENREGISTRÉ (l'objectif optimiste se rejoue au client par `withObjective`). */
  report: MonthlyReport;
  /** « Ton année en direct » (#368) — sur le mois en cours seulement. */
  yearToDate: YearToDate | null;
  /** « J'ai résisté » du mois (#384). */
  resistedCount: number;
  /** Le mois de la première envie qui compte : la section n'existe pas avant. */
  resistSince: Month | null;
  /** Les candidates aux distinctions : les terminées du mois, par titre. */
  finishedReadings: { readingId: string; title: string }[];
  /** Les distinctions posées sur le mois. */
  picks: MonthlyPickRecord[];
  /** Les distinctions du texte copiable, dans l'ordre éditorial. */
  pickLines: PickLine[];
  /** L'annonce de la rétrospective (#370) au jour de la vue. */
  announcement: YearReviewAnnouncement;
};

export function deriveBilanMonthView(
  facts: BilanMonthFacts,
  { today, requestedMonth }: { today: IsoDate; requestedMonth: Month | null },
): BilanMonthView {
  const currentMonth = today.slice(0, 7);
  const month = openingBilanMonth(requestedMonth, currentMonth);
  const readings = [...facts.readings];
  const purchases = [...facts.purchases];

  const report = computeMonthlyReport(month, { readings, purchases, objective: facts.objectivesByMonth[month] ?? null });
  const yearToDate =
    month === currentMonth ? computeYearToDate(currentMonth, { readings, purchases }, { ...facts.objectivesByMonth }) : null;

  const finishedReadings = readings
    .filter((reading) => reading.finishedAt !== null && reading.finishedAt.slice(0, 7) === month)
    .map((reading) => ({ readingId: reading.readingId, title: reading.title }))
    .sort((left, right) => compareText(left.title, right.title));

  const picks = facts.picks.filter((pick) => pick.month === month);
  // Une lecture devenue introuvable (supprimée depuis) est passée sous silence
  // dans le texte — pas de « (lecture introuvable) » à l'antenne.
  const titleByReadingId = new Map(readings.map((reading) => [reading.readingId, reading.title]));
  const pickLines: PickLine[] = ALL_PICK_KINDS.flatMap((kind) => {
    const pick = picks.find((candidate) => candidate.kind === kind);
    const title = pick === undefined ? undefined : titleByReadingId.get(pick.readingId);
    return pick === undefined || title === undefined ? [] : [{ kind, title, comment: pick.comment }];
  });

  return {
    month,
    today,
    currentMonth,
    report,
    yearToDate,
    // Hors barème (#384) : à côté du bilan, jamais dedans — le moteur ne voit pas les envies.
    resistedCount: countResisted(facts.wishes, purchases, month),
    resistSince: firstResistMonth(facts.wishes),
    finishedReadings,
    picks,
    pickLines,
    // Seulement s'il y a des lectures datées à raconter (`readings` = les terminées, tous mois).
    announcement: yearReviewAnnouncement(
      today,
      readings.map((reading) => reading.finishedAt),
    ),
  };
}
