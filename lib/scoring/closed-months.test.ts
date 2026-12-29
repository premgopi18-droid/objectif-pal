import { describe, expect, it } from "vitest";
import {
  buildStoredMonthlyReport,
  cumulativeYearOf,
  cumulativeYearsOf,
  isInMonthClosingWindow,
  listClosedActivityMonths,
  type BilanReadingFact,
} from "./closed-months";
import { isYearFullyRevealed } from "@/lib/circle/reveal";
import { addMonths } from "@/lib/dates";
import { computeMonthlyReport } from "./monthly-report";
import type { PurchaseFact } from "./types";

/**
 * La matérialisation des mois clos (epic #182) : quels mois méritent une
 * ligne, et ce qu'elle contient. Le BARÈME n'est pas re-testé ici (il a ses
 * tests) — on vérifie l'emballage : périmètre des mois, égalité avec le
 * moteur, liste des terminées.
 */

let counter = 0;
/** Les métadonnées publiques neutres du livre de test (#236). */
const emptyBook = {
  coverUrl: null,
  seriesName: null,
  authors: null,
  publisher: null,
  pageCount: null,
  isbn: null,
};
const reading = (overrides: Partial<BilanReadingFact> = {}): BilanReadingFact => {
  counter += 1;
  return {
    readingId: `reading-${counter}`,
    title: overrides.title ?? `Livre ${counter}`,
    bookId: `book-${counter}`,
    category: "bd",
    status: "finished",
    startedAt: null,
    finishedAt: "2026-06-10",
    book: emptyBook,
    ...overrides,
  };
};
const purchase = (purchasedAt: string, bookId = `book-achat-${++counter}`): PurchaseFact => ({ bookId, purchasedAt });

describe("listClosedActivityMonths", () => {
  it("un mois compte s'il a une fin de lecture, un achat OU un objectif — trié, sans doublon", () => {
    const months = listClosedActivityMonths(
      {
        readings: [reading({ finishedAt: "2026-06-10" }), reading({ finishedAt: "2026-06-21" })],
        purchases: [purchase("2026-05-03")],
        objectivesByMonth: { "2026-04": { bd: 2 } },
      },
      "2026-08",
    );
    expect(months).toEqual(["2026-04", "2026-05", "2026-06"]);
  });

  it("le mois COURANT et le futur n'ont jamais de ligne — le reveal reste à l'antenne (§4.14)", () => {
    const months = listClosedActivityMonths(
      {
        readings: [reading({ finishedAt: "2026-08-01" }), reading({ finishedAt: "2026-07-30" })],
        purchases: [purchase("2026-09-01")],
        objectivesByMonth: {},
      },
      "2026-08",
    );
    expect(months).toEqual(["2026-07"]);
  });

  it("une lecture sans date de fin, en cours ou abandonnée n'ouvre aucun mois", () => {
    const months = listClosedActivityMonths(
      {
        readings: [
          reading({ finishedAt: null }),
          reading({ status: "reading", finishedAt: null, startedAt: "2026-05-01" }),
          reading({ status: "abandoned", finishedAt: null, startedAt: "2026-05-01" }),
        ],
        purchases: [],
        objectivesByMonth: {},
      },
      "2026-08",
    );
    expect(months).toEqual([]);
  });
});

