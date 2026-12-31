import { describe, expect, it } from "vitest";
import type { BookCategory } from "@/lib/scoring/types";
import { deriveYearReview, type YearReviewBookRecord, type YearReviewData } from "./derive-year-review";
import { yearReviewToText } from "./share-text";

const byCategory = (values: Partial<Record<BookCategory, number>>): Record<BookCategory, number> => ({
  issue: 0,
  manga: 0,
  bd: 0,
  comics: 0,
  omnibus: 0,
  roman: 0,
  ...values,
});

/** Une rétrospective complète, construite à la main : le texte ne dérive rien. */
function review(overrides: Partial<YearReviewData> = {}): YearReviewData {
  return {
    year: "2026",
    format: "full",
    arrivalMonth: null,
    arrivedAfterYear: false,
    activeMonthCount: 6,
    volume: { finished: 42, pages: 6120, withoutPageCount: 4, undatedFinished: 85 },
    categories: {
      counts: byCategory({ bd: 10, manga: 30, roman: 2 }),
      points: byCategory({ bd: 30, manga: 30, roman: 10 }),
      top: { category: "manga", count: 30, points: 30 },
    },
    months: [],
    bestMonthByFinished: { month: "2026-03", finished: 9 },
    bestMonthByScore: { month: "2026-10", score: 22.5 },
    score: {
      total: 85.5,
      readingPoints: 70,
      purchasePenalty: -3,
      unreadPurchaseCount: 3,
      objectivesSet: 6,
      objectivesAchieved: 4,
      objectiveBonus: 12,
    },
    pile: { start: 120, end: 98, entries: 10, exitsRead: 30, disposals: 2, borrowedRead: 4, borrowedFromLibrary: 0, topLender: null, undatedExits: 0 },
    topRated: { rating: 5, readings: [{ readingId: "r1", title: "Secret noté", coverUrl: null, finishedAt: "2026-05-02" }] },
    picks: [
      { month: "2026-01", kind: "favorite", readingId: "r-blacksad", title: "Blacksad", coverUrl: null },
      { month: "2026-01", kind: "bad_surprise", readingId: "r-rate", title: "Raté", coverUrl: null },
      { month: "2026-03", kind: "favorite", readingId: "r-monster", title: "Monster", coverUrl: null },
      { month: "2026-03", kind: "good_surprise", readingId: "r-pepite", title: "Pépite", coverUrl: null },
    ],
    yearWork: null,
    series: null,
    rhythm: { abandons: 0, resumptions: 0 },
    publisher: null,
    ...overrides,
  };
}

describe("yearReviewToText — les emprunts de l'année (#439)", () => {
  it("dit le décompte médiathèque, jamais le prêteur de l'année", () => {
    const base = review().pile;
    const lines = yearReviewToText(review({ pile: { ...base, borrowedFromLibrary: 2, topLender: { name: "Léna", bookCount: 3 } } })).split("\n");
    expect(lines).toContain("Lectures d'emprunt : 4, dont 2 à la médiathèque");
    expect(lines.join("\n")).not.toContain("Léna");
    expect(lines.indexOf("Lectures d'emprunt : 4, dont 2 à la médiathèque")).toBe(lines.indexOf("PAL : 120 au départ → 98 fin décembre (−22)") + 1);
  });

  it("sans médiathèque, aucune ligne : le texte d'avant ne bouge pas", () => {
    const base = review().pile;
    expect(yearReviewToText(review({ pile: { ...base, topLender: { name: "Léna", bookCount: 3 } } }))).toBe(yearReviewToText(review()));
  });
});

describe("yearReviewToText — l'œuvre de l'année (#373)", () => {
  it("n'entre jamais dans le texte d'antenne : élue ou non, le texte est le même", () => {
    const elected = review({ yearWork: { readingId: "r-monster", month: "2026-03", title: "Monster", coverUrl: null, comment: "Un mot privé" } });
    expect(yearReviewToText(elected)).toBe(yearReviewToText(review()));
    expect(yearReviewToText(elected)).not.toContain("Un mot privé");
  });
});

