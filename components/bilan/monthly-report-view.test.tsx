import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appToday } from "@/lib/dates";
import type { MonthlyObjective } from "@/lib/scoring/types";
import { MonthlyReportView, type BilanReading } from "./monthly-report-view";

/**
 * « Ton année en direct » dans le Bilan (#368) : la ligne complète, sur le
 * mois en cours seulement. L'horloge est figée (review #407) : en janvier,
 * c'est l'autre phrase. Midi, mi-mois : aucun fuseau ne change le mois.
 * L'étanchéité au partage est structurelle — la feuille de partage ne reçoit
 * que le bilan du mois, jamais `yearToDate`.
 */
const reading = (finishedAt: string, index: number): BilanReading => ({
  bookId: `book-${index}`,
  readingId: `reading-${index}`,
  title: `Titre ${index}`,
  category: "bd",
  status: "finished",
  startedAt: finishedAt,
  finishedAt,
  book: { coverUrl: null, seriesName: null, authors: null, publisher: null, pageCount: null, isbn: null },
});

const render = (readings: BilanReading[], objectivesByMonth: Record<string, MonthlyObjective>, initialMonth: string | null = null) =>
  renderToStaticMarkup(
    <MonthlyReportView
      readings={readings}
      purchases={[]}
      wishes={[]}
      objectivesByMonth={objectivesByMonth}
      picks={[]}
      revealedMonths={[]}
      inCircle={false}
      cardName={{ confirmed: true, name: "Paliste" }}
      avatarUrl={null}
      initialMonth={initialMonth}
      // Ce que la page calcule au rendu (#408) — à l'horloge figée du test.
      renderedToday={appToday()}
    />,
  );

/** Le texte visible, balises retirées — la ligne se lit d'un bloc. */
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

describe("MonthlyReportView — ton année en direct (#368)", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("en mars : le cumul exact sous le score du mois, objectif atteint compris", () => {
    vi.setSystemTime(new Date("2027-03-15T12:00:00"));
    // BD en janvier (+2) ; BD en mars (+2) et objectif « 1 BD » atteint (+3).
    const html = render([reading("2027-01-10", 1), reading("2027-03-05", 2)], { "2027-03": { bd: 1 } });
    expect(textOf(html)).toContain("Ton année 2027 : +7 pts — dont +5 pts ce mois-ci, provisoires");
  });

  it("en janvier : le seul mois en cours, « tout est provisoire »", () => {
    vi.setSystemTime(new Date("2027-01-15T12:00:00"));
    const html = render([reading("2026-12-20", 1), reading("2027-01-05", 2)], {});
    expect(textOf(html)).toContain("Ton année 2027 : +2 pts — tout est provisoire");
  });

  it("la nuit du 1ᵉʳ janvier (00 h 30 à Paris) : le rendu serveur est déjà en 2027, plus en décembre (#408)", () => {
    // 23 h 30 UTC : l'horloge du serveur dit encore décembre 2026.
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    const text = textOf(render([reading("2026-12-20", 1)], {}));
    expect(text).toContain("janvier 2027");
    expect(text).not.toContain("décembre 2026");
    expect(text).toContain("Ton année 2027 : 0 pt — tout est provisoire");
  });

  it("?mois= ouvre toujours le mois demandé (#372)", () => {
    vi.setSystemTime(new Date("2027-01-15T12:00:00"));
    expect(textOf(render([reading("2026-12-20", 1)], {}, "2026-12"))).toContain("décembre 2026");
  });

  it("absente d'un mois passé", () => {
    vi.setSystemTime(new Date("2027-03-15T12:00:00"));
    expect(textOf(render([reading("2027-01-10", 1)], {}, "2027-02"))).not.toContain("Ton année");
  });
});
