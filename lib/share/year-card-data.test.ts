import { describe, expect, it } from "vitest";
import { formatPoints } from "@/lib/scoring/report-text";
import type { BookCategory } from "@/lib/scoring/types";
import type { YearReviewData, YearReviewMonth } from "@/lib/year-review/derive-year-review";
import { YEAR_SHARE_LAYOUT, YEAR_TABLE_ROW_COUNT } from "./year-themes";
import { deriveYearShareCardData } from "./year-card-data";

const byCategory = (values: Partial<Record<BookCategory, number>>): Record<BookCategory, number> => ({
  issue: 0,
  manga: 0,
  bd: 0,
  comics: 0,
  omnibus: 0,
  roman: 0,
  ...values,
});

const months = (finished: number[], arrivalIndex = 0): YearReviewMonth[] =>
  finished.map((count, index) => ({
    month: `2026-${String(index + 1).padStart(2, "0")}`,
    finished: count,
    score: count,
    beforeArrival: index < arrivalIndex,
  }));

function review(overrides: Partial<YearReviewData> = {}): YearReviewData {
  return {
    year: "2026",
    format: "full",
    arrivalMonth: null,
    arrivedAfterYear: false,
    activeMonthCount: 6,
    volume: { finished: 42, pages: 6120, withoutPageCount: 0, undatedFinished: 0 },
    categories: {
      counts: byCategory({ bd: 10, manga: 30, roman: 2 }),
      points: byCategory({ bd: 30, manga: 30, roman: 10 }),
      top: { category: "manga", count: 30, points: 30 },
    },
    months: months([2, 4, 9, 3, 0, 1, 5, 6, 2, 4, 3, 3]),
    bestMonthByFinished: { month: "2026-03", finished: 9 },
    bestMonthByScore: { month: "2026-10", score: 22.5 },
    score: {
      total: 85.5,
      readingPoints: 70,
      purchasePenalty: -3,
      unreadPurchaseCount: 3,
      objectivesSet: 6,
      objectivesAchieved: 4,
      objectiveBonus: 18.5,
    },
    pile: { start: 120, end: 98, entries: 10, exitsRead: 30, disposals: 2, borrowedRead: 4, undatedExits: 0 },
    topRated: { rating: 5, readings: [{ readingId: "r1", title: "Secret noté", coverUrl: null, finishedAt: "2026-05-02" }] },
    picks: [],
    series: null,
    rhythm: { abandons: 0, resumptions: 0 },
    publisher: null,
    ...overrides,
  };
}

