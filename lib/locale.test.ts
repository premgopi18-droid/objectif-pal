import { describe, expect, it } from "vitest";
import {
  compareNames,
  compareText,
  formatDate,
  formatList,
  formatMonth,
  formatMonthName,
  formatNumber,
  formatRank,
  formatShortMonth,
  pluralNoun,
  pluralSelect,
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

describe("formatList (#439) — la conjonction de la locale", () => {
  it("un, deux ou trois éléments", () => {
    expect(formatList(["2 à la médiathèque"])).toBe("2 à la médiathèque");
    expect(formatList(["2 à la médiathèque", "1 prêtée par quelqu'un"])).toBe("2 à la médiathèque et 1 prêtée par quelqu'un");
    expect(formatList(["a", "b", "c"])).toBe("a, b et c");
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

describe("pluralSelect (#329) — la phrase entière accordée au nombre", () => {
  const forms = { one: "ce livre", other: "ces livres" };

  it("en fr, 0, 1 et 1,5 sont « one » ; le signe ne compte pas", () => {
    expect([0, 1, 1.5, -1].map((count) => pluralSelect(count, forms))).toEqual(["ce livre", "ce livre", "ce livre", "ce livre"]);
    expect([2, 3, -2, 1000].map((count) => pluralSelect(count, forms))).toEqual(["ces livres", "ces livres", "ces livres", "ces livres"]);
  });

  it("les catégories de fr, valeurs figées : 1e6 est « many » et retombe sur other", () => {
    expect([0, 0.5, 1, 1.5, 1.99, 2, 2.5, 12, 1e6].map((count) => pluralNoun(count, "pt", "pts"))).toEqual([
      "pt", "pt", "pt", "pt", "pt", "pts", "pts", "pts", "pts",
    ]);
  });

  it("exactlyOne (le =1 d'ICU) ne vaut que pour 1 — 0 reste dans sa catégorie", () => {
    const forms = { exactlyOne: "ce livre", one: "ces livres (one)", other: "ces livres" };
    expect([1, 0, 2].map((count) => pluralSelect(count, forms))).toEqual(["ce livre", "ces livres (one)", "ces livres"]);
  });
});

describe("formatRank (#329) — les ordinaux de la locale", () => {
  it("« 1er », puis « e » partout ailleurs — y compris 21 et 101", () => {
    expect([1, 2, 3, 10, 11, 21, 101].map(formatRank)).toEqual(["1er", "2e", "3e", "10e", "11e", "21e", "101e"]);
  });
});

// Les tests de dates.test.ts, déplacés avec leurs fonctions — assertions inchangées.
describe("formatDate (#329, ex-formatDateFrench)", () => {
  it("2026-07-14 → 14/07/2026", () => {
    expect(formatDate("2026-07-14")).toBe("14/07/2026");
  });
});

describe("formatMonth (#329, ex-formatMonthFrench)", () => {
  it("2026-07 → juillet 2026", () => {
    expect(formatMonth("2026-07")).toBe("juillet 2026");
  });

  it("couvre les bornes de l'année (janvier et décembre)", () => {
    expect(formatMonth("2026-01")).toBe("janvier 2026");
    expect(formatMonth("2026-12")).toBe("décembre 2026");
  });
});

describe("formatMonthName (#329, ex-formatMonthNameFrench)", () => {
  it("le mois seul, sans l'année", () => {
    expect(formatMonthName("2026-01")).toBe("janvier");
    expect(formatMonthName("2026-08")).toBe("août");
    expect(formatMonthName("2026-12")).toBe("décembre");
  });
});

describe("les dates par Intl = l'ancien découpage, sur des siècles (#329)", () => {
  // L'ancienne implémentation, recopiée ici comme oracle.
  const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const oldDate = (isoDate: string) => isoDate.split("-").reverse().join("/");
  const oldMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

  it("chaque jour de 1999 à 2001, et chaque mois de 1800 à 2100", () => {
    const differing: string[] = [];
    for (let time = Date.UTC(1999, 0, 1); time <= Date.UTC(2001, 11, 31); time += 86_400_000) {
      const isoDate = new Date(time).toISOString().slice(0, 10);
      if (formatDate(isoDate) !== oldDate(isoDate)) differing.push(isoDate);
    }
    for (let year = 1800; year <= 2100; year++) {
      for (let month = 1; month <= 12; month++) {
        const value = `${year}-${String(month).padStart(2, "0")}`;
        if (formatMonth(value) !== oldMonth(value)) differing.push(value);
        if (formatMonthName(value) !== MONTHS[month - 1]) differing.push(`nom ${value}`);
      }
    }
    expect(differing).toEqual([]);
  });

  it("une date complète donne son mois, une valeur abîmée ressort telle quelle (jamais d'exception)", () => {
    expect(formatMonth("2026-07-14")).toBe("juillet 2026");
    expect(formatMonthName("2026-08-31")).toBe("août");
    expect(formatDate("pas une date")).toBe("pas une date");
    expect(formatMonth("")).toBe("");
  });

  it("un mois ou un jour hors bornes ressort tel quel, sans déborder sur le voisin", () => {
    expect(formatMonth("2026-13")).toBe("2026-13");
    expect(formatMonth("2026-00")).toBe("2026-00");
    expect(formatMonthName("2026-13")).toBe("2026-13");
    expect(formatDate("2026-02-30")).toBe("2026-02-30");
    expect(formatDate("2026-07-00")).toBe("2026-07-00");
    expect(formatDate("2028-02-29")).toBe("29/02/2028");
  });

  it("une année à deux chiffres n'est pas lue comme 19xx (écart assumé : avant l'an 1000, plus de zéro de tête)", () => {
    // L'ancien découpage écrivait « 01/03/0050 » ; Intl écrit l'année sans
    // zéro de tête. Aucune date de l'app n'est antérieure à l'an 1000 (lectures,
    // achats, parutions) : l'écart est figé ici plutôt que caché par l'oracle,
    // qui ne part que de 1800.
    expect(formatDate("0050-03-01")).toBe("01/03/50");
  });
});
