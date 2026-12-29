import { describe, expect, it } from "vitest";
import {
  compareNames,
  compareText,
  formatNumber,
  formatShortMonth,
  pluralNoun,
  pluralize,
  toLowerText,
  toUpperText,
} from "./locale";

describe("pluralize — la règle de la locale, jamais un `> 1` à la main", () => {
  it("0 et 1 sont au singulier en français", () => {
    expect(pluralize(0, "lecture")).toBe("0 lecture");
    expect(pluralize(1, "lecture")).toBe("1 lecture");
  });

  it("1,5 reste au singulier, 2 passe au pluriel", () => {
    expect(pluralize(1.5, "point")).toBe("1,5 point");
    expect(pluralize(2, "point")).toBe("2 points");
  });

  it("le pluriel irrégulier se passe explicitement", () => {
    expect(pluralize(3, "tome lu", "tomes lus")).toBe("3 tomes lus");
  });
});

describe("formatNumber", () => {
  it("la virgule décimale et le séparateur de milliers de la locale", () => {
    expect(formatNumber(7.5)).toBe("7,5");
    // Le séparateur de milliers est une espace insécable (fine ou non selon l'ICU) : on teste sa présence.
    expect(formatNumber(12345)).toMatch(/^12\s345$/u);
  });
});

describe("compareText / compareNames", () => {
  it("trie les accents à leur place, pas après le z", () => {
    expect(["zèbre", "éléphant", "abricot"].sort(compareText)).toEqual(["abricot", "éléphant", "zèbre"]);
  });

  it("compareNames ignore casse et accents", () => {
    expect(compareNames("élodie", "Elodie")).toBe(0);
  });
});

describe("pluralNoun", () => {
  it("le nom seul, accordé comme pluralize", () => {
    expect(pluralNoun(1, "lecture")).toBe("lecture");
    expect(pluralNoun(12, "lecture")).toBe("lectures");
    expect(pluralNoun(2, "tome lu", "tomes lus")).toBe("tomes lus");
  });
});

describe("formatShortMonth (#372) — l'abréviation vient de la locale", () => {
  it("« oct. », « mai », « déc. » — et le mois ne glisse pas selon le fuseau", () => {
    expect(formatShortMonth("2026-10")).toBe("oct.");
    expect(formatShortMonth("2026-05")).toBe("mai");
    expect(formatShortMonth("2026-12")).toBe("déc.");
    expect(formatShortMonth("2026-01")).toBe("janv.");
  });
});

describe("toUpperText / toLowerText (#329) — la casse de la locale", () => {
  // Tout le plan multilingue de base (hors demi-codets), puis les cas
  // CONTEXTUELS qu'un caractère isolé ne montre pas : sigma final, İ, ligatures.
  const basicPlane = Array.from({ length: 0x10000 }, (_, code) => code)
    .filter((code) => code < 0xd800 || code > 0xdfff)
    .map((code) => String.fromCharCode(code));
  const contextual = ["ΟΔΟΣ ΚΑΙ ΟΔΟΣ", "İstanbul", "IĞDIR", "Straße", "ǅemal", "ﬁn", "Léna Décibel", "œuvre"];

  it("en capitales comme « fr-FR », caractère par caractère : la parité pixel des cartes (§4.15) tient", () => {
    const differing = [...basicPlane, ...contextual].filter((text) => toUpperText(text) !== text.toLocaleUpperCase("fr-FR"));
    expect(differing).toEqual([]);
    expect(toUpperText("décembre")).toBe("DÉCEMBRE");
  });

  it("en minuscules comme « fr-FR », caractère par caractère", () => {
    const differing = [...basicPlane, ...contextual].filter((text) => toLowerText(text) !== text.toLocaleLowerCase("fr-FR"));
    expect(differing).toEqual([]);
    expect(toLowerText("LÉNA")).toBe("léna");
  });
});