describe("deriveYearShareCardData — la carte image de l'année (#371)", () => {
  it("écrit l'en-tête, le score et le trio en capitales, nombres à la française", () => {
    const data = deriveYearShareCardData(review(), "Premou");
    expect(data.brand).toBe("OBJECTIF PAL · RÉTROSPECTIVE");
    expect(data.name).toBe("PREMOU");
    expect(data.dateLabel).toBe("2026");
    expect(data.scoreLabel).toBe("SCORE DE L'ANNÉE");
    expect(data.score).toBe("+85,5");
    expect(data.trio).toEqual([
      { value: "42", label: "LECTURES" },
      { value: "6\u202f120", label: "PAGES" },
      { value: "−22", label: "PAL" },
    ]);
    expect(data.footnote).toBeNull();
  });

  it("autant de lignes que la grille, et la colonne des points SOMME au score", () => {
    const data = deriveYearShareCardData(review(), "Premou");
    expect(data.rows).toHaveLength(YEAR_TABLE_ROW_COUNT);
    expect(YEAR_SHARE_LAYOUT.table.rows).toHaveLength(YEAR_TABLE_ROW_COUNT);
    expect(data.rows.map((row) => row.label)).toEqual([
      "Issue",
      "Manga",
      "BD",
      "Comics",
      "Omnibus",
      "Roman",
      "Achats non lus",
      "Objectifs atteints",
    ]);
    expect(data.rows.at(-2)).toEqual({ label: "Achats non lus", count: "3", points: -3 });
    expect(data.rows.at(-1)).toEqual({ label: "Objectifs atteints", count: "4/6", points: 18.5 });
    expect(formatPoints(data.rows.reduce((sum, row) => sum + row.points, 0))).toBe(data.score);
  });

  it("sans objectif posé dans l'année : un tiret, pas « 0/0 »", () => {
    const data = deriveYearShareCardData(
      review({ score: { ...review().score, objectivesSet: 0, objectivesAchieved: 0, objectiveBonus: 0, total: 67 } }),
      "Premou",
    );
    expect(data.rows.at(-1)).toEqual({ label: "Objectifs atteints", count: "—", points: 0 });
  });

  it("le graphe : 12 barres rapportées au mois record, initiales de janvier à décembre", () => {
    const data = deriveYearShareCardData(review(), "Premou");
    expect(data.graph).toHaveLength(12);
    expect(data.graph.map((bar) => bar.initial).join("")).toBe("JFMAMJJASOND");
    expect(data.graph[2].ratio).toBe(1);
    expect(data.graph[4].ratio).toBe(0);
    expect(data.graph[0].ratio).toBeCloseTo(2 / 9);
  });

  it("des lectures sans pages : l'astérisque et la note disent sur combien c'est connu", () => {
    const data = deriveYearShareCardData(review({ volume: { finished: 42, pages: 6120, withoutPageCount: 4, undatedFinished: 0 } }), "P");
    expect(data.trio[1]).toEqual({ value: "6\u202f120", label: "PAGES*" });
    expect(data.footnote).toBe("* sur 38 lectures où c'est connu");
  });

  it("aucune page connue : un tiret, sans astérisque ni note", () => {
    const data = deriveYearShareCardData(review({ volume: { finished: 3, pages: 0, withoutPageCount: 3, undatedFinished: 0 } }), "P");
    expect(data.trio[1]).toEqual({ value: "—", label: "PAGES" });
    expect(data.footnote).toBeNull();
  });

  it("arrivée en juillet : la date le dit, et les barres d'avant sont pâles et expliquées", () => {
    const data = deriveYearShareCardData(
      review({ arrivalMonth: "2026-07", months: months([2, 4, 9, 3, 0, 1, 5, 6, 2, 4, 3, 3], 6) }),
      "Premou",
    );
    expect(data.dateLabel).toBe("2026 · ARRIVÉE EN JUILLET");
    expect(data.graph.filter((bar) => bar.beforeArrival)).toHaveLength(6);
    expect(data.footnote).toBe("Barres pâles : lectures datées avant mon arrivée");
  });

  it("arrivée en janvier : rien à nuancer", () => {
    const data = deriveYearShareCardData(review({ arrivalMonth: "2026-01" }), "Premou");
    expect(data.dateLabel).toBe("2026");
  });

  it("arrivée après l'année, débuts : la date nuance, sans note de barres (tout est d'avant)", () => {
    const data = deriveYearShareCardData(
      review({ format: "debut", arrivedAfterYear: true, months: months([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2], 12) }),
      "Premou",
    );
    expect(data.dateLabel).toBe("MES DÉBUTS 2026 · AVANT MON ARRIVÉE");
    expect(data.footnote).toBeNull();
  });

  it("la pile qui monte se signe, celle qui ne bouge pas vaut 0", () => {
    expect(deriveYearShareCardData(review({ pile: { ...review().pile, start: 10, end: 14 } }), "P").trio[2].value).toBe("+4");
    expect(deriveYearShareCardData(review({ pile: { ...review().pile, start: 10, end: 10 } }), "P").trio[2].value).toBe("0");
  });

  it("jamais les notes ni les titres : la carte ne parle que de comptes", () => {
    expect(JSON.stringify(deriveYearShareCardData(review(), "Premou"))).not.toContain("Secret noté");
  });
});
