import { describe, expect, it } from "vitest";
import { machineValuesOf, pickBackfillDate, planPublishedDateBackfill, strictPrefixesOf } from "./published-date-backfill";

describe("pickBackfillDate (#357) — la même préférence que le scan", () => {
  it("GCD mise en vente au jour près gagne sur la date de couverture", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "2024-03-13", gcdKeyDate: "2024-05-00" })).toBe("2024-03-13");
  });

  it("la date de couverture ne concurrence JAMAIS la mise en vente, même plus précise (review #358)", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "2021-04-00", gcdKeyDate: "2021-06-14" })).toBe("2021-04");
  });

  it("sans mise en vente, la date de couverture GCD (zéros tronqués)", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "", gcdKeyDate: "1987-06-00" })).toBe("1987-06");
  });

  it("sans mise en vente, Google Books passe devant la date de couverture à précision égale", () => {
    expect(pickBackfillDate({ gcdKeyDate: "2021-06-14", googleBooksDate: "2021-04-20" })).toBe("2021-04-20");
  });

  it("VF : Google Books au jour près, borné par l'année de dépôt légal BnF", () => {
    expect(pickBackfillDate({ googleBooksDate: "2023-01-05", bnfDate: "2022" })).toBe("2023-01-05");
    // Une autre édition sous le même ISBN : loin du changement d'année, écartée — la BnF reste.
    expect(pickBackfillDate({ googleBooksDate: "2022-02-01", bnfDate: "2023" })).toBe("2023");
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

describe("machineValuesOf", () => {
  it("toutes les dates des sources, normalisées et dédoublonnées", () => {
    expect(machineValuesOf({ gcdOnSaleDate: "2021-04-00", gcdKeyDate: "2021-06-14", bnfDate: "DL 2021", googleBooksDate: null })).toEqual([
      "2021-04",
      "2021-06-14",
      "2021",
    ]);
  });
});

describe("planPublishedDateBackfill — combler, préciser, remplacer la machine, jamais contredire l'humain", () => {
  it("comble une date absente", () => {
    expect(planPublishedDateBackfill(null, "2023")).toEqual({ outcome: "fill", date: "2023" });
  });

  it("précise une date que la nouvelle prolonge", () => {
    expect(planPublishedDateBackfill("2023", "2023-10-18")).toEqual({ outcome: "refine", date: "2023-10-18" });
    expect(planPublishedDateBackfill("2023-10", "2023-10-18")).toEqual({ outcome: "refine", date: "2023-10-18" });
  });

  it("ne régresse jamais en précision une date qu'aucune source ne donne", () => {
    expect(planPublishedDateBackfill("2023-10-18", "2023")).toEqual({ outcome: "already-precise" });
    expect(planPublishedDateBackfill("2023-10-18", "2023-10-18")).toEqual({ outcome: "already-precise" });
  });

  it("ne contredit jamais une date qu'aucune source ne donne (saisie à la main)", () => {
    expect(planPublishedDateBackfill("2021", "2023-10-18", ["2023-10-18", "2023"])).toEqual({ outcome: "conflict" });
    expect(planPublishedDateBackfill("2023-09", "2023-10-18")).toEqual({ outcome: "conflict" });
  });

  it("sans candidate, rien", () => {
    expect(planPublishedDateBackfill(null, null)).toEqual({ outcome: "no-date" });
  });
});

describe("planPublishedDateBackfill — l'ordre des runs est indifférent (review #358)", () => {
  /** Un run : ce que le livre a en base, ce que les sources disent → ce qu'il a après. */
  const run = (existing: string | null, sources: Parameters<typeof pickBackfillDate>[0]) => {
    const plan = planPublishedDateBackfill(existing, pickBackfillDate(sources), machineValuesOf(sources));
    return "date" in plan ? plan.date : existing;
  };

  it("VO : la date de couverture écrite avant le rechargement GCD cède à la mise en vente", () => {
    const beforeReload = run(null, { gcdKeyDate: "2021-06-00" });
    expect(beforeReload).toBe("2021-06");
    expect(run(beforeReload, { gcdOnSaleDate: "2021-04-14", gcdKeyDate: "2021-06-00" })).toBe("2021-04-14");
  });

  it("VO : même une date de couverture AU JOUR cède à la mise en vente", () => {
    const beforeReload = run(null, { gcdKeyDate: "2021-06-14" });
    expect(run(beforeReload, { gcdOnSaleDate: "2021-04-14", gcdKeyDate: "2021-06-14" })).toBe("2021-04-14");
  });

  it("VF : l'année BnF d'un run plafonné cède à la date Google du run suivant", () => {
    const capped = run(null, { bnfDate: "2023" });
    expect(capped).toBe("2023");
    expect(run(capped, { bnfDate: "2023", googleBooksDate: "2022-11-15" })).toBe("2022-11-15");
  });

  it("les deux ordres convergent vers la même date", () => {
    const sources = { gcdOnSaleDate: "2021-04-14", gcdKeyDate: "2021-06-14" };
    const reloadFirst = run(null, sources);
    const reloadLast = run(run(null, { gcdKeyDate: "2021-06-14" }), sources);
    expect(reloadLast).toBe(reloadFirst);
  });
});

describe("pickBackfillDate — les sources de #361 (Inventaire, OpenLibrary, Metron)", () => {
  it("Inventaire précise l'année BnF au jour (le cas One Piece, Glénat 2013)", () => {
    expect(pickBackfillDate({ bnfDate: "2013", inventaireDate: "2013-07-15" })).toBe("2013-07-15");
  });

  it("à précision égale, Google passe devant Inventaire, qui passe devant OpenLibrary", () => {
    expect(pickBackfillDate({ bnfDate: "2013", googleBooksDate: "2013-07-03", inventaireDate: "2013-07-15" })).toBe("2013-07-03");
    expect(pickBackfillDate({ bnfDate: "2021", inventaireDate: "2021-09", openLibraryDate: "2021-08" })).toBe("2021-09");
  });

  it("une date OpenLibrary d'une autre année que le dépôt légal est écartée (One Piece 21 : 2013-07 contre DL 2014)", () => {
    expect(pickBackfillDate({ bnfDate: "2014", openLibraryDate: "2013-07-15" })).toBe("2014");
    expect(pickBackfillDate({ bnfDate: "2014", googleBooksDate: "2014-01-03", openLibraryDate: "2013-07-15" })).toBe("2014-01-03");
  });

  it("Metron : la mise en vente d'abord, la date de couverture en repli seulement", () => {
    expect(pickBackfillDate({ metronStoreDate: "2019-10-16", metronCoverDate: "2019-12-01" })).toBe("2019-10-16");
    // La forme RÉELLE de Metron : toujours au 1er — ramenée au mois (review #362).
    expect(pickBackfillDate({ metronCoverDate: "2019-12-01" })).toBe("2019-12");
  });

  it("une date de couverture Metron ne concurrence jamais une mise en vente GCD", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "2019-10", metronCoverDate: "2019-12-01" })).toBe("2019-10");
  });

  it("machineValuesOf reconnaît les écritures de ces sources (elles restent remplaçables)", () => {
    expect(machineValuesOf({ inventaireDate: "2013-07-15", openLibraryDate: "2013-07", metronCoverDate: "2019-12" })).toEqual(
      expect.arrayContaining(["2013-07-15", "2013-07", "2019-12"]),
    );
    expect(planPublishedDateBackfill("2013-07-15", "2013-07-03", machineValuesOf({ inventaireDate: "2013-07-15" }))).toEqual({
      outcome: "replace",
      date: "2013-07-03",
    });
  });
});

