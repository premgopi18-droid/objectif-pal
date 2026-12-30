import { describe, expect, it } from "vitest";
import { computeMonthlyReport } from "./monthly-report";
import { SCORING_SCALE } from "./scale";
import type { BookCategory, PurchaseFact, ReadingFact } from "./types";
import { computeYearToDate, withCurrentMonthTotal } from "./year-to-date";

let bookCounter = 0;
const nextBookId = () => `book-${++bookCounter}`;

const finished = (category: BookCategory, finishedAt: string, bookId = nextBookId()): ReadingFact => ({
  bookId,
  category,
  status: "finished",
  startedAt: finishedAt,
  finishedAt,
});
const purchase = (bookId: string, purchasedAt: string): PurchaseFact => ({ bookId, purchasedAt });

describe("computeYearToDate (#368) — ton année en direct", () => {
  it("année vide : tout à zéro", () => {
    expect(computeYearToDate("2027-05", { readings: [], purchases: [] }, {})).toEqual({
      year: "2027",
      closedTotal: 0,
      currentMonthTotal: 0,
      total: 0,
      closedMonthCount: 4,
    });
  });

  it("janvier : le seul mois en cours, aucun mois clos", () => {
    const result = computeYearToDate("2027-01", { readings: [finished("bd", "2027-01-05")], purchases: [] }, {});
    expect(result).toMatchObject({ closedTotal: 0, closedMonthCount: 0, currentMonthTotal: SCORING_SCALE.pointsByCategory.bd });
    expect(result.total).toBe(result.currentMonthTotal);
  });

  it("mois clos + mois en cours = la somme exacte des bilans du moteur", () => {
    const boughtUnread = nextBookId();
    const facts = {
      readings: [finished("roman", "2027-01-12"), finished("manga", "2027-02-03"), finished("bd", "2027-03-20")],
      purchases: [purchase(boughtUnread, "2027-02-10")],
    };
    const objectives = { "2027-02": { manga: 1 } };
    const result = computeYearToDate("2027-03", facts, objectives);
    const engine = (month: string) => computeMonthlyReport(month, { ...facts, objective: objectives[month as "2027-02"] ?? null }).total;

    expect(result.closedTotal).toBe(engine("2027-01") + engine("2027-02"));
    expect(result.currentMonthTotal).toBe(engine("2027-03"));
    expect(result.total).toBe(engine("2027-01") + engine("2027-02") + engine("2027-03"));
    expect(result.closedMonthCount).toBe(2);
  });

  it("le barème entre deux mois, en valeurs absolues (review #407)", () => {
    // Acheté en février, lu en mars : février garde son −1 (mois clos), mars gagne la BD.
    const februaryBook = nextBookId();
    const boughtThenRead = computeYearToDate(
      "2027-03",
      { readings: [finished("bd", "2027-03-15", februaryBook)], purchases: [purchase(februaryBook, "2027-02-10")] },
      {},
    );
    expect(boughtThenRead).toMatchObject({ closedTotal: -1, currentMonthTotal: 2, total: 1 });

    // Lu en janvier, racheté en mars : racheter un livre déjà lu ne coûte rien.
    const januaryBook = nextBookId();
    const readThenBought = computeYearToDate(
      "2027-03",
      { readings: [finished("bd", "2027-01-05", januaryBook)], purchases: [purchase(januaryBook, "2027-03-02")] },
      {},
    );
    expect(readThenBought).toMatchObject({ closedTotal: 2, currentMonthTotal: 0, total: 2 });
  });

  it("un achat du mois en cours fait baisser le provisoire, sa lecture le fait remonter", () => {
    const bookId = nextBookId();
    const bought = computeYearToDate("2027-04", { readings: [], purchases: [purchase(bookId, "2027-04-02")] }, {});
    expect(bought.currentMonthTotal).toBe(SCORING_SCALE.unreadPurchasePenalty); // −1

    const read = computeYearToDate(
      "2027-04",
      { readings: [finished("bd", "2027-04-20", bookId)], purchases: [purchase(bookId, "2027-04-02")] },
      {},
    );
    expect(read.currentMonthTotal).toBe(SCORING_SCALE.pointsByCategory.bd);
  });

  it("un objectif atteint du mois en cours compte son bonus", () => {
    const result = computeYearToDate("2027-06", { readings: [finished("manga", "2027-06-01")], purchases: [] }, { "2027-06": { manga: 1 } });
    expect(result.currentMonthTotal).toBe(SCORING_SCALE.pointsByCategory.manga + SCORING_SCALE.objectiveBonus);
  });

  it("un mois de l'année précédente n'est jamais compté", () => {
    const result = computeYearToDate(
      "2027-02",
      { readings: [finished("roman", "2026-12-31"), finished("bd", "2027-01-01")], purchases: [] },
      { "2026-12": { roman: 1 } },
    );
    expect(result.total).toBe(SCORING_SCALE.pointsByCategory.bd);
  });
});

describe("withCurrentMonthTotal (#333, item 11) — le cumul sous un autre score du mois", () => {
  it("les mois clos ne bougent pas, le total suit le mois en cours", () => {
    const facts = { readings: [{ bookId: "b", category: "bd" as const, status: "finished" as const, startedAt: "2027-01-10", finishedAt: "2027-01-10" }], purchases: [] };
    const computed = computeYearToDate("2027-03", facts, {});
    expect(withCurrentMonthTotal(computed, 5)).toEqual({ ...computed, currentMonthTotal: 5, total: computed.closedTotal + 5 });
    expect(withCurrentMonthTotal(computed, computed.currentMonthTotal)).toEqual(computed);
  });
});
