import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addMonths, localCurrentMonth } from "@/lib/dates";
import { reportToText } from "@/lib/scoring/report-text";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { MonthlyReportView, type BilanReading } from "./monthly-report-view";

/**
 * « Ton année en direct » dans le Bilan (#368) : sur le mois en cours
 * seulement, et jamais dans ce qui se partage.
 */
const currentMonth = localCurrentMonth();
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

const readings = [reading(`${currentMonth}-01`, 1)];
const render = (initialMonth: string | null) =>
  renderToStaticMarkup(
    <MonthlyReportView
      readings={readings}
      purchases={[]}
      wishes={[]}
      objectivesByMonth={{}}
      picks={[]}
      revealedMonths={[]}
      inCircle={false}
      cardName={{ confirmed: true, name: "Paliste" }}
      avatarUrl={null}
      initialMonth={initialMonth}
    />,
  );

describe("MonthlyReportView — ton année en direct (#368)", () => {
  it("sous le score du mois en cours", () => {
    expect(render(null)).toContain(`Ton année ${currentMonth.slice(0, 4)} : `);
  });

  it("absente d'un mois passé", () => {
    expect(render(addMonths(currentMonth, -1))).not.toContain("Ton année");
  });

  it("absente du texte copiable", () => {
    const text = reportToText(computeMonthlyReport(currentMonth, { readings, purchases: [] }));
    expect(text).not.toContain("Ton année");
    expect(text).not.toContain("provisoire");
  });
});