describe("pickBackfillDate — les corrections de la review #362", () => {
  it("la cover_date Metron (au 1er) ne bat plus une vraie date au mois", () => {
    expect(pickBackfillDate({ googleBooksDate: "2019-10", metronCoverDate: "2019-12-01" })).toBe("2019-10");
  });

  it("un 1er OpenLibrary ne vaut que le mois, même lu depuis la mémoire ; l'epoch est ignorée", () => {
    expect(pickBackfillDate({ bnfDate: "2013", openLibraryDate: "2013-07-01" })).toBe("2013-07");
    expect(pickBackfillDate({ bnfDate: "2013", openLibraryDate: "1970-01-01" })).toBe("2013");
  });

  it("une mise en vente au mois ne cède qu'à ce qui la prolonge", () => {
    expect(pickBackfillDate({ gcdOnSaleDate: "2019-10-00", openLibraryDate: "2019-12-23" })).toBe("2019-10");
    expect(pickBackfillDate({ gcdOnSaleDate: "2019-10-00", googleBooksDate: "2019-10-16" })).toBe("2019-10-16");
  });

  it("une écriture brute d'avant la règle (un 1er OpenLibrary) reste reconnue comme machine, donc remplaçable", () => {
    const sources = { bnfDate: "2013", openLibraryDate: "2013-07-01", googleBooksDate: "2013-07-03" };
    expect(planPublishedDateBackfill("2013-07-01", pickBackfillDate(sources), machineValuesOf(sources))).toEqual({ outcome: "replace", date: "2013-07-03" });
  });
});
