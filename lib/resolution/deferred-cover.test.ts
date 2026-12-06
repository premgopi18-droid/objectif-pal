import { afterEach, describe, expect, it, vi } from "vitest";
import type { GcdSeries } from "./providers/gcd";
import { resolveDeferredCover, resolveScannedCode, type ResolutionDeps } from "./resolve";

/**
 * L'identité avant la couverture (fluidité #332, item 3) : avec `deferCover`,
 * la cascade rend le livre dès qu'une source l'identifie, sans dérouler la
 * chaîne couverture ; la seconde phase (`resolveDeferredCover`) la déroule et
 * complète le cache comme si tout s'était fait d'un coup.
 */
function deps(overrides: {
  bnf?: Partial<ResolutionDeps["bnf"]>;
  googleBooks?: Partial<ResolutionDeps["googleBooks"]>;
  openLibrary?: Partial<ResolutionDeps["openLibrary"]>;
  inventaire?: Partial<ResolutionDeps["inventaire"]>;
  cache?: Partial<ResolutionDeps["cache"]>;
} = {}): ResolutionDeps {
  return {
    gcd: {
      findIssuesByBarcode: vi.fn(async () => []),
      findIssuesByIsbn: vi.fn(async () => []),
      findIssuesByPrefix: vi.fn(async () => []),
      getIssueByGcdId: vi.fn(async () => null),
      getSeriesByIds: vi.fn(async () => new Map<number, GcdSeries>()),
    },
    bnf: { resolveIsbn: vi.fn(async () => null), searchSeriesFloors: vi.fn(async () => new Map()), ...overrides.bnf },
    googleBooks: { resolveIsbn: vi.fn(async () => null), ...overrides.googleBooks },
    openLibrary: { findCoverByIsbn: vi.fn(async () => null), searchEditionCovers: vi.fn(async () => []), findPublishedDateByIsbn: vi.fn(async () => null), ...overrides.openLibrary },
    inventaire: { findCoverByIsbn: vi.fn(async () => null), findPublishedDateByIsbn: vi.fn(async () => null), ...overrides.inventaire },
    bnfCovers: { findCoverByIsbn: vi.fn(async () => null) },
    epagine: { findCoverByIsbn: vi.fn(async () => null) },
    metron: { findIssueByGcdId: vi.fn(async () => null), findIssueByUpc: vi.fn(async () => null), findIssueById: vi.fn(async () => null) },
    comicVine: { isEnabled: () => false, findIssueCovers: vi.fn(async () => []) },
    cache: {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
      stampCoverChecked: vi.fn(async () => {}),
      setPublishedDate: vi.fn(async () => {}),
      getMiss: vi.fn(async () => null),
      setMiss: vi.fn(async () => {}),
      ...overrides.cache,
    },
  } as ResolutionDeps;
}

const ISBN = "9782344036952";
const bnfRecord = {
  title: "Astérix chez les Pictes",
  seriesName: "Astérix",
  issueNumber: "35",
  bnfSeriesId: null,
  authors: "Ferri, Conrad",
  publisher: "Albert René",
  pageCount: 48,
  publishedDate: "2025",
};