describe("buildStoredMonthlyReport", () => {
  it("le rapport stocké est EXACTEMENT celui du moteur — même entrée, même sortie", () => {
    const facts = {
      readings: [reading({ finishedAt: "2026-06-10", category: "manga" as const })],
      purchases: [purchase("2026-06-05")],
      objectivesByMonth: { "2026-06": { manga: 1 } },
    };
    const stored = buildStoredMonthlyReport("2026-06", facts);
    expect(stored.report).toEqual(
      computeMonthlyReport("2026-06", {
        readings: facts.readings,
        purchases: facts.purchases,
        objective: facts.objectivesByMonth["2026-06"],
      }),
    );
  });

  it("les terminées du mois : celles du mois SEULEMENT, triées par titre", () => {
    const stored = buildStoredMonthlyReport("2026-06", {
      readings: [
        reading({ finishedAt: "2026-06-20", title: "Zola" }),
        reading({ finishedAt: "2026-06-01", title: "Astérix" }),
        reading({ finishedAt: "2026-07-01", title: "Hors mois" }),
        reading({ finishedAt: null, title: "Sans date" }),
      ],
      purchases: [],
      objectivesByMonth: {},
    });
    expect(stored.finishedReadings.map((entry) => entry.title)).toEqual(["Astérix", "Zola"]);
  });

  it("les terminées embarquent les métadonnées PUBLIQUES du livre (#236) — et la catégorie de la lecture", () => {
    const stored = buildStoredMonthlyReport("2026-06", {
      readings: [
        reading({
          finishedAt: "2026-06-10",
          title: "Feral. tome I",
          category: "comics",
          book: {
            coverUrl: "https://exemple.test/cover.webp",
            seriesName: "Feral",
            authors: "Tony Fleecs",
            publisher: "Panini France",
            pageCount: 128,
            isbn: "9791039127967",
          },
        }),
      ],
      purchases: [],
      objectivesByMonth: {},
    });
    expect(stored.finishedReadings).toEqual([
      {
        readingId: expect.any(String),
        title: "Feral. tome I",
        category: "comics",
        coverUrl: "https://exemple.test/cover.webp",
        seriesName: "Feral",
        authors: "Tony Fleecs",
        publisher: "Panini France",
        pageCount: 128,
        isbn: "9791039127967",
      },
    ]);
  });
});

describe("cumulativeYearOf (#366)", () => {
  it("janvier : le cumul reste sur l'année écoulée — décembre est le dernier mois clos", () => {
    expect(cumulativeYearOf("2027-01")).toBe("2026");
  });

  it("février : janvier est clos, le cumul bascule sur l'année nouvelle", () => {
    expect(cumulativeYearOf("2027-02")).toBe("2027");
  });

  it("le reste de l'année : l'année courante, jusqu'en décembre", () => {
    expect(cumulativeYearOf("2026-07")).toBe("2026");
    expect(cumulativeYearOf("2026-12")).toBe("2026");
  });
});

describe("cumulativeYearsOf (#366) — les cumuls du cercle", () => {
  it("janvier : l'année écoulée seule", () => {
    expect(cumulativeYearsOf("2027-01")).toEqual(["2026"]);
  });

  it("février : l'année nouvelle dès son premier mois clos, ET l'année écoulée, complète au reveal de décembre", () => {
    expect(cumulativeYearsOf("2027-02")).toEqual(["2027", "2026"]);
  });

  it("mars à décembre : l'année courante seule", () => {
    expect(cumulativeYearsOf("2027-03")).toEqual(["2027"]);
    expect(cumulativeYearsOf("2026-12")).toEqual(["2026"]);
  });
});

describe("cumulativeYearsOf × reveal (#366, review #367) — l'invariant qui relie les deux règles", () => {
  it("toute année d'appoint (indice ≥ 1) est entièrement révélée au cercle — sur deux années de mois courants", () => {
    // Si le délai d'auto-reveal change sans que les cumuls suivent, ce test passe au rouge.
    for (let offset = 0; offset < 24; offset += 1) {
      const currentMonth = addMonths("2026-01", offset);
      const [, ...extraYears] = cumulativeYearsOf(currentMonth);
      for (const year of extraYears) expect(isYearFullyRevealed(year, currentMonth)).toBe(true);
    }
  });
});

describe("isInMonthClosingWindow (review #405) — avant le job du 1ᵉʳ à 04:00 UTC", () => {
  it("le 1ᵉʳ avant 06:00 UTC : les lignes du mois clos peuvent manquer", () => {
    expect(isInMonthClosingWindow(new Date("2027-01-01T00:00:00Z"))).toBe(true);
    expect(isInMonthClosingWindow(new Date("2027-01-01T05:59:59Z"))).toBe(true);
  });

  it("à partir de 06:00 UTC, et tout autre jour : réglé", () => {
    expect(isInMonthClosingWindow(new Date("2027-01-01T06:00:00Z"))).toBe(false);
    expect(isInMonthClosingWindow(new Date("2026-12-31T23:59:59Z"))).toBe(false);
    expect(isInMonthClosingWindow(new Date("2027-01-02T01:00:00Z"))).toBe(false);
  });
});
