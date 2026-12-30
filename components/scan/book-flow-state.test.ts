import { describe, expect, it } from "vitest";
import { catalogBookToResolvedBook } from "@/lib/catalog/choose";
import type { CatalogBook } from "@/lib/catalog/types";
import type { ResolvedBook } from "@/lib/resolution/types";
import {
  bookInputOf,
  defaultTitleOf,
  manualValuesOf,
  stepAfterCodelessAttach,
  stepAfterLookup,
  toastSaysAlreadyInLibrary,
  wishOriginOf,
} from "./book-flow-state";

const resolved: ResolvedBook = {
  title: "Blacksad",
  seriesName: "Blacksad",
  issueNumber: "1",
  seriesRef: null,
  authors: null,
  publisher: "Dargaud",
  pageCount: 48,
  publishedDate: null,
  coverUrl: null,
  suggestedCategory: "bd",
  source: "bnf",
  sourceId: null,
  barcodeType: "isbn",
  barcode: "9782205050172",
  isbn: "9782205050172",
};

const catalogResult: CatalogBook = {
  barcode: "9782811215729",
  title: "Seul sur Mars",
  seriesName: null,
  issueNumber: null,
  authors: "Andy Weir",
  publisher: "Bragelonne",
  publishedDate: "2015-10",
  pageCount: 400,
  coverUrl: null,
  source: "open_library",
};

/** Le repli tel que la loupe le passe : le résultat du catalogue, en livre de feuille. */
const catalogBook = catalogBookToResolvedBook(catalogResult);

describe("stepAfterLookup — le scan, inchangé", () => {
  it("résolu : la feuille, l'image en seconde phase si différée", () => {
    expect(stepAfterLookup({ kind: "resolved", book: resolved, coverPending: true }, "9782205050172")).toEqual({
      state: { step: "sheet", book: resolved, scannedCode: "9782205050172", coverPending: true },
      awaitsCover: true,
    });
  });

  it("déjà à soi : la feuille sur le code STOCKÉ (scannedCode nul, review #40)", () => {
    const next = stepAfterLookup({ kind: "in-library", book: resolved, hasFinishedReading: true, isOwned: false }, "978220505017251299");
    expect(next.state).toMatchObject({ step: "sheet", scannedCode: null, isInLibrary: true, wasFinished: true, isOwned: false });
  });

  it("une envie ouverte se porte jusqu'à la feuille (#384) — absente, elle vaut faux", () => {
    const wished = stepAfterLookup({ kind: "in-library", book: resolved, hasFinishedReading: false, isOwned: false, isWished: true, isLoaned: false }, "9782205050172");
    expect(wished.state).toMatchObject({ step: "sheet", isInLibrary: true, isWished: true });
    const plain = stepAfterLookup({ kind: "in-library", book: resolved, hasFinishedReading: false, isOwned: true }, "9782205050172");
    expect(plain.state).toMatchObject({ step: "sheet", isWished: false });
  });

  it("un emprunt en cours se porte jusqu'à la feuille (#164) — absent, il vaut faux", () => {
    const loaned = stepAfterLookup({ kind: "in-library", book: resolved, hasFinishedReading: false, isOwned: false, isLoaned: true }, "9782205050172");
    expect(loaned.state).toMatchObject({ step: "sheet", isInLibrary: true, isOwned: false, isLoaned: true });
    const plain = stepAfterLookup({ kind: "in-library", book: resolved, hasFinishedReading: false, isOwned: true }, "9782205050172");
    expect(plain.state).toMatchObject({ step: "sheet", isLoaned: false });
  });

  it("introuvable : la saisie, avec la couverture trouvée malgré tout (#55)", () => {
    expect(stepAfterLookup({ kind: "not-found", coverUrl: "https://x/cover.jpg" }, "9782811215729")).toEqual({
      state: { step: "manual", scannedCode: "9782811215729", suggestedCoverUrl: "https://x/cover.jpg" },
      awaitsCover: false,
    });
  });

  it("code inexploitable : la saisie, sans garder le code", () => {
    expect(stepAfterLookup({ kind: "invalid" }, "123").state).toEqual({ step: "manual", scannedCode: null });
  });

  it("préfixe : « quel numéro ? » garde le préfixe scanné", () => {
    const next = stepAfterLookup({ kind: "pick-issue", seriesId: 1, seriesName: "Batman", publisher: null, issues: [] }, "76194134182");
    expect(next.state).toEqual({ step: "pick-issue", seriesName: "Batman", issues: [], scannedCode: "76194134182" });
  });
});

