import { describe, expect, it } from "vitest";
import { formatPoints } from "@/lib/scoring/report-text";
import type { BookCategory, MonthlyObjective } from "@/lib/scoring/types";
import {
  deriveYearReview,
  type YearReviewBookRecord,
  type YearReviewData,
  type YearReviewMonth,
} from "@/lib/year-review/derive-year-review";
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
      points: byCategory({ bd: 20, manga: 30, roman: 10 }),
      top: { category: "manga", count: 30, points: 30 },
    },
    months: months([2, 4, 9, 3, 0, 1, 5, 6, 2, 4, 3, 3]),
    bestMonthByFinished: { month: "2026-03", finished: 9 },
    bestMonthByScore: { month: "2026-10", score: 22.5 },
    score: {
      total: 63,
      readingPoints: 60,
      purchasePenalty: -3,
      unreadPurchaseCount: 3,
      objectivesSet: 6,
      objectivesAchieved: 2,
      objectiveBonus: 6,
    },
    pile: { start: 120, end: 98, entries: 10, exitsRead: 30, disposals: 2, borrowedRead: 4, borrowedFromLibrary: 0, topLender: null, undatedExits: 0 },
    topRated: { rating: 5, readings: [{ readingId: "r1", title: "Secret noté", coverUrl: null, finishedAt: "2026-05-02" }] },
    picks: [],
    yearWork: null,
    series: null,
    rhythm: { abandons: 0, resumptions: 0 },
    publisher: null,
    ...overrides,
  };
}

describe("deriveYearShareCardData — la carte image de l'année (#371)", () => {
  it("ne porte jamais le prêteur de l'année (#439) : la carte est la même avec ou sans lui", () => {
    const lent = review({ pile: { ...review().pile, borrowedFromLibrary: 2, topLender: { name: "Léna", bookCount: 3 } } });
    expect(deriveYearShareCardData(lent, "Premou")).toEqual(deriveYearShareCardData(review(), "Premou"));
  });

  it("écrit l'en-tête, le score et le trio en capitales, nombres à la française", () => {
    const data = deriveYearShareCardData(review(), "Premou");
    expect(data.brand).toBe("OBJECTIF PAL · RÉTROSPECTIVE");
    expect(data.name).toBe("PREMOU");
    expect(data.dateLabel).toBe("2026");
    expect(data.dateNote).toBeNull();
    expect(data.scoreLabel).toBe("SCORE DE L'ANNÉE");
    expect(data.score).toBe("+63");
    expect(data.trio).toEqual([
      { value: "42", label: "LECTURES" },
      { value: "6\u202f120", label: "PAGES" },
      { value: "−22", label: "PAL 120 → 98" },
    ]);
    expect(data.trio).toHaveLength(YEAR_SHARE_LAYOUT.trio.columns.length);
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
    expect(data.rows.at(-1)).toEqual({ label: "Objectifs atteints", count: "2/6", points: 6 });
    expect(formatPoints(data.rows.reduce((sum, row) => sum + row.points, 0))).toBe(data.score);
  });

  it("sans objectif posé dans l'année : un tiret, pas « 0/0 »", () => {
    const data = deriveYearShareCardData(
      review({ score: { ...review().score, objectivesSet: 0, objectivesAchieved: 0, objectiveBonus: 0, total: 57 } }),
      "Premou",
    );
    expect(data.rows.at(-1)).toEqual({ label: "Objectifs atteints", count: "—", points: 0 });
  });

  it("le graphe : 12 barres rapportées au mois record, initiales de janvier à décembre", () => {
    const data = deriveYearShareCardData(review(), "Premou");
    expect(data.graph).toHaveLength(12);
    expect(data.graph).toHaveLength(YEAR_SHARE_LAYOUT.graph.centers.length);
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
    expect(data.dateLabel).toBe("2026");
    expect(data.dateNote).toBe("ARRIVÉE EN JUILLET");
    expect(data.graph.filter((bar) => bar.beforeArrival)).toHaveLength(6);
    expect(data.footnote).toBe("Barres pâles : lectures datées avant mon arrivée");
  });

  it("arrivée en janvier : rien à nuancer", () => {
    const data = deriveYearShareCardData(review({ arrivalMonth: "2026-01" }), "Premou");
    expect(data.dateLabel).toBe("2026");
    expect(data.dateNote).toBeNull();
    expect(data.footnote).toBeNull();
  });

  it("débuts ET arrivée en cours d'année : l'année et sa nuance sur deux lignes", () => {
    const data = deriveYearShareCardData(
      review({ format: "debut", arrivalMonth: "2026-09", months: months([0, 0, 1, 0, 0, 0, 0, 0, 2, 1, 0, 1], 8) }),
      "Premou",
    );
    expect(data.dateLabel).toBe("MES DÉBUTS 2026");
    expect(data.dateNote).toBe("ARRIVÉE EN SEPTEMBRE");
  });

  it("pages partielles ET barres pâles : les deux notes, séparées", () => {
    const data = deriveYearShareCardData(
      review({
        arrivalMonth: "2026-07",
        months: months([2, 4, 9, 3, 0, 1, 5, 6, 2, 4, 3, 3], 6),
        volume: { finished: 42, pages: 6120, withoutPageCount: 4, undatedFinished: 0 },
      }),
      "P",
    );
    expect(data.footnote).toBe("* sur 38 lectures où c'est connu · Barres pâles : lectures datées avant mon arrivée");
  });

  it("arrivée après l'année, débuts : la date nuance, sans note de barres (tout est d'avant)", () => {
    const data = deriveYearShareCardData(
      review({ format: "debut", arrivedAfterYear: true, months: months([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2], 12) }),
      "Premou",
    );
    expect(data.dateLabel).toBe("MES DÉBUTS 2026");
    expect(data.dateNote).toBe("AVANT MON ARRIVÉE");
    expect(data.footnote).toBeNull();
  });

  it("la pile qui monte se signe ; celle qui ne bouge pas vaut 0 et sa légende dit qu'elle n'est pas vide", () => {
    expect(deriveYearShareCardData(review({ pile: { ...review().pile, start: 10, end: 14 } }), "P").trio[2].value).toBe("+4");
    expect(deriveYearShareCardData(review({ pile: { ...review().pile, start: 10, end: 10 } }), "P").trio[2]).toEqual({
      value: "0",
      label: "PAL 10 → 10",
    });
  });

  it("jamais les notes ni les titres : la carte ne parle que de comptes", () => {
    expect(JSON.stringify(deriveYearShareCardData(review(), "Premou"))).not.toContain("Secret noté");
  });

  it("l'œuvre de l'année n'entre pas sur la carte : élue ou pas, la même carte (#373, review #423)", () => {
    const yearWork = { readingId: "r1", comment: "Mot secret", month: "2026-05", title: "Œuvre élue", coverUrl: null };
    const picks = [{ month: "2026-05", kind: "favorite" as const, readingId: "r1", title: "Œuvre élue", coverUrl: null }];
    expect(deriveYearShareCardData(review({ picks, yearWork }), "Premou")).toEqual(deriveYearShareCardData(review({ picks }), "Premou"));
  });
});