describe("yearReviewToText — le texte d'antenne de l'année (#371)", () => {
  it("suit le format du bilan du mois, puis le record, la pile, les distinctions et le hors-année", () => {
    expect(yearReviewToText(review()).split("\n")).toEqual([
      "Objectif PAL — rétrospective 2026",
      "Lectures terminées : 42 — 6\u202f120 pages (sur 38 lectures où c'est connu)",
      "Manga : 30 (+30)",
      "BD : 10 (+30)",
      "Roman : 2 (+10)",
      "Achats non lus : 3 (−3)",
      "Objectifs atteints : 4 sur 6 (+12)",
      "Score de l'année : +85,5",
      "Meilleur mois : octobre (+22,5) · record de lectures : mars (9)",
      "PAL : 120 au départ → 98 fin décembre (−22)",
      "Œuvres préférées — janvier : Blacksad ; mars : Monster",
      "Bonnes surprises — mars : Pépite",
      "Mauvaises surprises — janvier : Raté",
      "Hors de l'année : 85 « déjà lu » sans date",
    ]);
  });

  it("jamais les notes : la mieux notée reste à son auteur", () => {
    expect(yearReviewToText(review())).not.toContain("Secret noté");
  });

  it("« Tes débuts » : son titre, sans meilleur mois ni record", () => {
    const text = yearReviewToText(review({ format: "debut" }));
    expect(text.split("\n")[0]).toBe("Objectif PAL — mes débuts 2026");
    expect(text).not.toContain("Meilleur mois");
    expect(text).not.toContain("record de lectures");
  });

  it("l'arrivée dans l'année : « dont N depuis mon arrivée » quand le total compte des rétrodatées, comme la story (review #401)", () => {
    const months = [
      { month: "2026-03", finished: 12, score: 0, beforeArrival: true },
      { month: "2026-09", finished: 30, score: 0, beforeArrival: false },
    ];
    const lines = yearReviewToText(review({ arrivalMonth: "2026-07", months })).split("\n");
    expect(lines[0]).toBe("Objectif PAL — rétrospective 2026");
    expect(lines[1]).toBe("Lectures terminées : 42 (dont 30 depuis mon arrivée en juillet) — 6\u202f120 pages (sur 38 lectures où c'est connu)");
    // Tout est d'après l'arrivée : rien à préciser.
    const allAfter = [{ month: "2026-09", finished: 42, score: 0, beforeArrival: false }];
    expect(yearReviewToText(review({ arrivalMonth: "2026-07", months: allAfter })).split("\n")[1]).not.toContain("dont");
  });

  it("l'arrivée APRÈS l'année se dit au titre : tout y est daté après coup", () => {
    expect(yearReviewToText(review({ arrivedAfterYear: true })).split("\n")[0]).toBe(
      "Objectif PAL — rétrospective 2026 (avant mon arrivée dans l'app)",
    );
  });

  it("les lignes facultatives disparaissent : pages inconnues, pas d'objectif, pas de distinction, pas de non-daté", () => {
    const lines = yearReviewToText(
      review({
        volume: { finished: 3, pages: 0, withoutPageCount: 3, undatedFinished: 0 },
        score: { total: 6, readingPoints: 6, purchasePenalty: 0, unreadPurchaseCount: 0, objectivesSet: 0, objectivesAchieved: 0, objectiveBonus: 0 },
        picks: [],
      }),
    ).split("\n");
    expect(lines).toContain("Lectures terminées : 3");
    expect(lines).toContain("Achats non lus : 0 (0)");
    expect(lines.some((line) => line.startsWith("Objectifs"))).toBe(false);
    expect(lines.some((line) => line.startsWith("Hors de l'année"))).toBe(false);
    expect(lines.some((line) => line.includes(" — janvier"))).toBe(false);
  });

  it("de bout en bout sur une vraie dérivation : « Tes débuts », distinction rattachée à sa lecture, non-daté nommé", () => {
    const finishedBook = (id: string, title: string, finishedAt: string | null): YearReviewBookRecord => ({
      id,
      title,
      category: "manga",
      publisher: null,
      seriesName: null,
      pageCount: 200,
      coverUrl: null,
      deletedAt: null,
      purchases: [],
      readings: [{ id: `${id}-r`, status: "finished", startedAt: null, finishedAt, rating: 5, deletedAt: null }],
      ownerships: [],
    });
    const derived = deriveYearReview("2026", "2027-01", {
      books: [finishedBook("a", "Frieren 1", "2026-11-03"), finishedBook("b", "Frieren 2", "2026-12-20"), finishedBook("c", "Ancien", null)],
      objectivesByMonth: {},
      picks: [{ month: "2026-12", kind: "favorite", readingId: "b-r" }],
      readingEvents: [],
      yearWork: null,
      arrivalMonth: "2026-11",
    });
    if (derived.kind !== "ready") throw new Error(`attendu « ready », reçu « ${derived.kind} »`);
    expect(yearReviewToText(derived).split("\n")).toEqual([
      "Objectif PAL — mes débuts 2026",
      "Lectures terminées : 2 — 400 pages",
      "Manga : 2 (+2)",
      "Achats non lus : 0 (0)",
      "Score de l'année : +2",
      "PAL : 0 au départ → 0 fin décembre (0)",
      "Œuvres préférées — décembre : Frieren 2",
      "Hors de l'année : 1 « déjà lu » sans date",
    ]);
  });

  it("toutes les pages connues : pas de « sur N » ; une seule lecture, un seul « déjà lu », au singulier", () => {
    const text = yearReviewToText(review({ volume: { finished: 1, pages: 1, withoutPageCount: 0, undatedFinished: 1 } }));
    expect(text).toContain("Lectures terminées : 1 — 1 page\n");
    expect(text).toContain("Hors de l'année : 1 « déjà lu » sans date");
  });
});