describe("resolveScannedCode avec deferCover — l'identité d'abord", () => {
  it("un livre BnF revient identifié, coverPending, SANS appeler Google Books ni les replis ; l'entrée est cachée sans image", async () => {
    const d = deps({ bnf: { resolveIsbn: vi.fn(async () => bnfRecord) } });
    const result = await resolveScannedCode(ISBN, d, null, { deferCover: true });
    expect(result).toMatchObject({ kind: "resolved", coverPending: true });
    if (result.kind === "resolved") expect(result.book).toMatchObject({ title: "Astérix chez les Pictes", coverUrl: null });
    expect(d.googleBooks.resolveIsbn).not.toHaveBeenCalled();
    expect(d.openLibrary.findCoverByIsbn).not.toHaveBeenCalled();
    expect(d.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: ISBN, coverUrl: null, source: "bnf" }));
  });

  it("sans deferCover, le comportement historique : la chaîne couverture tourne", async () => {
    const d = deps({ bnf: { resolveIsbn: vi.fn(async () => bnfRecord) } });
    const result = await resolveScannedCode(ISBN, d);
    expect(result).not.toHaveProperty("coverPending");
    expect(d.googleBooks.resolveIsbn).toHaveBeenCalled();
  });

  it("introuvable et différé : « not-found » tout de suite, cache négatif SANS image, replis non appelés", async () => {
    const d = deps();
    const result = await resolveScannedCode(ISBN, d, null, { deferCover: true });
    expect(result).toEqual({ kind: "not-found", coverUrl: null, coverPending: true });
    expect(d.cache.setMiss).toHaveBeenCalledWith(ISBN, null);
    expect(d.openLibrary.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("un miss frais SANS image, différé : coverPending pour que la seconde phase retente l'image (review #345)", async () => {
    const d = deps({ cache: { getMiss: vi.fn(async () => ({ lastCheckedAt: new Date().toISOString(), coverUrl: null })) } });
    const result = await resolveScannedCode(ISBN, d, null, { deferCover: true });
    expect(result).toEqual({ kind: "not-found", coverUrl: null, coverPending: true });
    expect(d.gcd.findIssuesByIsbn).not.toHaveBeenCalled();
  });

  it("un miss frais AVEC image : l'image tout de suite, rien à différer", async () => {
    const d = deps({
      cache: { getMiss: vi.fn(async () => ({ lastCheckedAt: new Date().toISOString(), coverUrl: "https://covers.openlibrary.org/b/id/3-L.jpg" })) },
    });
    const result = await resolveScannedCode(ISBN, d, null, { deferCover: true });
    expect(result).toEqual({ kind: "not-found", coverUrl: "https://covers.openlibrary.org/b/id/3-L.jpg" });
  });
});

describe("resolveDeferredCover — la seconde phase", () => {
  it("déroule la chaîne et pose l'image sur l'entrée cachée", async () => {
    const entry = { barcode: ISBN, title: "Astérix chez les Pictes", seriesName: "Astérix", issueNumber: "35", authors: null, publisher: null, pageCount: 48, coverUrl: null, source: "bnf" as const, sourceId: null };
    const d = deps({
      cache: { get: vi.fn(async () => entry) },
      openLibrary: { findCoverByIsbn: vi.fn(async () => "https://covers.openlibrary.org/b/id/1-L.jpg") },
    });
    expect((await resolveDeferredCover(ISBN, d)).coverUrl).toBe("https://covers.openlibrary.org/b/id/1-L.jpg");
    expect(d.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: ISBN, coverUrl: "https://covers.openlibrary.org/b/id/1-L.jpg" }));
  });

  it("rien trouvé sur verdict propre : l'entrée est tamponnée « vérifiée sans image » (#176)", async () => {
    const entry = { barcode: ISBN, title: "X", seriesName: null, issueNumber: null, authors: null, publisher: null, pageCount: null, coverUrl: null, source: "bnf" as const, sourceId: null };
    const d = deps({ cache: { get: vi.fn(async () => entry) } });
    expect(await resolveDeferredCover(ISBN, d)).toEqual({ coverUrl: null, publishedDate: null });
    expect(d.cache.stampCoverChecked).toHaveBeenCalledWith(ISBN);
    expect(d.cache.set).not.toHaveBeenCalled();
  });

  it("déjà comblée entre-temps : rend l'image du cache sans appel externe", async () => {
    const entry = { barcode: ISBN, title: "X", seriesName: null, issueNumber: null, authors: null, publisher: null, pageCount: null, coverUrl: "https://books.google.com/c.jpg", source: "bnf" as const, sourceId: null };
    const d = deps({ cache: { get: vi.fn(async () => entry) } });
    expect((await resolveDeferredCover(ISBN, d)).coverUrl).toBe("https://books.google.com/c.jpg");
    expect(d.googleBooks.resolveIsbn).not.toHaveBeenCalled();
  });

  it("introuvable en phase 1 : l'image de la saisie manuelle complète le cache négatif (#55)", async () => {
    const d = deps({
      cache: { getMiss: vi.fn(async () => ({ lastCheckedAt: new Date().toISOString(), coverUrl: null })) },
      openLibrary: { findCoverByIsbn: vi.fn(async () => "https://covers.openlibrary.org/b/id/2-L.jpg") },
    });
    expect(await resolveDeferredCover(ISBN, d)).toEqual({ coverUrl: "https://covers.openlibrary.org/b/id/2-L.jpg", publishedDate: null });
    expect(d.cache.setMiss).toHaveBeenCalledWith(ISBN, "https://covers.openlibrary.org/b/id/2-L.jpg");
  });

  it("un UPC n'est jamais différé : null, aucun appel", async () => {
    const d = deps();
    expect(await resolveDeferredCover("76194134174312311", d)).toEqual({ coverUrl: null, publishedDate: null });
    expect(d.cache.get).not.toHaveBeenCalled();
  });
});

describe("resolveDeferredCover — la date affinée au passage (#357)", () => {
  const bnfEntry = { barcode: ISBN, title: "X", seriesName: null, issueNumber: null, authors: null, publisher: null, pageCount: null, coverUrl: null, source: "bnf" as const, sourceId: null, publishedDate: "2025" };
  const googleRecord = (publishedDate: string | null, coverUrl: string | null) => ({
    title: "X", authors: null, publisher: null, pageCount: null, coverUrl, categories: null, volumeId: "v", publishedDate,
  });

  it("la fiche Google Books payée pour l'image précise l'année BnF — dans la réponse ET le cache", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2025-10-22", "https://books.google.com/c.jpg")) },
    });
    expect(await resolveDeferredCover(ISBN, d)).toEqual({ coverUrl: "https://books.google.com/c.jpg", publishedDate: "2025-10-22" });
    // L'image part dans l'upsert, la date à part, en compare-and-swap sur l'année lue (review #358).
    expect(d.cache.set).toHaveBeenCalledWith(expect.objectContaining({ coverUrl: "https://books.google.com/c.jpg", publishedDate: undefined }));
    expect(d.cache.setPublishedDate).toHaveBeenCalledWith(ISBN, "2025-10-22", "2025");
  });

  it("sans image mais avec une date plus fine : le cache prend la date EN COLONNE, et le tampon tombe quand même", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2025-10-22", null)) },
    });
    expect(await resolveDeferredCover(ISBN, d)).toEqual({ coverUrl: null, publishedDate: "2025-10-22" });
    // Jamais l'upsert de l'entrée lue avant les appels : il effacerait une couverture posée entre-temps (review #358).
    expect(d.cache.set).not.toHaveBeenCalled();
    expect(d.cache.setPublishedDate).toHaveBeenCalledWith(ISBN, "2025-10-22", "2025");
    expect(d.cache.stampCoverChecked).toHaveBeenCalledWith(ISBN);
  });

  it("une date Google d'une autre édition (années trop loin) ne remplace pas le dépôt légal", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2009-03-01", null)) },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025");
    expect(d.cache.set).not.toHaveBeenCalled();
    expect(d.cache.setPublishedDate).not.toHaveBeenCalled();
  });
});