/**
 * De bout en bout (review #402) : des FAITS → `deriveYearReview` → la carte.
 * Les points du tableau (catégories) et le score (somme des bilans mensuels)
 * suivent deux chemins de calcul distincts : ce test les tient ensemble sur
 * des demi-points, un achat non lu, un objectif atteint, un « déjà lu » sans
 * date, un livre supprimé et une relecture.
 */
describe("deriveYearShareCardData sur une vraie rétrospective", () => {
  let sequence = 0;
  const book = (
    category: BookCategory,
    finishedAt: (string | null)[],
    options: { purchasedAt?: string[]; deletedAt?: string } = {},
  ): YearReviewBookRecord => {
    sequence += 1;
    return {
      id: `book-${sequence}`,
      title: `Titre ${sequence}`,
      category,
      publisher: null,
      seriesName: null,
      pageCount: 100,
      coverUrl: null,
      deletedAt: options.deletedAt ?? null,
      purchases: (options.purchasedAt ?? []).map((purchasedAt) => ({ purchasedAt, deletedAt: null })),
      readings: finishedAt.map((date, index) => ({
        id: `book-${sequence}-reading-${index}`,
        status: "finished" as const,
        startedAt: null,
        finishedAt: date,
        rating: 5,
        deletedAt: null,
      })),
      ownerships: [],
    };
  };

  it("la colonne des points somme au score, et les catégories aux points de lecture", () => {
    const result = deriveYearReview("2026", "2027-01", {
      books: [
        book("issue", ["2026-02-10"]), // +0,5
        book("manga", ["2026-03-05"]), // +1, et l'objectif de mars (+3)
        book("roman", ["2026-03-20"]), // +5
        book("bd", ["2026-05-02", "2026-11-12"]), // une relecture : +2 +2
        book("bd", [], { purchasedAt: ["2026-04-01"] }), // acheté, pas lu : −1
        book("bd", [null]), // « déjà lu » sans date : hors de l'année
        book("comics", ["2026-06-01"], { deletedAt: "2026-07-01T00:00:00Z" }), // supprimé : rien
      ],
      objectivesByMonth: { "2026-03": { manga: 1 } as MonthlyObjective },
      picks: [],
      readingEvents: [],
      yearWork: null,
      arrivalMonth: null,
    });
    if (result.kind !== "ready") throw new Error(`attendu « ready », reçu « ${result.kind} »`);

    const data = deriveYearShareCardData(result, "Premou");
    const categoryRows = data.rows.slice(0, -2);
    expect(categoryRows.reduce((sum, row) => sum + row.points, 0)).toBe(result.score.readingPoints);
    expect(data.rows.reduce((sum, row) => sum + row.points, 0)).toBe(result.score.total);
    expect(result.score.total).toBe(12.5);
    expect(data.score).toBe("+12,5");
    expect(data.rows.find((row) => row.label === "Comics")?.count).toBe("0");
    expect(data.rows.at(-1)?.count).toBe("1/1");
  });
});
