import { rankParticipants, yearTotal } from "@/lib/circle/ranking";
import type { CircleParticipant } from "@/lib/circle/report-queries";
import { isRevealedToCircle, isYearFullyRevealed } from "@/lib/circle/reveal";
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
 *  - « unavailable » : une ligne de l'année n'a pas pu être lue → hors
 *    classement aussi (« jamais un chiffre inventé ») ;
 *  - « none » : aucune ligne dans l'année (« — »).
 * Ordre d'affichage : classés, puis 🔒, puis le reste — l'ordre d'entrée (par
 * pseudo) départage, déterministe.
 *
 * Rien que des agrégats déjà servis (aucune RPC nouvelle) : jamais une note ni
 * la pile d'un ami — elles n'y sont pas, par construction (§4.14).
 */

export type PalmaresParticipant = Pick<
  CircleParticipant,
  "id" | "displayName" | "avatarUrl" | "isMe" | "reportsByMonth" | "unreadableMonths" | "lockedMonths"
>;

export type PalmaresState = "ranked" | "locked" | "unavailable" | "none";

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
  /** Le mois 🔒 d'un ami (le plus récent) — « décembre à révéler ». */
  lockedMonth: Month | null;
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
};

// `YYYY-MM` : l'ordre lexicographique est l'ordre chronologique.
const earliest = (months: readonly Month[]): Month | null => [...months].sort()[0] ?? null;
const latest = (months: readonly Month[]): Month | null => [...months].sort().at(-1) ?? null;

export function deriveYearPalmares(
  participants: readonly PalmaresParticipant[],
  year: string,
  currentMonth: Month,
  myManualReveals: readonly Month[],
): YearPalmares {
  const inYear = (month: Month) => month.slice(0, 4) === year;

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
            (month) => !isRevealedToCircle(month, myManualReveals, currentMonth),
          ),
        )
      : null;

    const state: PalmaresState =
      lockedMonth !== null ? "locked" : hasUnreadable ? "unavailable" : reports.length === 0 ? "none" : "ranked";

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
      lockedMonth,
      pendingRevealMonth,
    };
  });

  // Le classement : les 🔒 n'y entrent pas ; « — » et illisibles y entrent
  // sans score (hors rang, après les classés) — la règle de `rankParticipants`.
  const rowById = new Map(baseRows.map((row) => [row.participantId, row]));
  const ranked = rankParticipants(
    baseRows.filter((row) => row.state !== "locked").map((row) => ({ participantId: row.participantId, score: row.score })),
  );
  const withRank = (participantId: string, rank: number | null) => ({ ...rowById.get(participantId)!, rank });

  return {
    year,
    rows: [
      ...ranked.filter((entry) => entry.rank !== null).map((entry) => withRank(entry.participantId, entry.rank)),
      ...baseRows.filter((row) => row.state === "locked"),
      ...ranked.filter((entry) => entry.rank === null).map((entry) => withRank(entry.participantId, null)),
    ],
    isComplete: isYearFullyRevealed(year, currentMonth),
  };
}

/** Un palmarès a-t-il quelque chose à montrer au-delà de moi — un ami classé ou 🔒 ? */
export function hasCircleContent(palmares: YearPalmares): boolean {
  return palmares.rows.some((row) => !row.isMe && (row.state === "ranked" || row.state === "locked"));
}
