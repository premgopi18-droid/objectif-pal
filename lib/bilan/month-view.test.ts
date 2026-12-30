import { describe, expect, it } from "vitest";
import type { BilanReadingFact } from "@/lib/scoring/closed-months";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { computeYearToDate } from "@/lib/scoring/year-to-date";
import { deriveBilanMonthView, type BilanMonthFacts } from "./month-view";

/**
 * Le Bilan d'un mois dérivé côté serveur (#333, item 11) : exactement ce que la
 * vue client calculait elle-même avant, mais pour le seul mois affiché — le
 * bilan et le cumul viennent des moteurs, la dérivation ne fait que choisir.
 */
const reading = (readingId: string, title: string, finishedAt: string | null, bookId = `book-${readingId}`): BilanReadingFact => ({
  readingId,
  title,
  bookId,
  category: "bd",
  status: "finished",
  startedAt: finishedAt,
  finishedAt,
  book: { coverUrl: null, seriesName: null, authors: null, publisher: null, pageCount: null, isbn: null },
});

const facts = (overrides: Partial<BilanMonthFacts> = {}): BilanMonthFacts => ({
  readings: [],
  purchases: [],
  wishes: [],
  objectivesByMonth: {},
  picks: [],
  ...overrides,
});

describe("deriveBilanMonthView — le mois affiché", () => {
  it("sans ?mois=, le mois du jour de la vue ; un mois à venir y retombe ; un mois passé est servi", () => {
    expect(deriveBilanMonthView(facts(), { today: "2027-01-01", requestedMonth: null }).month).toBe("2027-01");
    expect(deriveBilanMonthView(facts(), { today: "2027-01-01", requestedMonth: "2027-04" }).month).toBe("2027-01");
    const past = deriveBilanMonthView(facts(), { today: "2027-01-01", requestedMonth: "2026-11" });
    expect(past.month).toBe("2026-11");
    expect(past.currentMonth).toBe("2027-01");
  });
});

describe("deriveBilanMonthView — les moteurs, pour le seul mois affiché", () => {
  const readings = [reading("r1", "Tome 1", "2027-02-10"), reading("r2", "Tome 2", "2027-03-05"), reading("r3", "Tome 3", "2027-03-20")];
  const purchases = [{ bookId: "book-r9", purchasedAt: "2027-03-02" }];
  const objectivesByMonth = { "2027-03": { bd: 2 } };

  it("le bilan est celui du moteur, objectif enregistré compris", () => {
    const view = deriveBilanMonthView(facts({ readings, purchases, objectivesByMonth }), { today: "2027-03-15", requestedMonth: null });
    expect(view.report).toEqual(computeMonthlyReport("2027-03", { readings, purchases, objective: { bd: 2 } }));
  });

  it("le cumul de l'année sur le mois en cours seulement", () => {
    const current = deriveBilanMonthView(facts({ readings, purchases, objectivesByMonth }), { today: "2027-03-15", requestedMonth: null });
    expect(current.yearToDate).toEqual(computeYearToDate("2027-03", { readings, purchases }, objectivesByMonth));
    expect(deriveBilanMonthView(facts({ readings }), { today: "2027-03-15", requestedMonth: "2027-02" }).yearToDate).toBeNull();
  });

  it("les candidates aux distinctions : les terminées du mois, par titre", () => {
    const view = deriveBilanMonthView(
      facts({ readings: [reading("b", "Zorro", "2027-03-01"), reading("a", "Astérix", "2027-03-09"), reading("c", "Blake", "2027-02-01"), reading("d", "Sans date", null)] }),
      { today: "2027-03-15", requestedMonth: null },
    );
    expect(view.finishedReadings).toEqual([
      { readingId: "a", title: "Astérix" },
      { readingId: "b", title: "Zorro" },
    ]);
  });
});

describe("deriveBilanMonthView — les distinctions", () => {
  it("seules celles du mois, et le texte d'antenne tait une lecture introuvable", () => {
    const view = deriveBilanMonthView(
      facts({
        readings: [reading("r1", "Coup de cœur", "2027-03-03")],
        picks: [
          { month: "2027-03", kind: "favorite", readingId: "r1", comment: "Superbe" },
          { month: "2027-03", kind: "bad_surprise", readingId: "supprimée", comment: null },
          { month: "2027-02", kind: "good_surprise", readingId: "r1", comment: null },
        ],
      }),
      { today: "2027-03-15", requestedMonth: null },
    );
    expect(view.picks.map((pick) => pick.kind)).toEqual(["favorite", "bad_surprise"]);
    expect(view.pickLines).toEqual([{ kind: "favorite", title: "Coup de cœur", comment: "Superbe" }]);
  });
});

describe("deriveBilanMonthView — hors barème et annonce", () => {
  it("« J'ai résisté » du mois et le mois de la première envie qui compte", () => {
    const view = deriveBilanMonthView(
      facts({
        wishes: [
          { bookId: "w1", origin: "scan", wishedAt: "2027-01-20", closingPurchasedAt: null },
          { bookId: "w2", origin: "manual", wishedAt: "2027-03-04", closingPurchasedAt: null },
          { bookId: "w3", origin: "import", wishedAt: "2026-06-01", closingPurchasedAt: null },
        ],
      }),
      { today: "2027-03-15", requestedMonth: null },
    );
    expect(view.resistedCount).toBe(1);
    expect(view.resistSince).toBe("2027-01");
  });

  it("l'annonce de la rétrospective suit le jour de la vue : bannière le 1ᵉʳ janvier, rien la veille", () => {
    const readings = [reading("r1", "Lu en 2026", "2026-06-14")];
    expect(deriveBilanMonthView(facts({ readings }), { today: "2027-01-01", requestedMonth: null }).announcement).toEqual({
      kind: "banner",
      year: "2026",
      finished: 1,
    });
    expect(deriveBilanMonthView(facts({ readings }), { today: "2026-12-10", requestedMonth: null }).announcement).toBeNull();
  });
});
