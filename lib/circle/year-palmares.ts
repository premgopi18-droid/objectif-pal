import { rankParticipants, yearTotal } from "@/lib/circle/ranking";
import type { CircleParticipant } from "@/lib/circle/report-queries";
import { autoRevealMonth, isRevealedToCircle, isYearFullyRevealed } from "@/lib/circle/reveal";
import { addMonths, appToday } from "@/lib/dates";
import { isInMonthClosingWindow } from "@/lib/scoring/closed-months";
import { topCategoryOf } from "@/lib/scoring/top-category";
import { ALL_CATEGORIES, type BookCategory, type Month } from "@/lib/scoring/types";

/**
 * Le palmarès de l'année du cercle (#372, specs §4.14 et §4.19) — logique
 * PURE, testée. Il remplace le « Cumul {année écoulée} » de la page du cercle
 * en janvier et février, et nourrit l'écran « cercle » de la story.
 *
 * Le cumul classait un ami dont décembre est encore 🔒 sur ONZE mois (le mois
 * verrouillé n'est pas servi). Le palmarès reprend les trois états du
 * classement mensuel, plus l'illisible :
 *  - « ranked » : classé sur son année (ex-aequo = même rang) ;
 *  - « locked » : un mois de l'année n'est pas encore révélé → hors classement,
 *    jamais un total partiel affiché comme un total ;
 *  - « pending » : la nuit du 1ᵉʳ, le dernier mois clos n'a pas encore de
 *    ligne (elle s'écrit à la visite du Bilan ou au job du 1ᵉʳ à 04:00 UTC) —
 *    « pas de ligne » ne veut pas encore dire « pas de bilan » : hors
 *    classement, jamais classé sur onze mois (review #405) ;
 *  - « unavailable » : une ligne de l'année n'a pas pu être lue → hors
 *    classement aussi (« jamais un chiffre inventé ») ;
 *  - « none » : aucune ligne dans l'année (« — »).
 * Ordre d'affichage : classés, puis 🔒 et « en cours de clôture », puis le
 * reste — l'ordre d'entrée (par pseudo) départage, déterministe.
 *
 * Rien que des agrégats déjà servis (aucune RPC nouvelle) : jamais une note ni
 * la pile d'un ami — elles n'y sont pas, par construction (§4.14).
 */

export type PalmaresParticipant = Pick<
  CircleParticipant,
  "id" | "displayName" | "avatarUrl" | "isMe" | "reportsByMonth" | "unreadableMonths" | "lockedMonths"
>;

export type PalmaresState = "ranked" | "locked" | "pending" | "unavailable" | "none";

export type YearPalmaresRow = {
  participantId: string;
  displayName: string;
  avatarUrl: string | null;
  isMe: boolean;
  state: PalmaresState;
  /** 1-indexé pour les classés, `null` sinon. */
  rank: number | null;
  /** Les chiffres de l'année — renseignés pour les seuls classés. */
  score: number | null;
  readingCount: number | null;
  topCategory: BookCategory | null;
  /**
   * Le premier bilan, quand il tombe dans l'année APRÈS janvier : « depuis
   * oct. ». On ne voit d'un ami que ses agrégats, pas sa date d'inscription :
   * c'est la même règle pour tout le monde, moi compris.
   */
  sinceMonth: Month | null;
  /** Le mois attendu : 🔒 pas encore révélé (le plus récent, « décembre à révéler »), ou en cours de clôture. */
  waitingMonth: Month | null;
  /**
   * MA ligne seulement : le mois de l'année que le cercle ne voit pas encore
   * de moi (le plus récent) — le raccourci « Révéler mon décembre ».
   */
  pendingRevealMonth: Month | null;
};

export type YearPalmares = {
  year: string;
  rows: YearPalmaresRow[];
  /** Tous les mois de l'année sont révélés au cercle (décembre auto-révélé) — « {année} est complète ». */
  isComplete: boolean;
  /** Le palmarès attend encore quelqu'un (🔒, en cours de clôture, ou mon reveal) — « se remplit ». */
  isFilling: boolean;
  /** Le mois de la bascule automatique de décembre — « bascule automatique au 1ᵉʳ février ». */
  autoRevealMonth: Month;
};

// `YYYY-MM` : l'ordre lexicographique est l'ordre chronologique.
const earliest = (months: readonly Month[]): Month | null => [...months].sort()[0] ?? null;
const latest = (months: readonly Month[]): Month | null => [...months].sort().at(-1) ?? null;

export type PalmaresOptions = {
  /** Sommes-nous dans la fenêtre de clôture (`isInMonthClosingWindow`) ? Calculé par l'appelant, à l'heure du serveur. */
  closingWindow?: boolean;
  /**
   * Le mois courant du REVEAL — celui du prédicat SQL `is_month_revealed`
   * (UTC, #214), seul juge de ce que le cercle voit. `currentMonth` par défaut ;
   * il en diffère la nuit du 1ᵉʳ, quand Paris a déjà changé de mois (#410).
   */
  revealMonth?: Month;
};