describe("stepAfterLookup — un résultat du catalogue (#383)", () => {
  it("connu de la cascade : sa réponse l'emporte sur le catalogue", () => {
    const next = stepAfterLookup({ kind: "resolved", book: resolved }, "9782205050172", catalogBook);
    expect(next.state).toMatchObject({ step: "sheet", book: resolved });
  });

  it("introuvable pour la cascade : la feuille s'ouvre sur ce que le catalogue savait", () => {
    const next = stepAfterLookup({ kind: "not-found", coverUrl: null }, catalogResult.barcode, catalogBook);
    expect(next).toMatchObject({
      state: { step: "sheet", scannedCode: "9782811215729", coverPending: false, book: { title: "Seul sur Mars", source: "open_library" } },
      awaitsCover: false,
    });
  });

  it("sans couverture au catalogue : celle de la cascade la comble, en seconde phase si différée", () => {
    expect(stepAfterLookup({ kind: "not-found", coverUrl: "https://x/c.jpg" }, catalogResult.barcode, catalogBook).state).toMatchObject({
      book: { coverUrl: "https://x/c.jpg" },
      coverPending: false,
    });
    expect(stepAfterLookup({ kind: "not-found", coverUrl: null, coverPending: true }, catalogResult.barcode, catalogBook)).toMatchObject({
      state: { coverPending: true, book: { coverUrl: null } },
      awaitsCover: true,
    });
  });

  it("un numéro GCD sans code-barres relu par son ISBN : la feuille garde l'ISBN comme code (review #392, I1)", () => {
    const gcdIssue: ResolvedBook = { ...resolved, source: "gcd", barcode: null };
    expect(stepAfterLookup({ kind: "not-found", coverUrl: null }, "9782205050172", gcdIssue).state).toMatchObject({
      step: "sheet",
      scannedCode: "9782205050172",
      book: { source: "gcd", title: "Blacksad" },
    });
  });

  it("la couverture du catalogue n'est jamais remplacée par celle de la cascade", () => {
    const withCover = { ...catalogBook, coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg" };
    expect(stepAfterLookup({ kind: "not-found", coverUrl: "https://x/c.jpg", coverPending: true }, catalogResult.barcode, withCover)).toMatchObject({
      state: { book: { coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg" }, coverPending: false },
      awaitsCover: false,
    });
  });
});

describe("manualValuesOf", () => {
  it("le brouillon de la saisie reprend tout ce que le résultat savait", () => {
    expect(manualValuesOf(catalogBook)).toEqual({
      title: "Seul sur Mars",
      seriesName: null,
      issueNumber: null,
      authors: "Andy Weir",
      publisher: "Bragelonne",
      pageCount: 400,
      publishedDate: "2015-10",
    });
  });
});

describe("wishOriginOf — d'où vient l'envie (#384)", () => {
  it("la saisie à la main l'emporte sur la porte", () => {
    expect(wishOriginOf({ metadataSource: "manual" }, "scan")).toBe("manual");
    expect(wishOriginOf({ metadataSource: "manual" }, "search")).toBe("manual");
  });

  it("sinon la porte : la loupe note une recherche par titre, le Scanner un scan", () => {
    expect(wishOriginOf({ metadataSource: "bnf" }, "search")).toBe("title_search");
    expect(wishOriginOf({ metadataSource: "bnf" }, "scan")).toBe("scan");
  });
});

describe("l'envie ou l'emprunt sans code rapproché au scan (#393, #426)", () => {
  const wishMatch = { kind: "wish" as const, id: "wish-1", bookId: "book-wish", title: "Blacksad 1", seriesName: "Blacksad", issueNumber: "1" };

  it("un résultat avec une candidate ouvre la feuille AVEC la proposition, envie ou emprunt", () => {
    const next = stepAfterLookup({ kind: "resolved", book: resolved, codelessMatch: wishMatch }, "9782205050172");
    expect(next.state).toMatchObject({ step: "sheet", codelessMatch: wishMatch, scannedCode: "9782205050172" });
    const loanMatch = { ...wishMatch, kind: "loan" as const, id: "loan-1" };
    const onLoan = stepAfterLookup({ kind: "resolved", book: resolved, codelessMatch: loanMatch }, "9782205050172");
    expect(onLoan.state).toMatchObject({ step: "sheet", codelessMatch: loanMatch });
  });

  it("sans candidate, aucune proposition", () => {
    const next = stepAfterLookup({ kind: "resolved", book: resolved }, "9782205050172");
    expect(next.state).not.toHaveProperty("codelessMatch");
  });

  it("« oui » à l'emprunt confirmé : la feuille se rouvre sur le livre emprunté, « dans tes emprunts » (#426)", () => {
    const loanBook: ResolvedBook = { ...resolved, title: "Blacksad 1", source: "manual" };
    const previous = {
      step: "sheet" as const,
      book: resolved,
      scannedCode: "9782205050172",
      codelessMatch: { ...wishMatch, kind: "loan" as const, id: "loan-1", attaching: true },
    };
    const next = stepAfterCodelessAttach(previous, { book: loanBook, hasFinishedReading: false, isOwned: false, isWished: false, isLoaned: true }, "9782205050172");
    expect(next).toMatchObject({ step: "sheet", book: loanBook, scannedCode: null, isInLibrary: true, isLoaned: true });
    expect(next).not.toHaveProperty("codelessMatch");
  });

  it("« oui » confirmé : la feuille se rouvre sur le livre de l'envie, comme trouvé en bibliothèque", () => {
    const wishBook: ResolvedBook = { ...resolved, title: "Blacksad 1", source: "manual" };
    const previous = { step: "sheet" as const, book: resolved, scannedCode: "9782205050172", codelessMatch: { ...wishMatch, attaching: true } };
    const next = stepAfterCodelessAttach(previous, { book: wishBook, hasFinishedReading: false, isOwned: false, isWished: true, isLoaned: false }, "9782205050172");
    expect(next).toEqual({
      step: "sheet",
      book: wishBook,
      scannedCode: null,
      isInLibrary: true,
      wasFinished: false,
      isOwned: false,
      isWished: true,
      isLoaned: false,
      coverPending: false,
    });
  });

  it("l'image encore en route reste attendue si le livre de l'envie n'en a pas", () => {
    const previous = { step: "sheet" as const, book: resolved, scannedCode: "9782205050172", coverPending: true, codelessMatch: wishMatch };
    const match = { book: { ...resolved, coverUrl: null }, hasFinishedReading: false, isOwned: false, isWished: true, isLoaned: false };
    expect(stepAfterCodelessAttach(previous, match, "9782205050172").coverPending).toBe(true);
    const withCover = { ...match, book: { ...resolved, coverUrl: "https://example.test/photo.webp" } };
    expect(stepAfterCodelessAttach(previous, withCover, "9782205050172").coverPending).toBe(false);
  });

  it("sans image à lui, le livre de l'envie prend celle du scan, arrivée pendant l'attache (review #396, N3)", () => {
    const scanCover = "https://example.test/scan.webp";
    const previous = { step: "sheet" as const, book: { ...resolved, coverUrl: scanCover }, scannedCode: "9782205050172", codelessMatch: wishMatch };
    const match = { book: { ...resolved, coverUrl: null }, hasFinishedReading: false, isOwned: false, isWished: true, isLoaned: false };
    const next = stepAfterCodelessAttach(previous, match, "9782205050172");
    expect(next.book.coverUrl).toBe(scanCover);
    expect(next.coverPending).toBe(false);
    // Une image à lui (choisie, photographiée) n'est jamais remplacée.
    const own = { ...match, book: { ...resolved, coverUrl: "https://example.test/own.webp" } };
    expect(stepAfterCodelessAttach(previous, own, "9782205050172").book.coverUrl).toBe("https://example.test/own.webp");
  });
});

describe("toastSaysAlreadyInLibrary — le toast ne ment pas sur la bibliothèque (#160, review #432 S3)", () => {
  const sheet = { step: "sheet" as const, book: resolved, scannedCode: null, isInLibrary: true };

  it("un livre de l'inventaire : « il était déjà dans ta bibliothèque »", () => {
    expect(toastSaysAlreadyInLibrary({ ...sheet, isOwned: true }, true)).toBe(true);
  });

  it("l'emprunt ou l'envie retrouvé (rapproché ou par son code) n'y était pas", () => {
    expect(toastSaysAlreadyInLibrary({ ...sheet, isOwned: false, isLoaned: true }, true)).toBe(false);
    expect(toastSaysAlreadyInLibrary({ ...sheet, isOwned: false, isWished: true }, true)).toBe(false);
  });

  it("une feuille de scan s'en remet au serveur ; une fiche neuve ne dit rien", () => {
    const scanSheet = { step: "sheet" as const, book: resolved, scannedCode: "9782205050172" };
    expect(toastSaysAlreadyInLibrary(scanSheet, true)).toBe(true);
    expect(toastSaysAlreadyInLibrary(scanSheet, false)).toBe(false);
    expect(toastSaysAlreadyInLibrary({ ...sheet, isOwned: true }, false)).toBe(false);
  });
});

describe("le livre de la feuille en saisie", () => {
  it("le titre proposé : celui du livre, sinon la série et son numéro, jamais « #[nn] »", () => {
    expect(defaultTitleOf(resolved)).toBe("Blacksad");
    expect(defaultTitleOf({ ...resolved, title: null, issueNumber: "3" })).toBe("Blacksad #3");
    expect(defaultTitleOf({ ...resolved, title: null, issueNumber: "[nn]" })).toBe("Blacksad");
    expect(defaultTitleOf({ ...resolved, title: null, seriesName: null })).toBe("");
  });

  it("le code scanné passe avant le code connu du livre", () => {
    expect(bookInputOf(resolved, "978220505017251299", { title: "T", category: "bd" }).barcodeRaw).toBe("978220505017251299");
    expect(bookInputOf(resolved, null, { title: "T", category: "manga" })).toMatchObject({
      barcodeRaw: "9782205050172",
      title: "T",
      category: "manga",
    });
  });
});
