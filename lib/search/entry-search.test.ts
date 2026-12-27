import { describe, expect, it } from "vitest";
import {
  buildSearchIndex,
  escapeIlikePattern,
  matchesSearch,
  normalizeForSearch,
  OWN_BOOK_SEARCH_FIELDS,
  parseSearchQuery,
  searchIndex,
  type OwnBookSearchFields,
} from "./entry-search";

/** La recherche commune (#222) — accents, ligatures, jokers : les trois pièges. */

const get = {
  title: (entry: { title: string; seriesName: string | null }) => entry.title,
  seriesName: (entry: { title: string; seriesName: string | null }) => entry.seriesName,
};

describe("normalizeForSearch", () => {
  it("accents et casse tombent — « asterix » trouve Astérix", () => {
    expect(normalizeForSearch("Astérix")).toBe("asterix");
    expect(normalizeForSearch("Père & fils")).toBe("pere & fils");
  });

  it("les ligatures suivent unaccent (parité SQL, #222) : cœur → coeur", () => {
    expect(normalizeForSearch("Cœur de pierre")).toBe("coeur de pierre");
    expect(normalizeForSearch("Ægir")).toBe("aegir");
  });
});

describe("matchesSearch", () => {
  const entry = { title: "La Dernière Flamme", seriesName: "Les Chroniques" };

  it("titre OU série, aiguille vide = tout passe", () => {
    expect(matchesSearch(entry, "flamme", get)).toBe(true);
    expect(matchesSearch(entry, "chroniques", get)).toBe(true);
    expect(matchesSearch(entry, "  ", get)).toBe(true);
    expect(matchesSearch(entry, "zelda", get)).toBe(false);
  });

  it("une série absente ne matche rien mais ne crashe pas", () => {
    expect(matchesSearch({ title: "Solo", seriesName: null }, "chroniques", get)).toBe(false);
  });
});

/** Un livre à soi, avec tous les champs que la recherche fouille (#382). */
function ownBook(overrides: Partial<OwnBookSearchFields> = {}): OwnBookSearchFields {
  return {
    title: "Quelque part entre les ombres",
    seriesName: "Blacksad",
    referenceSeriesName: null,
    issueNumber: "1",
    authors: "Juan Díaz Canales, Juanjo Guarnido",
    publisher: "Dargaud",
    isbn: "9782205049960",
    barcode: null,
    ...overrides,
  };
}

const finds = (book: OwnBookSearchFields, searchText: string) => matchesSearch(book, searchText, OWN_BOOK_SEARCH_FIELDS);

describe("parseSearchQuery — l'aiguille comprise une fois (#382)", () => {
  it("10 à 18 chiffres, tirets et espaces ignorés, sont un code ; l'ISBN-10 peut finir par X", () => {
    expect(parseSearchQuery("978-2-205-04996-0")).toEqual({ kind: "code", code: "9782205049960", text: "978-2-205-04996-0" });
    expect(parseSearchQuery(" 2 205 04996 x ")).toEqual({ kind: "code", code: "220504996X", text: "2 205 04996 x" });
  });

  it("le reste est une liste de mots normalisés — un nombre court reste un mot", () => {
    expect(parseSearchQuery("  Blacksad   CANALÈS ")).toEqual({ kind: "words", words: ["blacksad", "canales"] });
    expect(parseSearchQuery("tome 12")).toEqual({ kind: "words", words: ["tome", "12"] });
    expect(parseSearchQuery("   ")).toEqual({ kind: "all" });
  });
});

