import { describe, expect, it } from "vitest";
import type { CatalogBook } from "./types";
import { CATALOG_BOOKS_LIMIT, catalogRelevance, mergeCatalogBooks } from "./merge";

const book = (overrides: Partial<CatalogBook> & Pick<CatalogBook, "barcode" | "source">): CatalogBook => ({
  title: "Seul sur Mars",
  seriesName: null,
  issueNumber: null,
  authors: null,
  publisher: null,
  publishedDate: null,
  pageCount: null,
  coverUrl: null,
  ...overrides,
});

describe("catalogRelevance", () => {
  const relevance = (title: string, extra: Partial<CatalogBook> = {}) =>
    catalogRelevance({ title, seriesName: extra.seriesName ?? null, authors: extra.authors ?? null }, "seul sur mars");

  it("titre exact (ponctuation et accents ignorés) > début de titre > tous les mots du titre > titre+série+auteurs > rien", () => {
    expect(relevance("Seul sur Mars ?")).toBe(4);
    expect(relevance("Seul sur Mars : roman")).toBe(3);
    expect(relevance("(Presque) seul sur Mars")).toBe(2);
    expect(relevance("Oups, j'ai raté la fusée !", { seriesName: "(Presque) seul sur Mars" })).toBe(1);
    expect(relevance("Fondation")).toBe(0);
  });

  it("un mot en cours de frappe vaut pour le début d'un mot ; les accents et ligatures se replient", () => {
    expect(catalogRelevance({ title: "Astérix le Gaulois", seriesName: null, authors: null }, "aster")).toBe(3);
    expect(catalogRelevance({ title: "Le Cœur cousu", seriesName: null, authors: null }, "coeur")).toBe(2);
    expect(catalogRelevance({ title: "Seul sur Mars", seriesName: null, authors: "Andy Weir" }, "weir")).toBe(1);
  });
});

describe("mergeCatalogBooks", () => {
  it("un doublon d'ISBN : la source la plus forte gagne, les autres comblent ses trous (la couverture d'OpenLibrary sur la notice BnF)", () => {
    const [merged, ...rest] = mergeCatalogBooks(
      [
        [book({ barcode: "9782352947943", source: "open_library", coverUrl: "https://ol/cover.jpg", publisher: "BRAGELONNE", authors: "A. Weir" })],
        [book({ barcode: "9782352947943", source: "bnf", publisher: "Bragelonne", authors: "Andy Weir", pageCount: 403 })],
      ],
      "seul sur mars",
    );
    expect(rest).toEqual([]);
    expect(merged).toEqual(
      book({ barcode: "9782352947943", source: "bnf", publisher: "Bragelonne", authors: "Andy Weir", pageCount: 403, coverUrl: "https://ol/cover.jpg" }),
    );
  });

  it("ce que l'app connaît déjà passe devant à pertinence égale, puis le dépôt légal, OpenLibrary, Google", () => {
    const merged = mergeCatalogBooks(
      [
        [book({ barcode: "4", source: "google_books" })],
        [book({ barcode: "3", source: "open_library" })],
        [book({ barcode: "2", source: "bnf" })],
        [book({ barcode: "1", source: "known" })],
      ],
      "seul sur mars",
    );
    expect(merged.map((entry) => entry.barcode)).toEqual(["1", "2", "3", "4"]);
  });

  it("la pertinence d'abord ; à égalité, l'édition la plus récente, les sans-date en dernier", () => {
    const merged = mergeCatalogBooks(
      [
        [
          book({ barcode: "a", source: "bnf", title: "Oups", seriesName: "(Presque) seul sur Mars" }),
          book({ barcode: "b", source: "bnf", publishedDate: "2014" }),
          book({ barcode: "c", source: "bnf" }),
          book({ barcode: "d", source: "bnf", publishedDate: "2026" }),
          book({ barcode: "e", source: "bnf", publishedDate: "2017-03" }),
        ],
      ],
      "seul sur mars",
    );
    expect(merged.map((entry) => entry.barcode)).toEqual(["d", "e", "b", "c", "a"]);
  });

  it("borné : pas un catalogue à parcourir", () => {
    const many = Array.from({ length: CATALOG_BOOKS_LIMIT + 5 }, (_, index) => book({ barcode: String(index), source: "bnf" }));
    expect(mergeCatalogBooks([many], "seul sur mars")).toHaveLength(CATALOG_BOOKS_LIMIT);
  });

  it("ne modifie jamais les livres reçus (l'écran les réutilise pour fusionner Google au tap)", () => {
    const bnfBook = book({ barcode: "1", source: "bnf" });
    mergeCatalogBooks([[bnfBook], [book({ barcode: "1", source: "open_library", coverUrl: "x" })]], "seul sur mars");
    expect(bnfBook.coverUrl).toBeNull();
  });
});
