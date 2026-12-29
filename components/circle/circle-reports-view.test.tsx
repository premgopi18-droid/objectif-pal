import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CircleParticipant } from "@/lib/circle/report-queries";
import type { StoredMonthlyReport } from "@/lib/scoring/closed-months";
import { ALL_CATEGORIES, type BookCategory, type Month } from "@/lib/scoring/types";
import { CircleReportsView } from "./circle-reports-view";

/**
 * La page du cercle en janvier et février (#372, review #405) : le palmarès
 * prend la place du cumul de l'année écoulée — jamais deux classements de la
 * même année à l'écran.
 */
function stored(month: Month, total: number): StoredMonthlyReport {
  return {
    report: {
      month,
      finishedByCategory: Object.fromEntries(ALL_CATEGORIES.map((category) => [category, category === "bd" ? 1 : 0])) as Record<
        BookCategory,
        number
      >,
      readingPoints: total,
      unreadPurchaseCount: 0,
      purchasePenalty: 0,
      objective: null,
      total,
    },
    finishedReadings: [],
  };
}

function participant(id: string, months: Month[], extra: Partial<CircleParticipant> = {}): CircleParticipant {
  return {
    id,
    displayName: id,
    avatarUrl: null,
    isMe: false,
    reportsByMonth: Object.fromEntries(months.map((month) => [month, stored(month, 2)])),
    unreadableMonths: [],
    lockedMonths: [],
    picksByMonth: {},
    ...extra,
  };
}

const YEAR_2026 = Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, "0")}`);

const render = (participants: CircleParticipant[], currentMonth: Month, cumulativeYears: string[]) =>
  renderToStaticMarkup(
    <CircleReportsView
      participants={participants}
      cumulativeYears={cumulativeYears}
      currentMonth={currentMonth}
      myManualReveals={[]}
      closingWindow={false}
    />,
  );

describe("CircleReportsView — le palmarès de l'année écoulée (#372)", () => {
  it("janvier : « Palmarès 2026 » remplace « Cumul 2026 », l'ami 🔒 à part, mon raccourci de reveal", () => {
    const html = render(
      [
        participant("lena", YEAR_2026.slice(0, 11), { lockedMonths: ["2026-12"] }),
        participant("moi", YEAR_2026, { isMe: true }),
      ],
      "2027-01",
      ["2026"],
    );
    expect(html).toContain("Palmarès 2026");
    expect(html).not.toContain("Cumul 2026");
    expect(html).toContain("décembre à révéler");
    expect(html).toContain('href="/bilan?mois=2026-12#reveler"');
    expect(html).toContain("Bascule automatique au 1ᵉʳ février.");
  });

  it("février : le cumul de l'année nouvelle ET le palmarès complet de l'année écoulée, sans bascule annoncée", () => {
    const html = render(
      [participant("lena", [...YEAR_2026, "2027-01"]), participant("moi", [...YEAR_2026, "2027-01"], { isMe: true })],
      "2027-02",
      ["2027", "2026"],
    );
    expect(html).toContain("Cumul 2027");
    expect(html).toContain("Palmarès 2026");
    expect(html).not.toContain("Cumul 2026");
    expect(html).toContain("2026 est complète");
    expect(html).not.toContain("Bascule automatique");
    expect(html).not.toContain("Révéler mon décembre");
  });

  it("de mars à décembre : le cumul simple de l'année en cours, pas de palmarès", () => {
    const html = render([participant("lena", ["2027-01", "2027-02"]), participant("moi", ["2027-02"], { isMe: true })], "2027-03", [
      "2027",
    ]);
    expect(html).toContain("Cumul 2027");
    expect(html).not.toContain("Palmarès");
  });
});
