import type { IsoDate, Month } from "@/lib/scoring/types";

/**
 * Où et quand la rétrospective s'annonce (#370, specs §4.19) — PUR : la date
 * du jour est un argument (le fuseau est celui de l'appareil, côté appelant).
 *
 * - du 15 au 31 décembre : une ligne calme annonce la date d'ouverture ;
 * - tout janvier : une bannière en tête du volet Bilan ;
 * - pour toujours : « Mes années » dans le volet Stats.
 *
 * Rien ne s'annonce pour une année sans aucune lecture datée : il n'y aurait
 * que la carte « rendez-vous » derrière.
 */

/** Le jour de décembre à partir duquel la ligne d'annonce apparaît. */
export const YEAR_REVIEW_TEASER_START_DAY = 15;

export type YearReviewAnnouncement =
  | { kind: "teaser"; year: string }
  | { kind: "banner"; year: string; finished: number }
  | null;

/** Les lectures terminées et datées d'une année — le `null` (sans date) n'a pas d'année. */
const countFinishedIn = (finishedDates: readonly (IsoDate | null)[], year: string): number =>
  finishedDates.reduce((count, date) => (date !== null && date.startsWith(`${year}-`) ? count + 1 : count), 0);

export function yearReviewAnnouncement(today: IsoDate, finishedDates: readonly (IsoDate | null)[]): YearReviewAnnouncement {
  const year = today.slice(0, 4);
  const month = today.slice(5, 7);
  const day = Number(today.slice(8, 10));

  if (month === "01") {
    const previousYear = String(Number(year) - 1);
    const finished = countFinishedIn(finishedDates, previousYear);
    return finished > 0 ? { kind: "banner", year: previousYear, finished } : null;
  }
  if (month === "12" && day >= YEAR_REVIEW_TEASER_START_DAY) {
    return countFinishedIn(finishedDates, year) > 0 ? { kind: "teaser", year } : null;
  }
  return null;
}

export type ReviewYear = { year: string; finished: number };

/**
 * Les années racontables — closes, avec au moins une lecture datée — de la
 * plus récente à la plus ancienne, avec leur nombre de lectures (la puce de
 * « Mes années » : un compte, pas la rétrospective entière recalculée).
 */
export function listReviewYears(finishedDates: readonly (IsoDate | null)[], currentMonth: Month): ReviewYear[] {
  const currentYear = currentMonth.slice(0, 4);
  const counts = new Map<string, number>();
  for (const date of finishedDates) {
    if (date === null) continue;
    const year = date.slice(0, 4);
    if (year < currentYear) counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return [...counts]
    .map(([year, finished]) => ({ year, finished }))
    .sort((left, right) => (left.year < right.year ? 1 : -1));
}