describe("resolveDeferredCover — les sources ouvertes précisent au mois (#361)", () => {
  const bnfEntry = { barcode: ISBN, title: "X", seriesName: null, issueNumber: null, authors: null, publisher: null, pageCount: null, coverUrl: null, source: "bnf" as const, sourceId: null, publishedDate: "2025" };
  const googleYearOnly = { title: "X", authors: null, publisher: null, pageCount: null, coverUrl: null, categories: null, volumeId: "v", publishedDate: "2025" };

  it("Google ne donne que l'année : Inventaire précise — dans la réponse ET le cache ; OpenLibrary n'est pas appelé", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      googleBooks: { resolveIsbn: vi.fn(async () => googleYearOnly) },
      inventaire: { findPublishedDateByIsbn: vi.fn(async () => "2025-03-12") },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025-03-12");
    expect(d.cache.setPublishedDate).toHaveBeenCalledWith(ISBN, "2025-03-12", "2025");
    expect(d.openLibrary.findPublishedDateByIsbn).not.toHaveBeenCalled();
  });

  it("Inventaire muet : OpenLibrary prend le relais", async () => {
    const d = deps({ cache: { get: vi.fn(async () => bnfEntry) }, openLibrary: { findPublishedDateByIsbn: vi.fn(async () => "2025-09") } });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025-09");
  });

  it("une date d'une autre année (hors fenêtre) est écartée, la source suivante joue", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      inventaire: { findPublishedDateByIsbn: vi.fn(async () => "2013-07-03") },
      openLibrary: { findPublishedDateByIsbn: vi.fn(async () => "2025-11-05") },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025-11-05");
  });

  it("déjà au mois grâce à Google : aucune source ouverte interrogée", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      googleBooks: { resolveIsbn: vi.fn(async () => ({ ...googleYearOnly, publishedDate: "2025-10-22" })) },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025-10-22");
    expect(d.inventaire.findPublishedDateByIsbn).not.toHaveBeenCalled();
    expect(d.openLibrary.findPublishedDateByIsbn).not.toHaveBeenCalled();
  });

  it("une panne des sources de date ne rend pas le verdict couverture « dégradé » : le tampon tombe", async () => {
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      inventaire: { findPublishedDateByIsbn: vi.fn(async () => { throw new Error("HTTP 500"); }) },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025");
    expect(d.cache.stampCoverChecked).toHaveBeenCalledWith(ISBN);
  });
});

describe("resolveDeferredCover — la date ne coûte jamais le verdict couverture (review #362)", () => {
  const bnfEntry = { barcode: ISBN, title: "X", seriesName: null, issueNumber: null, authors: null, publisher: null, pageCount: null, coverUrl: null, source: "bnf" as const, sourceId: null, publishedDate: "2025" };
  afterEach(() => {
    vi.useRealTimers();
  });

  it("budget trop entamé pour un appel entier : aucune source de date, et le tampon « vérifiée sans image » tombe", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      // La chaîne couverture a mangé 4 s des 7 : il en reste 3, moins qu'un timeout (4 s).
      googleBooks: {
        resolveIsbn: vi.fn(async () => {
          vi.setSystemTime(Date.now() + 4_000);
          return null;
        }),
      },
    });
    expect((await resolveDeferredCover(ISBN, d)).publishedDate).toBe("2025");
    expect(d.inventaire.findPublishedDateByIsbn).not.toHaveBeenCalled();
    expect(d.openLibrary.findPublishedDateByIsbn).not.toHaveBeenCalled();
    expect(d.cache.stampCoverChecked).toHaveBeenCalledWith(ISBN);
  });

  it("une source de date lente qui passe le budget ne retire pas le tampon : le verdict est figé avant", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const d = deps({
      cache: { get: vi.fn(async () => bnfEntry) },
      inventaire: {
        findPublishedDateByIsbn: vi.fn(async () => {
          vi.setSystemTime(Date.now() + 8_000);
          return null;
        }),
      },
    });
    await resolveDeferredCover(ISBN, d);
    expect(d.cache.stampCoverChecked).toHaveBeenCalledWith(ISBN);
  });
});
