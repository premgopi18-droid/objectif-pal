import { describe, expect, it } from "vitest";
import { appendCatalogBooks, catalogBookToResolvedBook, catalogCodeQuery, ownCatalogCodes, partitionOwnedCatalogBooks } from "@/lib/catalog/choose";
import type { CatalogBook } from "@/lib/catalog/types";

const book = (overrides: Partial<CatalogBook> = {}): CatalogBook => ({
  barcode: "9782811215729",
  title: "Seul sur Mars",
  seriesName: null,
  issueNumber: null,
  authors: "Andy Weir",
  publisher: "Bragelonne",
  publishedDate: "2015-10",
  pageCount: 400,
  coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
  source: "open_library",
  ...overrides,
});

describe("ownCatalogCodes", () => {
  it("garde les codes bruts ET leur EAN-13 : un ISBN-10 ou à tirets reste la même édition", () => {
    const codes = ownCatalogCodes([
      { isbn: "2-8112-1572-7", barcode: null },
      { isbn: null, barcode: "76194134182700111" },
    ]);
    expect(codes.has("9782811215729")).toBe(true);
    expect(codes.has("76194134182700111")).toBe(true);
  });

  it("ignore les codes absents", () => {
    expect(ownCatalogCodes([{ isbn: null, barcode: "" }]).size).toBe(0);
  });
});

describe("partitionOwnedCatalogBooks", () => {
  it("écarte les éditions déjà à soi et les compte", () => {
    const owned = book();
    const other = book({ barcode: "9782070612888", title: "Le Petit Prince" });
    expect(partitionOwnedCatalogBooks([owned, other], new Set(["9782811215729"]))).toEqual({ fresh: [other], ownedCount: 1 });
  });
});

describe("catalogCodeQuery", () => {
  it("reconnaît un ISBN, tirets et ISBN-10 compris, rendu en EAN-13", () => {
    expect(catalogCodeQuery("978-2-8112-1572-9")).toBe("9782811215729");
    expect(catalogCodeQuery(" 2811215727 ")).toBe("9782811215729");
  });

  it("reconnaît un code brut de fascicule (UPC + supplément)", () => {
    expect(catalogCodeQuery("76194134182700111")).toBe("76194134182700111");
  });

  it("un titre n'est pas un code, ni une suite de chiffres trop courte", () => {
    expect(catalogCodeQuery("1984")).toBeNull();
    expect(catalogCodeQuery("Seul sur Mars")).toBeNull();
    expect(catalogCodeQuery("tome 12")).toBeNull();
  });
});

describe("catalogBookToResolvedBook", () => {
  it("porte la source et devine la catégorie comme le scan (roman par défaut pour un ISBN)", () => {
    expect(catalogBookToResolvedBook(book())).toMatchObject({
      title: "Seul sur Mars",
      source: "open_library",
      sourceId: null,
      seriesRef: null,
      barcodeType: "isbn",
      barcode: "9782811215729",
      isbn: "9782811215729",
      suggestedCategory: "roman",
      coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg",
    });
  });

  it("l'éditeur guide la catégorie (Dargaud → BD)", () => {
    expect(catalogBookToResolvedBook(book({ publisher: "Dargaud", source: "bnf" }))).toMatchObject({ suggestedCategory: "bd", source: "bnf" });
  });

  it("un fascicule du cache partagé : UPC, catégorie fascicule, source « manual » (le cache ne dit pas d'où il le tient)", () => {
    expect(catalogBookToResolvedBook(book({ barcode: "76194134182700111", publisher: null, source: "known" }))).toMatchObject({
      barcodeType: "upc",
      isbn: null,
      suggestedCategory: "issue",
      source: "manual",
    });
  });
});

describe("appendCatalogBooks (review #392, N5)", () => {
  it("garde l'ordre de la frappe, comble ses trous, ajoute les nouvelles éditions dessous", () => {
    const bnf = book({ barcode: "9782811215729", source: "bnf", coverUrl: null, title: "Seul sur Mars" });
    const other = book({ barcode: "9782070612888", source: "open_library", title: "Mars" });
    const googleSame = book({ barcode: "9782811215729", source: "google_books", coverUrl: "https://books.google.com/c.jpg" });
    const googleNew = book({ barcode: "9782266282017", source: "google_books", title: "Seul sur Mars (poche)" });
    const { books, added } = appendCatalogBooks([bnf, other], [googleSame, googleNew], "seul sur mars");
    expect(books.map((entry) => entry.barcode)).toEqual(["9782811215729", "9782070612888", "9782266282017"]);
    expect(books[0]).toMatchObject({ source: "bnf", coverUrl: "https://books.google.com/c.jpg" });
    expect(added).toBe(1);
  });

  it("sans Google, rien ne bouge", () => {
    expect(appendCatalogBooks([book()], [], "mars")).toEqual({ books: [book()], added: 0 });
  });
});