describe("matchesSearch multi-champs (#382)", () => {
  it("trouve par auteur et par éditeur, accents et casse ignorés", () => {
    expect(finds(ownBook(), "guarnido")).toBe(true);
    expect(finds(ownBook(), "DIAZ")).toBe(true);
    expect(finds(ownBook(), "dargaud")).toBe(true);
    expect(finds(ownBook(), "casterman")).toBe(false);
  });

  it("plusieurs mots : chacun doit se trouver, dans n'importe quel champ", () => {
    expect(finds(ownBook(), "blacksad canales")).toBe(true);
    expect(finds(ownBook(), "ombres dargaud")).toBe(true);
    expect(finds(ownBook(), "blacksad casterman")).toBe(false);
  });

  it("un mot ne chevauche jamais deux champs", () => {
    // « ombresblacksad » n'existe nulle part : la fin du titre collée au début de la série ne compte pas.
    expect(finds(ownBook(), "ombresblacksad")).toBe(false);
  });

  it("l'ISBN se trouve avec ou sans tirets, et par son ISBN-10", () => {
    expect(finds(ownBook(), "9782205049960")).toBe(true);
    expect(finds(ownBook(), "978-2-205-04996-0")).toBe(true);
    expect(finds(ownBook(), "2205049968")).toBe(true);
    expect(finds(ownBook(), "2-205-04996-8")).toBe(true);
    expect(finds(ownBook(), "9782205049977")).toBe(false);
  });

  it("le code-barres scanné avec son supplément répond à son UPC de 12 chiffres", () => {
    const comic = ownBook({ isbn: null, barcode: "76194134182700111" });
    expect(finds(comic, "761941341827")).toBe(true);
    expect(finds(comic, "76194134182700111")).toBe(true);
  });

  it("un code se cherche aussi tel quel dans les textes (review #385, N5) ; un mot ne fouille pas les codes", () => {
    expect(finds(ownBook({ title: "Le livre 9782205049977" }), "9782205049977")).toBe(true);
    expect(finds(ownBook({ title: "2001 2010 2020" }), "2001 2010 2020")).toBe(true);
    expect(finds(ownBook({ title: "Rien" }), "9782205049977")).toBe(false);
    expect(finds(ownBook(), "978")).toBe(false);
  });

  it("le nom de série du référentiel est cherché dans toutes les listes (review #385, I1)", () => {
    const book = ownBook({ seriesName: "Blake & Mortimer", referenceSeriesName: "Blake et Mortimer" });
    expect(finds(book, "blake et mortimer")).toBe(true);
    expect(finds(book, "blake &")).toBe(true);
  });

  it("le marqueur GCD « sans numéro » n'est pas un numéro cherchable (review #385, N4)", () => {
    expect(finds(ownBook({ issueNumber: "[nn]", title: "Hors-série" }), "nn")).toBe(false);
  });

  it("parité #222 conservée : ligatures et accents, des deux côtés", () => {
    expect(finds(ownBook({ authors: "Cœur de Lion" }), "coeur")).toBe(true);
    expect(finds(ownBook({ publisher: "Éditions Ægir" }), "aegir editions")).toBe(true);
  });

  it("compatible : un appelant qui ne passe que titre et série cherche comme avant", () => {
    expect(matchesSearch({ title: "Solo", seriesName: null }, "solo", get)).toBe(true);
    expect(matchesSearch({ title: "Solo", seriesName: null }, "9782205049960", get)).toBe(false);
  });
});

describe("buildSearchIndex / searchIndex — normaliser une fois, filtrer à chaque frappe", () => {
  it("les champs sont lus UNE fois par livre, quel que soit le nombre de frappes", () => {
    const books = [ownBook({ title: "Un" }), ownBook({ title: "Deux", seriesName: null, authors: null })];
    let reads = 0;
    const index = buildSearchIndex(books, {
      ...OWN_BOOK_SEARCH_FIELDS,
      title: (book) => {
        reads += 1;
        return book.title;
      },
    });
    for (const searchText of ["u", "un", "deu", "deux", "guarnido", ""]) searchIndex(index, searchText);
    expect(reads).toBe(2);
  });

  it("rend les entrées qui répondent, dans l'ordre de l'index ; une aiguille vide rend tout", () => {
    const books = [ownBook({ title: "Un", seriesName: null }), ownBook({ title: "Deux", seriesName: null })];
    const index = buildSearchIndex(books, OWN_BOOK_SEARCH_FIELDS);
    expect(searchIndex(index, "deux").map((book) => book.title)).toEqual(["Deux"]);
    expect(searchIndex(index, " ").map((book) => book.title)).toEqual(["Un", "Deux"]);
  });
});

describe("escapeIlikePattern", () => {
  it("« 100% » et « Mister_X » cherchent leurs caractères, pas des jokers", () => {
    expect(escapeIlikePattern("100%")).toBe("100\\%");
    expect(escapeIlikePattern("Mister_X")).toBe("Mister\\_X");
    expect(escapeIlikePattern("a\\b")).toBe("a\\\\b");
  });
});
