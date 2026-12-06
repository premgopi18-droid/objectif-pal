import { describe, expect, it } from "vitest";
import { pickBackfillDate, planPublishedDateBackfill, strictPrefixesOf } from "./published-date-backfill";

describe("pickBackfillDate (#357) — la même préférence que le scan", () => {
  it("GCD mise en vente au jour près gagne sur la date de couverture", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "2024-03-13", gcdKeyDate: "2024-05-00" })).toBe("2024-03-13");
  });

  it("sans mise en vente, la date de couverture GCD (zéros tronqués)", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "", gcdKeyDate: "1987-06-00" })).toBe("1987-06");
  });

  it("VF : Google Books au jour près, borné par l'année de dépôt légal BnF", () => {
    expect(pickBackfillDate({ googleBooksDate: "2023-01-05", bnfDate: "2022" })).toBe("2023-01-05");
    // Une autre édition sous le même ISBN : à plus d'un an, écartée — la BnF reste.
    expect(pickBackfillDate({ googleBooksDate: "2009-04-01", bnfDate: "2022" })).toBe("2022");
  });

  it("aucune source ne sait : null", () => {
    expect(pickBackfillDate({})).toBeNull();
    expect(pickBackfillDate({ gcdKeyDate: "0000-00-00", bnfDate: "s.d." })).toBeNull();
  });
});

describe("strictPrefixesOf", () => {
  it("rend ce qu'une date a le droit de remplacer", () => {
    expect(strictPrefixesOf("2023-10-18")).toEqual(["2023", "2023-10"]);
    expect(strictPrefixesOf("2023-10")).toEqual(["2023"]);
    expect(strictPrefixesOf("2023")).toEqual([]);
  });
});

describe("planPublishedDateBackfill — combler, préciser, jamais contredire", () => {
  it("comble une date absente", () => {
    expect(planPublishedDateBackfill(null, "2023")).toEqual({ outcome: "fill", date: "2023" });
  });

  it("précise une date que la nouvelle prolonge", () => {
    expect(planPublishedDateBackfill("2023", "2023-10-18")).toEqual({ outcome: "refine", date: "2023-10-18" });
    expect(planPublishedDateBackfill("2023-10", "2023-10-18")).toEqual({ outcome: "refine", date: "2023-10-18" });
  });

  it("ne régresse jamais en précision", () => {
    expect(planPublishedDateBackfill("2023-10-18", "2023")).toEqual({ outcome: "already-precise" });
    expect(planPublishedDateBackfill("2023-10-18", "2023-10-18")).toEqual({ outcome: "already-precise" });
  });

  it("ne contredit jamais une date en base (peut-être saisie à la main)", () => {
    expect(planPublishedDateBackfill("2021", "2023-10-18")).toEqual({ outcome: "conflict" });
    expect(planPublishedDateBackfill("2023-09", "2023-10-18")).toEqual({ outcome: "conflict" });
  });

  it("sans candidate, rien", () => {
    expect(planPublishedDateBackfill(null, null)).toEqual({ outcome: "no-date" });
  });
});