export function deriveYearPalmares(
  participants: readonly PalmaresParticipant[],
  year: string,
  currentMonth: Month,
  myManualReveals: readonly Month[],
  { closingWindow = false, revealMonth = currentMonth }: PalmaresOptions = {},
): YearPalmares {
  const inYear = (month: Month) => month.slice(0, 4) === year;
  // Le dernier mois clos, s'il est de l'année : celui dont la ligne peut manquer la nuit du 1ᵉʳ.
  const lastClosedMonth = addMonths(currentMonth, -1);
  const unsettledMonth = closingWindow && inYear(lastClosedMonth) ? lastClosedMonth : null;

  const baseRows = participants.map((participant): YearPalmaresRow => {
    const reports = Object.entries(participant.reportsByMonth).filter(([month]) => inYear(month));
    const lockedMonth = latest(participant.lockedMonths.filter(inYear));
    const hasUnreadable = participant.unreadableMonths.some(inYear);

    // L'arrivée vue du cercle : le premier mois connu, tous états confondus.
    const firstMonth = earliest([
      ...Object.keys(participant.reportsByMonth),
      ...participant.lockedMonths,
      ...participant.unreadableMonths,
    ]);
    const sinceMonth = firstMonth !== null && inYear(firstMonth) && firstMonth !== `${year}-01` ? firstMonth : null;

    // Mes mois de l'année pas encore visibles du cercle — jamais ceux d'un ami.
    const pendingRevealMonth = participant.isMe
      ? latest(
          [...reports.map(([month]) => month), ...participant.unreadableMonths.filter(inYear)].filter(
            (month) => !isRevealedToCircle(month, myManualReveals, revealMonth),
          ),
        )
      : null;

    const isUnsettled =
      unsettledMonth !== null &&
      participant.reportsByMonth[unsettledMonth] === undefined &&
      !participant.lockedMonths.includes(unsettledMonth) &&
      !participant.unreadableMonths.includes(unsettledMonth);

    const state: PalmaresState =
      lockedMonth !== null
        ? "locked"
        : isUnsettled
          ? "pending"
          : hasUnreadable
            ? "unavailable"
            : reports.length === 0
              ? "none"
              : "ranked";

    let score: number | null = null;
    let readingCount: number | null = null;
    let topCategory: BookCategory | null = null;
    if (state === "ranked") {
      score = yearTotal(
        reports.map(([month, stored]) => ({ month, total: stored.report.total })),
        year,
      );
      const counts = Object.fromEntries(ALL_CATEGORIES.map((category) => [category, 0])) as Record<BookCategory, number>;
      for (const [, stored] of reports) {
        for (const category of ALL_CATEGORIES) counts[category] += stored.report.finishedByCategory[category];
      }
      readingCount = ALL_CATEGORIES.reduce((sum, category) => sum + counts[category], 0);
      topCategory = topCategoryOf(counts)?.category ?? null;
    }

    return {
      participantId: participant.id,
      displayName: participant.displayName,
      avatarUrl: participant.avatarUrl,
      isMe: participant.isMe,
      state,
      rank: null,
      score,
      readingCount,
      topCategory,
      sinceMonth,
      waitingMonth: state === "pending" ? unsettledMonth : lockedMonth,
      pendingRevealMonth,
    };
  });

  // Le classement : les 🔒 et les « en cours » n'y entrent pas ; « — » et
  // illisibles y entrent sans score (hors rang, après les classés) — la règle
  // de `rankParticipants`.
  const isWaiting = (row: YearPalmaresRow) => row.state === "locked" || row.state === "pending";
  const rowById = new Map(baseRows.map((row) => [row.participantId, row]));
  const ranked = rankParticipants(
    baseRows.filter((row) => !isWaiting(row)).map((row) => ({ participantId: row.participantId, score: row.score })),
  );
  const withRank = (participantId: string, rank: number | null) => ({ ...rowById.get(participantId)!, rank });

  return {
    year,
    rows: [
      ...ranked.filter((entry) => entry.rank !== null).map((entry) => withRank(entry.participantId, entry.rank)),
      ...baseRows.filter(isWaiting),
      ...ranked.filter((entry) => entry.rank === null).map((entry) => withRank(entry.participantId, null)),
    ],
    isComplete: isYearFullyRevealed(year, revealMonth),
    isFilling: baseRows.some((row) => isWaiting(row) || row.pendingRevealMonth !== null),
    autoRevealMonth: autoRevealMonth(`${year}-12`),
  };
}

/**
 * L'horloge du palmarès de la RÉTROSPECTIVE (#410). La story s'ouvre au jour
 * de l'appareil (bannière de janvier, « Mes années », #408) : le 1ᵉʳ janvier à
 * 00 h 30 à Paris, l'année est écoulée, alors que le serveur (UTC) est encore
 * le 31 décembre. Pendant ce trou, le palmarès se dérive au mois de PARIS dans
 * l'état de la fenêtre de clôture — décembre « en cours » pour chacun, jamais
 * un classement sur onze mois ni un écran absent — mais le reveal reste jugé au
 * mois UTC du SQL : on n'affiche révélé aucun mois que le serveur ne sert pas.
 * Hors du trou, les deux mois coïncident et la fenêtre est celle du serveur.
 * La page du cercle, elle, reste toute en UTC (#214).
 */
export function yearPalmaresClock(now: Date): { currentMonth: Month } & Required<PalmaresOptions> {
  const currentMonth = appToday(now).slice(0, 7);
  const revealMonth = now.toISOString().slice(0, 7);
  // Paris n'est jamais en retard sur UTC : un écart, c'est le trou du 1ᵉʳ.
  return { currentMonth, revealMonth, closingWindow: currentMonth !== revealMonth || isInMonthClosingWindow(now) };
}

/** Une ligne qui a quelque chose à montrer : classée, ou attendue (🔒, en cours de clôture). */
export const isShowingRow = (row: YearPalmaresRow): boolean =>
  row.state === "ranked" || row.state === "locked" || row.state === "pending";

/** Un palmarès a-t-il quelque chose à montrer au-delà de moi — un ami classé ou attendu ? */
export function hasCircleContent(palmares: YearPalmares): boolean {
  return palmares.rows.some((row) => !row.isMe && isShowingRow(row));
}
