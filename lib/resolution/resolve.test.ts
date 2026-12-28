import { describe, expect, it, vi } from "vitest";
import type { GcdIssue, GcdSeries } from "./providers/gcd";
import { findReplacementCover, pickExactIssue, resolveGcdIssue, resolveGcdSeries, resolveScannedCode, type ResolutionDeps } from "./resolve";
import { ProviderUnavailableError } from "./types";

/**
 * La cascade testée avec des providers factices : chaque test décrit un
 * bouquin scanné et vérifie où la cascade s'arrête, ce qu'elle propose,
 * et ce qu'elle met (ou non) en cache.
 */

const gcdIssue = (overrides: Partial<GcdIssue> = {}): GcdIssue => ({
  gcdId: 1000,
  barcode: "76194134174312311",
  seriesId: 42,
  number: "123",
  pageCount: 32,
  isbn: null,
  title: null,
  onSaleDate: null,
  keyDate: null,
  ...overrides,
});

const gcdSeries = (overrides: Partial<GcdSeries> = {}): GcdSeries => ({
  id: 42,
  name: "Nightwing",
  format: null,
  publisher: "DC",
  languageId: 25, // anglais
  ...overrides,
});

/** Des dépendances où TOUT est muet — chaque test allume ce dont il a besoin. */
function fakeDeps(overrides: {
  gcd?: Partial<ResolutionDeps["gcd"]>;
  bnf?: Partial<ResolutionDeps["bnf"]>;
  googleBooks?: Partial<ResolutionDeps["googleBooks"]>;
  openLibrary?: Partial<ResolutionDeps["openLibrary"]>;
  inventaire?: Partial<ResolutionDeps["inventaire"]>;
  bnfCovers?: Partial<ResolutionDeps["bnfCovers"]>;
  epagine?: Partial<ResolutionDeps["epagine"]>;
  metron?: Partial<ResolutionDeps["metron"]>;
  comicVine?: Partial<ResolutionDeps["comicVine"]>;
  cache?: Partial<ResolutionDeps["cache"]>;
} = {}): ResolutionDeps {
  return {
    gcd: {
      findIssuesByBarcode: vi.fn(async () => []),
      findIssuesByIsbn: vi.fn(async () => []),
      findIssuesByPrefix: vi.fn(async () => []),
      getIssueByGcdId: vi.fn(async () => null),
      getSeriesByIds: vi.fn(async () => new Map<number, GcdSeries>()),
      findIssuesBySeries: vi.fn(async () => []),
      ...overrides.gcd,
    },
    bnf: { resolveIsbn: vi.fn(async () => null), searchSeriesFloors: vi.fn(async () => new Map()), searchBooksByTitle: vi.fn(async () => []), ...overrides.bnf },
    googleBooks: { isEnabled: () => true, resolveIsbn: vi.fn(async () => null), searchBooks: vi.fn(async () => []), ...overrides.googleBooks },
    openLibrary: {
      findCoverByIsbn: vi.fn(async () => null),
      searchEditionCovers: vi.fn(async () => []),
      findPublishedDateByIsbn: vi.fn(async () => null),
      searchBooks: vi.fn(async () => []),
      ...overrides.openLibrary,
    },
    inventaire: { findCoverByIsbn: vi.fn(async () => null), findPublishedDateByIsbn: vi.fn(async () => null), ...overrides.inventaire },
    bnfCovers: { findCoverByIsbn: vi.fn(async () => null), ...overrides.bnfCovers },
    epagine: { findCoverByIsbn: vi.fn(async () => null), ...overrides.epagine },
    metron: {
      findIssueByGcdId: vi.fn(async () => null),
      findIssueByUpc: vi.fn(async () => null),
      findIssueById: vi.fn(async () => null),
      ...overrides.metron,
    },
    comicVine: { isEnabled: () => true, findIssueCovers: vi.fn(async () => []), ...overrides.comicVine },
    cache: {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
      stampCoverChecked: vi.fn(async () => {}),
      setPublishedDate: vi.fn(async () => {}),
      getMiss: vi.fn(async () => null),
      setMiss: vi.fn(async () => {}),
      ...overrides.cache,
    },
  };
}

describe("la cascade ISBN (GCD → BnF → Google Books)", () => {
  it("un manga VF chez GCD (série française, éditeur Kurokawa) est proposé manga, pas bd — vécu sur « Ippo »", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9782351422328", barcode: null, title: "Ippo" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "Ippo", publisher: "Kurokawa", languageId: 34 })]])),
      },
    });
    const result = await resolveScannedCode("9782351422328", deps);
    expect(result).toMatchObject({ kind: "resolved", book: { source: "gcd", suggestedCategory: "manga" } });
  });

  it("une série française chez Glénat reste bd : l'éditeur ne gagne que s'il ne publie que du manga (review #302)", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9782344049655", barcode: null, title: "L'abîme" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "Bergères guerrières", publisher: "Glénat", languageId: 34 })]])),
      },
    });
    const result = await resolveScannedCode("9782344049655", deps);
    expect(result).toMatchObject({ kind: "resolved", book: { source: "gcd", suggestedCategory: "bd" } });
  });

  it("une BD franco-belge se résout en base, catégorie bd — et le balayage couverture PROPRE mais vide est tamponné (#176)", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9782203001114", barcode: null, title: "Tintin et les Picaros" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "Les Aventures de Tintin", publisher: "Casterman", languageId: 34 })]])),
      },
    });
    const result = await resolveScannedCode("9782203001114", deps);

    // Avant #176 : jamais cachée (« un raté transitoire ne doit pas figer »).
    // Désormais : un verdict PROPRE « pas de couverture » se mémorise avec
    // cover_checked_at — le rescan ne re-paie la chaîne qu'à l'expiration.
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ source: "gcd", coverUrl: null, coverCheckedAt: expect.any(String) }),
    );
    expect(result).toMatchObject({
      kind: "resolved",
      // La série GCD voyage comme identifiant stable (#290) — jusque dans le cache.
      book: { suggestedCategory: "bd", source: "gcd", seriesName: "Les Aventures de Tintin", seriesRef: { source: "gcd", id: "42" } },
    });
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ seriesRef: { source: "gcd", id: "42" } }));
  });

  it("un TPB VO trouvé par ISBN est proposé comics, et Metron peut le requalifier omnibus", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781302915704", gcdId: 7 })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "House of X", publisher: "Marvel" })]])),
      },
      metron: {
        findIssueByGcdId: vi.fn(async () => ({
          metronId: 99,
          storeDate: null,
          coverDate: null,
          issueName: null,
          seriesName: "House of X",
          number: "1",
          coverUrl: "https://static.metron.cloud/cover.jpg",
          seriesType: "Omnibus",
          mainCoverUrl: null,
          variants: [],
          matchedVariantUpc: null,
          publisher: "Marvel",
          pageCount: 1096,
        })),
      },
    });
    const result = await resolveScannedCode("9781302915704", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: { suggestedCategory: "omnibus", coverUrl: "https://static.metron.cloud/cover.jpg" },
    });
    // L'enrichissement Metron a coûté du réseau : il part dans barcode_cache
    // sous la source gcd — le rescan ne repaiera pas ces appels (specs §8).
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ barcode: "9781302915704", source: "gcd", coverUrl: "https://static.metron.cloud/cover.jpg" }),
    );
  });

  it("le marqueur GCD « [nn] » (sans numéro, #58) devient une absence à la résolution", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781779527189", barcode: null, number: "[nn]" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "Supergirl: Woman of Tomorrow" })]])),
      },
    });
    const result = await resolveScannedCode("9781779527189", deps);

    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.issueNumber).toBeNull();
    expect(result.book.seriesName).toBe("Supergirl: Woman of Tomorrow");
  });

  it("la clé de cache d'un ISBN est l'EAN-13 : le supplément prix ne crée pas de seconde entrée", async () => {
    const deps = fakeDeps({
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "The Martian",
          authors: "Andy Weir",
          publisher: "Crown",
          pageCount: 369,
          coverUrl: null,
          categories: ["Fiction"],
          volumeId: "martian",
          publishedDate: null,
        })),
      },
    });
    // Scanné AVEC le supplément prix (18 chiffres) : lecture ET écriture du
    // cache se font sur l'EAN-13 seul — le prix est jeté (specs §5.1).
    const result = await resolveScannedCode("978080413902151095", deps);

    expect(result).toMatchObject({ kind: "resolved", book: { source: "google_books" } });
    expect(deps.cache.get).toHaveBeenCalledWith("9780804139021");
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "9780804139021" }));
  });

  it("un manga VF absent de GCD est identifié par la BnF, habillé par Google Books, et mis en cache", async () => {
    const deps = fakeDeps({
      bnf: {
        resolveIsbn: vi.fn(async () => ({
          title: "Père & fils. 4",
          seriesName: "Père & fils",
          issueNumber: "4",
          bnfSeriesId: "12345678",
          publishedDate: null,
          authors: "Tagawa, Mi",
          publisher: "Ki-oon",
          pageCount: 206,
        })),
      },
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "Père et fils",
          authors: "Mi Tagawa",
          publisher: "Ki-oon",
          pageCount: 206,
          coverUrl: "https://books.google.com/cover.jpg",
          categories: null,
          volumeId: "abc",
          publishedDate: null,
        })),
      },
    });
    const result = await resolveScannedCode("9791032700327", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: {
        source: "bnf",
        suggestedCategory: "manga", // l'éditeur Ki-oon (specs §5.5)
        coverUrl: "https://books.google.com/cover.jpg", // la BnF n'illustre pas
        seriesRef: { source: "bnf", id: "12345678" }, // la notice de série BnF (#290)
      },
    });
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ barcode: "9791032700327", source: "bnf", seriesRef: { source: "bnf", id: "12345678" } }),
    );
  });

  it("Google Books sans image : OpenLibrary comble, dans l'ordre, et le résultat part en cache", async () => {
    // Le cas VF courant (mesuré §5.4) : la fiche existe, l'imageLinks manque.
    const deps = fakeDeps({
      bnf: {
        resolveIsbn: vi.fn(async () => ({
          title: "Radiant T1",
          seriesName: "Radiant",
          issueNumber: "1",
          bnfSeriesId: null,
          publishedDate: null,
          authors: "Tony Valente",
          publisher: "Ankama",
          pageCount: 176,
        })),
      },
      openLibrary: { findCoverByIsbn: vi.fn(async () => "https://covers.openlibrary.org/b/isbn/9791033500063-L.jpg") },
      inventaire: { findCoverByIsbn: vi.fn(async () => "https://inventaire.io/img/entities/abc") },
    });
    const result = await resolveScannedCode("9791033500063", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://covers.openlibrary.org/b/isbn/9791033500063-L.jpg");
    // OpenLibrary a répondu : Inventaire n'est JAMAIS appelé (pas d'appel inutile).
    expect(deps.inventaire.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ coverUrl: "https://covers.openlibrary.org/b/isbn/9791033500063-L.jpg" }),
    );
  });

  it("OpenLibrary muet : Inventaire prend le relais, et les crans suivants ne sont pas appelés", async () => {
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => ({ title: "Un roman", seriesName: null, issueNumber: null, bnfSeriesId: null, authors: null, publisher: null, pageCount: null, publishedDate: null })) },
      inventaire: { findCoverByIsbn: vi.fn(async () => "https://inventaire.io/img/entities/def") },
    });
    const result = await resolveScannedCode("9782070360024", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://inventaire.io/img/entities/def");
    expect(deps.bnfCovers.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.epagine.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("le trou VF type Urban Comics : tout est muet jusqu'à epagine, dernier repli avant la photo", async () => {
    // Le cas mesuré du 19/07/2026 (Batman : La Cour des Hiboux, 9791026820963) :
    // fiche Google Books sans image, ISBN inconnu d'OpenLibrary, d'Inventaire
    // et du Service Couvertures BnF — seul le CDN des libraires l'a.
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => ({ title: "Batman", seriesName: null, issueNumber: null, bnfSeriesId: null, authors: "Scott Snyder", publisher: "Urban comics", pageCount: 176, publishedDate: null })) },
      epagine: { findCoverByIsbn: vi.fn(async () => "https://images.epagine.fr/963/9791026820963_1_75.jpg") },
    });
    const result = await resolveScannedCode("9791026820963", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://images.epagine.fr/963/9791026820963_1_75.jpg");
    // L'ordre est respecté : epagine n'est sollicité qu'après les trois crans ouverts.
    expect(deps.openLibrary.findCoverByIsbn).toHaveBeenCalled();
    expect(deps.inventaire.findCoverByIsbn).toHaveBeenCalled();
    expect(deps.bnfCovers.findCoverByIsbn).toHaveBeenCalled();
  });

  it("BnF Couvertures comble avant epagine quand il a l'image", async () => {
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => ({ title: "Un roman", seriesName: null, issueNumber: null, bnfSeriesId: null, authors: null, publisher: null, pageCount: null, publishedDate: null })) },
      bnfCovers: {
        findCoverByIsbn: vi.fn(
          async () =>
            "https://openapi.bnf.fr/couverture/image/image/recupererImage?ISBN=9782226250223&couverture=1&taille=originale",
        ),
      },
    });
    const result = await resolveScannedCode("9782226250223", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toContain("openapi.bnf.fr");
    expect(deps.epagine.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("Google Books a l'image : aucun repli appelé (zéro coût sur le chemin heureux)", async () => {
    const deps = fakeDeps({
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "Dune",
          authors: null,
          publisher: null,
          pageCount: null,
          coverUrl: "https://books.google.com/dune.jpg",
          categories: null,
          volumeId: "vol-1",
          publishedDate: null,
        })),
      },
    });
    const result = await resolveScannedCode("9780441013593", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://books.google.com/dune.jpg");
    expect(deps.openLibrary.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.inventaire.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.bnfCovers.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.epagine.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("un TPB VO que Metron n'illustre pas retombe sur la chaîne ISBN", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781302915704", barcode: null, seriesId: 42 })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      openLibrary: { findCoverByIsbn: vi.fn(async () => "https://covers.openlibrary.org/b/isbn/9781302915704-L.jpg") },
    });
    const result = await resolveScannedCode("9781302915704", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://covers.openlibrary.org/b/isbn/9781302915704-L.jpg");
  });

  it("un roman étranger tombe jusqu'à Google Books", async () => {
    const deps = fakeDeps({
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "The Martian",
          authors: "Andy Weir",
          publisher: "Crown",
          pageCount: 369,
          coverUrl: null,
          categories: ["Fiction"],
          volumeId: "martian",
          publishedDate: null,
        })),
      },
    });
    const result = await resolveScannedCode("9780804139021", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: { source: "google_books", suggestedCategory: "roman" },
    });
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ source: "google_books" }));
  });

  it("toutes les sources muettes → not-found (l'UI enchaîne sur la saisie manuelle)", async () => {
    expect(await resolveScannedCode("9799999999990", fakeDeps())).toEqual({ kind: "not-found", coverUrl: null });
  });

  it("identification ratée partout mais couverture chez les libraires : not-found AVEC l'image (#55)", async () => {
    // Le cas mesuré du 19/07/2026 : HEROICS (Northstar Comics, auto-édité,
    // 9782955689851) — inconnu de GCD, de la BnF et de Google Books, mais
    // epagine a la couverture. Elle pré-remplit la saisie manuelle.
    const deps = fakeDeps({
      epagine: { findCoverByIsbn: vi.fn(async () => "https://images.epagine.fr/851/9782955689851_1_75.jpg") },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toEqual({ kind: "not-found", coverUrl: "https://images.epagine.fr/851/9782955689851_1_75.jpg" });
  });

  it("budget global épuisé : on n'essaie plus les providers restants, on rend not-found", async () => {
    vi.useFakeTimers();
    try {
      const deps = fakeDeps({
        // La BnF « prend » 11 s (on avance l'horloge) : le budget de la
        // cascade est dépassé — Google Books ne doit plus être tenté.
        bnf: {
          resolveIsbn: vi.fn(async () => {
            vi.advanceTimersByTime(11_000);
            return null;
          }),
        },
        googleBooks: { resolveIsbn: vi.fn(async () => null) },
      });
      const result = await resolveScannedCode("9780804139021", deps);

      // Budget dépassé : la chaîne couverture du not-found (#55) rend null
      // immédiatement, elle aussi — aucun provider couverture n'est tenté.
      expect(result).toEqual({ kind: "not-found", coverUrl: null });
      expect(deps.bnf.resolveIsbn).toHaveBeenCalled();
      expect(deps.googleBooks.resolveIsbn).not.toHaveBeenCalled();
      expect(deps.openLibrary.findCoverByIsbn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("une source qui JETTE ne casse rien : on descend d'un cran (dégradation douce, §8)", async () => {
    const deps = fakeDeps({
      gcd: { findIssuesByIsbn: vi.fn(async () => Promise.reject(new Error("base indisponible"))) },
      bnf: { resolveIsbn: vi.fn(async () => Promise.reject(new Error("BnF en rade"))) },
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "Filet",
          authors: null,
          publisher: null,
          pageCount: null,
          coverUrl: null,
          categories: ["Fiction"],
          volumeId: "safety-net",
          publishedDate: null,
        })),
      },
    });
    const result = await resolveScannedCode("9782000000006", deps);
    expect(result).toMatchObject({ kind: "resolved", book: { source: "google_books" } });
  });
});

describe("la cascade UPC (GCD exact → préfixe → Metron)", () => {
  it("un code complet résout l'issue exacte, zéro question, avec la couverture Metron", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [gcdIssue()]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: {
        findIssueByGcdId: vi.fn(async () => ({
          metronId: 5,
          storeDate: null,
          coverDate: null,
          issueName: "Nightwing (2016) #123",
          seriesName: "Nightwing",
          number: "123",
          coverUrl: "https://static.metron.cloud/nightwing.jpg",
          seriesType: "Single Issue",
          mainCoverUrl: null,
          variants: [],
          matchedVariantUpc: null,
          publisher: "DC",
          pageCount: 32,
        })),
      },
    });
    const result = await resolveScannedCode("76194134174312311", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: { suggestedCategory: "issue", source: "gcd", coverUrl: "https://static.metron.cloud/nightwing.jpg" },
    });
    // L'enrichissement Metron est caché sous le code BRUT : sur un UPC, le
    // supplément est signifiant (numéro, couverture, tirage — specs §5.1).
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "76194134174312311", source: "gcd" }));
  });

  it("un préfixe net rend « quel numéro ? » : les issues de la série, triées", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByPrefix: vi.fn(async () => [
          gcdIssue({ gcdId: 3, number: "125" }),
          gcdIssue({ gcdId: 1, number: "123" }),
          gcdIssue({ gcdId: 2, number: "124" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result).toMatchObject({ kind: "pick-issue", seriesName: "Nightwing" });
    if (result.kind === "pick-issue") {
      expect(result.issues.map((issue) => issue.number)).toEqual(["123", "124", "125"]);
    }
  });

  it("les variantes de couverture sont dédupliquées : un numéro = une ligne, la principale gagne", async () => {
    // Le cas vécu (Alias: Red Band) : GCD indexe chaque variante comme une
    // ligne — sans déduplication, « quel numéro ? » affichait six fois le #1.
    const deps = fakeDeps({
      gcd: {
        findIssuesByPrefix: vi.fn(async () => [
          gcdIssue({ gcdId: 11, number: "1", barcode: "76194134174300121" }), // variante (cover 2)
          gcdIssue({ gcdId: 10, number: "1", barcode: "76194134174300111" }), // principale
          gcdIssue({ gcdId: 12, number: "1", barcode: "76194134174300131" }), // variante (cover 3)
          gcdIssue({ gcdId: 20, number: "2", barcode: "76194134174300211" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result.kind).toBe("pick-issue");
    if (result.kind === "pick-issue") {
      expect(result.issues.map((issue) => issue.number)).toEqual(["1", "2"]);
      // Le représentant du #1 est la couverture principale (…00111) : gcd_id 10.
      expect(result.issues[0].gcdId).toBe(10);
    }
  });

  it("un préfixe partagé rend la liste courte des séries possibles", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByPrefix: vi.fn(async () => [
          gcdIssue({ gcdId: 1, seriesId: 42 }),
          gcdIssue({ gcdId: 2, seriesId: 43 }),
        ]),
        getSeriesByIds: vi.fn(
          async () =>
            new Map([
              [42, gcdSeries()],
              [43, gcdSeries({ id: 43, name: "Rick and Morty Presents" })],
            ]),
        ),
      },
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result.kind).toBe("pick-series");
    if (result.kind === "pick-series") {
      expect(result.candidates).toHaveLength(2);
      // Chaque candidate embarque ses issues : le second tap n'appelle personne.
      expect(result.candidates[0].issues).toHaveLength(1);
    }
  });

  it("un code COMPLET absent de GCD va chez Metron AVANT les listes par préfixe", async () => {
    // Le cas vécu (It's In Your Skin #1) : GCD n'a pas le code exact mais
    // connaît le préfixe — partagé par d'autres séries qui n'ont pas ce numéro.
    // Metron, lui, a le code complet : c'est lui qui doit répondre.
    const deps = fakeDeps({
      gcd: {
        findIssuesByPrefix: vi.fn(async () => [gcdIssue({ gcdId: 500, number: "43" }), gcdIssue({ gcdId: 501, number: "44", seriesId: 43 })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: {
        findIssueByUpc: vi.fn(async () => ({
          metronId: 321,
          storeDate: null,
          coverDate: null,
          issueName: "It's In Your Skin (2025) #1",
          seriesName: "It's In Your Skin",
          number: "1",
          coverUrl: "https://static.metron.cloud/skin1.jpg",
          seriesType: "Limited Series",
          mainCoverUrl: null,
          variants: [],
          matchedVariantUpc: null,
          publisher: "Mad Cave",
          pageCount: 28,
        })),
      },
    });
    const result = await resolveScannedCode("70985304605900111", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: { source: "metron", issueNumber: "1", suggestedCategory: "issue" },
    });
    // Le préfixe n'a même pas été consulté : le code complet prime.
    expect(deps.gcd.findIssuesByPrefix).not.toHaveBeenCalled();
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ source: "metron" }));
  });

  it("une nouveauté absente du dump est identifiée par Metron et mise en cache pour toujours", async () => {
    const deps = fakeDeps({
      metron: {
        findIssueByUpc: vi.fn(async () => ({
          metronId: 77,
          storeDate: null,
          coverDate: null,
          issueName: "Absolute Batman (2024) #1",
          seriesName: "Absolute Batman",
          number: "1",
          coverUrl: "https://static.metron.cloud/ab1.jpg",
          seriesType: "Single Issue",
          mainCoverUrl: null,
          variants: [],
          matchedVariantUpc: null,
          publisher: "DC",
          pageCount: 48,
        })),
      },
    });
    const result = await resolveScannedCode("76194138800000111", deps);

    expect(result).toMatchObject({ kind: "resolved", book: { source: "metron", suggestedCategory: "issue" } });
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ source: "metron" }));
  });

  it("une entrée ISBN cachée SANS couverture retente la chaîne et répare l'entrée", async () => {
    // Le cas Batman (9791026820963) : identifié par la BnF avant l'arrivée des
    // crans BnF Couvertures/epagine, donc figé en cache sans image. Le rescan
    // doit récupérer la couverture ET la persister.
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9791026820963",
          title: "Batman",
          seriesName: null,
          issueNumber: null,
          authors: "Scott Snyder",
          publisher: "Urban comics",
          pageCount: 176,
          coverUrl: null,
          source: "bnf" as const,
          sourceId: "9791026820963",
        })),
      },
      epagine: { findCoverByIsbn: vi.fn(async () => "https://images.epagine.fr/963/9791026820963_1_75.jpg") },
    });
    const result = await resolveScannedCode("9791026820963", deps);

    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://images.epagine.fr/963/9791026820963_1_75.jpg");
    // L'entrée est réparée, même source, la couverture en plus.
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ barcode: "9791026820963", source: "bnf", coverUrl: "https://images.epagine.fr/963/9791026820963_1_75.jpg" }),
    );
    // L'identification n'est PAS repayée : seuls les crans couverture tournent.
    expect(deps.bnf.resolveIsbn).not.toHaveBeenCalled();
    expect(deps.gcd.findIssuesByIsbn).not.toHaveBeenCalled();
  });

  it("le retenter d'une entrée sans couverture qui ne rapporte rien ne réécrit pas le cache", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9791026820963",
          title: "Batman",
          seriesName: null,
          issueNumber: null,
          authors: null,
          publisher: "Urban comics",
          pageCount: 176,
          coverUrl: null,
          source: "bnf" as const,
          sourceId: "9791026820963",
        })),
      },
    });
    const result = await resolveScannedCode("9791026820963", deps);

    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBeNull();
    expect(deps.cache.set).not.toHaveBeenCalled();
  });

  it("une entrée ISBN cachée AVEC couverture ne retente rien (zéro coût au rescan)", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9780804139021",
          title: "The Martian",
          seriesName: null,
          issueNumber: null,
          authors: "Andy Weir",
          publisher: "Crown",
          pageCount: 369,
          coverUrl: "https://books.google.com/martian.jpg",
          source: "google_books" as const,
          sourceId: "martian",
        })),
      },
    });
    const result = await resolveScannedCode("9780804139021", deps);

    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.coverUrl).toBe("https://books.google.com/martian.jpg");
    expect(deps.googleBooks.resolveIsbn).not.toHaveBeenCalled();
    expect(deps.epagine.findCoverByIsbn).not.toHaveBeenCalled();
    expect(deps.cache.set).not.toHaveBeenCalled();
  });

  it("une saisie manuelle cachée (#55) se résout comme n'importe quelle entrée : zéro question au rescan", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9782955689851",
          title: "HEROICS – Season 1: Fathers",
          seriesName: "HEROICS",
          issueNumber: "1",
          authors: "Maxime Garbarini",
          publisher: "Northstar Comics",
          pageCount: null,
          coverUrl: "https://images.epagine.fr/851/9782955689851_1_75.jpg",
          source: "manual" as const,
          sourceId: null,
        })),
      },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toMatchObject({
      kind: "resolved",
      book: { source: "manual", title: "HEROICS – Season 1: Fathers", coverUrl: "https://images.epagine.fr/851/9782955689851_1_75.jpg" },
    });
    // Entrée complète (couverture incluse) : aucune source n'est re-payée.
    expect(deps.gcd.findIssuesByIsbn).not.toHaveBeenCalled();
    expect(deps.bnf.resolveIsbn).not.toHaveBeenCalled();
  });

  it("le cache court-circuite tout : aucun provider appelé au deuxième scan", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "76194134174312311",
          title: "Nightwing (2016) #123",
          seriesName: "Nightwing",
          issueNumber: "123",
          authors: null,
          publisher: "DC",
          pageCount: 32,
          coverUrl: "https://static.metron.cloud/nightwing.jpg",
          source: "metron" as const,
          sourceId: "5",
        })),
      },
    });
    const result = await resolveScannedCode("76194134174312311", deps);

    expect(result).toMatchObject({ kind: "resolved", book: { source: "metron" } });
    expect(deps.gcd.findIssuesByBarcode).not.toHaveBeenCalled();
    expect(deps.metron.findIssueByUpc).not.toHaveBeenCalled();
  });
});

describe("la re-résolution de couverture pour la réparation des liens cassés (#53)", () => {
  it("un ISBN repasse par Google Books puis les replis, dans l'ordre", async () => {
    const deps = fakeDeps({
      inventaire: { findCoverByIsbn: vi.fn(async () => "https://inventaire.io/img/entities/abc") },
    });
    const cover = await findReplacementCover({ barcodeType: "isbn", isbn: "9791026820963", barcode: null }, deps);

    expect(cover).toBe("https://inventaire.io/img/entities/abc");
    expect(deps.googleBooks.resolveIsbn).toHaveBeenCalledWith("9791026820963");
    expect(deps.openLibrary.findCoverByIsbn).toHaveBeenCalled();
  });

  it("un UPC repasse par Metron (la source des couvertures VO)", async () => {
    const deps = fakeDeps({
      metron: {
        findIssueByUpc: vi.fn(async () => ({
          metronId: 99,
          storeDate: null,
          coverDate: null,
          issueName: null,
          seriesName: "Nightwing",
          number: "123",
          coverUrl: "https://static.metron.cloud/nightwing.jpg",
          seriesType: null,
          mainCoverUrl: null,
          variants: [],
          matchedVariantUpc: null,
          publisher: "DC",
          pageCount: 32,
        })),
      },
    });
    const cover = await findReplacementCover({ barcodeType: "upc", isbn: null, barcode: "76194134174312311" }, deps);

    expect(cover).toBe("https://static.metron.cloud/nightwing.jpg");
  });

  it("toutes les sources muettes, ou un livre sans code : null — la décision tranchera (garder ou vider)", async () => {
    expect(await findReplacementCover({ barcodeType: "isbn", isbn: "9799999999990", barcode: null }, fakeDeps())).toBeNull();
    expect(await findReplacementCover({ barcodeType: "isbn", isbn: null, barcode: null }, fakeDeps())).toBeNull();
  });

  it("une source qui jette n'empêche pas les replis suivants (mêmes amortisseurs que la cascade)", async () => {
    const deps = fakeDeps({
      googleBooks: { resolveIsbn: vi.fn(async () => Promise.reject(new Error("GB en rade"))) },
      epagine: { findCoverByIsbn: vi.fn(async () => "https://images.epagine.fr/963/9791026820963_1_75.jpg") },
    });
    const cover = await findReplacementCover({ barcodeType: "isbn", isbn: "9791026820963", barcode: null }, deps);

    expect(cover).toBe("https://images.epagine.fr/963/9791026820963_1_75.jpg");
  });
});

/**
 * Le cache négatif et la santé de la cascade (#175/#176) : un « introuvable »
 * ne coûte plus la chaîne complète à chaque scan — mais SEULEMENT sur un
 * verdict propre. Panne ≠ absence : une source indisponible (quota global
 * épuisé, 429, timeout) interdit toute écriture négative.
 */
describe("le cache négatif (#176) et la santé de la cascade (#175)", () => {
  const freshTimestamp = () => new Date(Date.now() - 60_000).toISOString();
  const staleTimestamp = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

  it("un introuvable PROPRE écrit le cache négatif, avec l'image des libraires", async () => {
    const deps = fakeDeps({
      epagine: { findCoverByIsbn: vi.fn(async () => "https://images.epagine.fr/851/9782955689851_1_75.jpg") },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toEqual({ kind: "not-found", coverUrl: "https://images.epagine.fr/851/9782955689851_1_75.jpg" });
    expect(deps.cache.setMiss).toHaveBeenCalledWith("9782955689851", "https://images.epagine.fr/851/9782955689851_1_75.jpg");
  });

  it("une source INDISPONIBLE (quota/429) n'écrit JAMAIS le cache négatif", async () => {
    const deps = fakeDeps({
      googleBooks: {
        resolveIsbn: vi.fn(async () => {
          throw new ProviderUnavailableError("Google Books", "quota global quotidien épuisé");
        }),
      },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toMatchObject({ kind: "not-found" });
    expect(deps.cache.setMiss).not.toHaveBeenCalled();
  });

  it("une source qui JETTE (timeout, panne) n'écrit pas non plus — erreur ≠ absence", async () => {
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => Promise.reject(new Error("BnF en rade"))) },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toMatchObject({ kind: "not-found" });
    expect(deps.cache.setMiss).not.toHaveBeenCalled();
  });

  it("un échec de la requête GCD dégrade aussi : la base est l'identifiant principal", async () => {
    const deps = fakeDeps({
      gcd: { findIssuesByIsbn: vi.fn(async () => Promise.reject(new Error("base indisponible"))) },
    });
    await resolveScannedCode("9782955689851", deps);

    expect(deps.cache.setMiss).not.toHaveBeenCalled();
  });

  it("un introuvable RÉCENT court-circuite tout : zéro provider appelé, l'image mémorisée ressort (#55)", async () => {
    const deps = fakeDeps({
      cache: {
        getMiss: vi.fn(async () => ({ coverUrl: "https://images.epagine.fr/851/x.jpg", lastCheckedAt: freshTimestamp() })),
      },
    });
    const result = await resolveScannedCode("9782955689851", deps);

    expect(result).toEqual({ kind: "not-found", coverUrl: "https://images.epagine.fr/851/x.jpg" });
    expect(deps.gcd.findIssuesByIsbn).not.toHaveBeenCalled();
    expect(deps.bnf.resolveIsbn).not.toHaveBeenCalled();
    expect(deps.googleBooks.resolveIsbn).not.toHaveBeenCalled();
    expect(deps.epagine.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("un introuvable PÉRIMÉ (> 7 j) retente la cascade complète", async () => {
    const deps = fakeDeps({
      cache: { getMiss: vi.fn(async () => ({ coverUrl: null, lastCheckedAt: staleTimestamp(8) })) },
    });
    await resolveScannedCode("9782955689851", deps);

    expect(deps.gcd.findIssuesByIsbn).toHaveBeenCalled();
    expect(deps.bnf.resolveIsbn).toHaveBeenCalled();
  });

  it("une entrée cachée sans couverture, tamponnée récemment, ne retente RIEN (zéro coût au rescan)", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9791026820963",
          title: "Batman",
          seriesName: null,
          issueNumber: null,
          authors: null,
          publisher: "Urban comics",
          pageCount: 176,
          coverUrl: null,
          source: "bnf" as const,
          sourceId: "9791026820963",
          coverCheckedAt: freshTimestamp(),
        })),
      },
    });
    const result = await resolveScannedCode("9791026820963", deps);

    expect(result).toMatchObject({ kind: "resolved", book: { coverUrl: null } });
    expect(deps.googleBooks.resolveIsbn).not.toHaveBeenCalled();
    expect(deps.openLibrary.findCoverByIsbn).not.toHaveBeenCalled();
  });

  it("le retenter PROPRE qui ne rapporte rien tamponne l'entrée ; dégradé, il ne tamponne pas", async () => {
    const cachedEntry = {
      barcode: "9791026820963",
      title: "Batman",
      seriesName: null,
      issueNumber: null,
      authors: null,
      publisher: "Urban comics",
      pageCount: 176,
      coverUrl: null,
      source: "bnf" as const,
      sourceId: "9791026820963",
      coverCheckedAt: staleTimestamp(31),
    };
    // Balayage propre : tampon posé.
    const clean = fakeDeps({ cache: { get: vi.fn(async () => cachedEntry) } });
    await resolveScannedCode("9791026820963", clean);
    expect(clean.cache.stampCoverChecked).toHaveBeenCalledWith("9791026820963");

    // Balayage dégradé (quota épuisé) : pas de tampon, on retentera.
    const degraded = fakeDeps({
      cache: { get: vi.fn(async () => cachedEntry) },
      googleBooks: {
        resolveIsbn: vi.fn(async () => {
          throw new ProviderUnavailableError("Google Books", "quota global quotidien épuisé");
        }),
      },
    });
    await resolveScannedCode("9791026820963", degraded);
    expect(degraded.cache.stampCoverChecked).not.toHaveBeenCalled();
  });

  it("un UPC introuvable propre écrit le cache négatif ; un récent court-circuite Metron", async () => {
    const clean = fakeDeps();
    await resolveScannedCode("761941341743", clean);
    expect(clean.cache.setMiss).toHaveBeenCalledWith("761941341743", null);

    const shortCircuit = fakeDeps({
      cache: { getMiss: vi.fn(async () => ({ coverUrl: null, lastCheckedAt: freshTimestamp() })) },
    });
    const result = await resolveScannedCode("761941341743", shortCircuit);
    expect(result).toEqual({ kind: "not-found", coverUrl: null });
    expect(shortCircuit.gcd.findIssuesByBarcode).not.toHaveBeenCalled();
    expect(shortCircuit.metron.findIssueByUpc).not.toHaveBeenCalled();
  });

  it("un UPC dont Metron est indisponible n'écrit pas de cache négatif", async () => {
    const deps = fakeDeps({
      metron: {
        findIssueByUpc: vi.fn(async () => {
          throw new ProviderUnavailableError("Metron", "quota global (req/min) épuisé");
        }),
      },
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result).toEqual({ kind: "not-found", coverUrl: null });
    expect(deps.cache.setMiss).not.toHaveBeenCalled();
  });
});

/**
 * Les variantes (#276) : le code scanné voyage jusqu'à Metron pour que la
 * couverture posée soit celle de l'exemplaire tenu — sans appel de plus.
 */
describe("la variante scannée (#276)", () => {
  it("une VARIANTE scannée pose la couverture de la variante, pas la principale", async () => {
    const findIssueByGcdId = vi.fn(async () => ({
      metronId: 5,
      storeDate: null,
      coverDate: null,
      issueName: "Nightwing (2016) #123",
      seriesName: "Nightwing",
      number: "123",
      coverUrl: "https://static.metron.cloud/media/variants/b.jpg",
      mainCoverUrl: "https://static.metron.cloud/media/issue/a.jpg",
      variants: [{ name: "Cover B", upc: "76194134174312321", coverUrl: "https://static.metron.cloud/media/variants/b.jpg" }],
      matchedVariantUpc: "76194134174312321",
      seriesType: "Single Issue",
      publisher: "DC",
      pageCount: 32,
    }));
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [gcdIssue({ gcdId: 1001, barcode: "76194134174312321" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: { findIssueByGcdId },
    });
    const result = await resolveScannedCode("76194134174312321", deps);

    // Le code scanné est passé à Metron, qui choisit la variante.
    expect(findIssueByGcdId).toHaveBeenCalledWith(1001, "76194134174312321");
    expect(result.kind).toBe("resolved");
    if (result.kind === "resolved") {
      expect(result.book.coverUrl).toBe("https://static.metron.cloud/media/variants/b.jpg");
    }
  });
});

/**
 * Les autres éditions (#277) sont PROPOSÉES, jamais imposées : ni la cascade
 * ni la réparation ne cherchent une édition sœur — un roman change souvent de
 * couverture entre éditions, poser celle d'une autre serait un mensonge muet.
 */
describe("les autres éditions ne sont jamais posées toutes seules (#277)", () => {
  it("la cascade et findReplacementCover n'appellent jamais searchEditionCovers", async () => {
    const searchEditionCovers = vi.fn(async () => []);
    const deps = fakeDeps({ openLibrary: { findCoverByIsbn: vi.fn(async () => null), searchEditionCovers } });
    await resolveScannedCode("9782723488525", deps);
    await findReplacementCover({ barcodeType: "isbn", isbn: "9782723488525", barcode: "9782723488525" }, deps);
    expect(searchEditionCovers).not.toHaveBeenCalled();
  });
});

/**
 * Comic Vine (#279) : usage non commercial, lien direct — il ne sert qu'aux
 * candidates de la feuille. Ni la cascade ni la réparation ne l'appellent.
 */
describe("Comic Vine n'entre jamais dans la cascade (#279)", () => {
  it("resolveScannedCode et findReplacementCover n'appellent jamais findIssueCovers", async () => {
    const findIssueCovers = vi.fn(async () => []);
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [gcdIssue()]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      comicVine: { isEnabled: () => true, findIssueCovers },
    });
    await resolveScannedCode("76194134174312311", deps);
    await findReplacementCover({ barcodeType: "upc", isbn: null, barcode: "76194134174312311" }, deps);
    expect(findIssueCovers).not.toHaveBeenCalled();
  });
});

describe("la date de parution à travers la cascade (#357)", () => {
  it("GCD : la mise en vente l'emporte sur la clé de tri (≈ date de couverture)", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781779527189", barcode: null, onSaleDate: "2025-05-30", keyDate: "2025-07-00" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ languageId: 34 })]])),
      },
    });
    const result = await resolveScannedCode("9781779527189", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2025-05-30");
  });

  it("GCD sans mise en vente : la clé de tri, à sa précision (les zéros tronquent)", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781779527189", barcode: null, onSaleDate: null, keyDate: "1987-04-00" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ languageId: 34 })]])),
      },
    });
    const result = await resolveScannedCode("9781779527189", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("1987-04");
  });

  it("VO : la date en boutique Metron précise un mois GCD, et part dans le cache", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781302915704", gcdId: 7, onSaleDate: "2019-10-00" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ name: "House of X", publisher: "Marvel" })]])),
      },
      metron: {
        findIssueByGcdId: vi.fn(async () => ({
          metronId: 99, storeDate: "2019-10-16", coverDate: null, issueName: null, seriesName: "House of X", number: "1",
          coverUrl: "https://static.metron.cloud/cover.jpg", seriesType: "Omnibus", mainCoverUrl: null, variants: [],
          matchedVariantUpc: null, publisher: "Marvel", pageCount: 1096,
        })),
      },
    });
    const result = await resolveScannedCode("9781302915704", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2019-10-16");
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ publishedDate: "2019-10-16" }));
  });

  it("VF : l'année BnF est affinée par la fiche Google Books payée pour la couverture", async () => {
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => ({ title: "Antinéa", seriesName: "Abaddon", issueNumber: "2", bnfSeriesId: null, authors: null, publisher: "Soleil", pageCount: 56, publishedDate: "2023" })) },
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "Antinéa", authors: null, publisher: "Soleil", pageCount: 56, coverUrl: "https://books.google.com/a.jpg",
          categories: null, volumeId: "a", publishedDate: "2023-10-18",
        })),
      },
    });
    const result = await resolveScannedCode("9782302093744", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2023-10-18");
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ publishedDate: "2023-10-18" }));
  });

  it("VF : une date Google d'une autre édition ne remplace pas le dépôt légal", async () => {
    const deps = fakeDeps({
      bnf: { resolveIsbn: vi.fn(async () => ({ title: "Joyland", seriesName: null, issueNumber: null, bnfSeriesId: null, authors: null, publisher: "Le Livre de poche", pageCount: 399, publishedDate: "2016" })) },
      googleBooks: {
        resolveIsbn: vi.fn(async () => ({
          title: "Joyland", authors: null, publisher: null, pageCount: null, coverUrl: null,
          categories: null, volumeId: "j", publishedDate: "2013-06-04",
        })),
      },
    });
    const result = await resolveScannedCode("9782253183969", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2016");
  });

  it("le cache rend la date mémorisée, assainie", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9782302093744", title: "Antinéa", seriesName: null, issueNumber: null, authors: null, publisher: null,
          pageCount: null, coverUrl: "https://books.google.com/a.jpg", source: "bnf" as const, sourceId: null, publishedDate: "2023-10-18",
        })),
      },
    });
    const result = await resolveScannedCode("9782302093744", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2023-10-18");
  });
});

describe("la date de parution — l'origine compte (review #358)", () => {
  const googleRecord = (publishedDate: string, coverUrl: string | null = null) => ({
    title: "X", authors: null, publisher: null, pageCount: null, coverUrl, categories: null, volumeId: "v", publishedDate,
  });
  const gcdAt = (dates: { onSaleDate: string | null; keyDate: string | null }) => ({
    findIssuesByIsbn: vi.fn(async () => [gcdIssue({ isbn: "9781779527189", barcode: null, ...dates })]),
    getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries({ languageId: 34 })]])),
  });

  it("une date de COUVERTURE GCD au jour cède à Google à précision égale", async () => {
    const deps = fakeDeps({
      gcd: gcdAt({ onSaleDate: null, keyDate: "2021-06-14" }),
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2021-04-20", "https://books.google.com/x.jpg")) },
    });
    const result = await resolveScannedCode("9781779527189", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2021-04-20");
  });

  it("une MISE EN VENTE GCD au jour ne cède pas à Google à précision égale", async () => {
    const deps = fakeDeps({
      gcd: gcdAt({ onSaleDate: "2021-04-14", keyDate: "2021-06-14" }),
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2021-04-20", "https://books.google.com/x.jpg")) },
    });
    const result = await resolveScannedCode("9781779527189", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2021-04-14");
  });

  it("GCD affiné par la date seule (sans image) : mis en cache AVEC le tampon couverture", async () => {
    const deps = fakeDeps({
      gcd: gcdAt({ onSaleDate: null, keyDate: "2021-06" }),
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2021-04-20")) },
    });
    const result = await resolveScannedCode("9781779527189", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2021-04-20");
    expect(deps.cache.set).toHaveBeenCalledWith(
      expect.objectContaining({ publishedDate: "2021-04-20", coverCheckedAt: expect.any(String) }),
    );
  });

  it("cache sans image : la date affinée par Google n'est pas jetée — posée à part, en compare-and-swap", async () => {
    const deps = fakeDeps({
      cache: {
        get: vi.fn(async () => ({
          barcode: "9782302093744", title: "Antinéa", seriesName: null, issueNumber: null, authors: null, publisher: null,
          pageCount: null, coverUrl: null, source: "bnf" as const, sourceId: null, publishedDate: "2023", coverCheckedAt: null,
        })),
      },
      googleBooks: { resolveIsbn: vi.fn(async () => googleRecord("2023-10-18")) },
    });
    const result = await resolveScannedCode("9782302093744", deps);
    if (result.kind !== "resolved") throw new Error("attendu : resolved");
    expect(result.book.publishedDate).toBe("2023-10-18");
    expect(deps.cache.setPublishedDate).toHaveBeenCalledWith("9782302093744", "2023-10-18", "2023");
    expect(deps.cache.set).not.toHaveBeenCalled();
  });
});

describe("une série GCD choisie dans la recherche catalogue (#383)", () => {
  it("rend « quel numéro ? » comme le scan d'un préfixe : un numéro par ligne, variantes repliées, dans l'ordre", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesBySeries: vi.fn(async () => [
          gcdIssue({ gcdId: 3, number: "10", barcode: "76194134174301011" }),
          gcdIssue({ gcdId: 2, number: "2", barcode: "76194134174300221" }), // variante B du 2
          gcdIssue({ gcdId: 1, number: "2", barcode: "76194134174300211" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    expect(await resolveGcdSeries(42, deps)).toEqual({
      kind: "pick-issue",
      seriesId: 42,
      seriesName: "Nightwing",
      publisher: "DC",
      issues: [
        { gcdId: 1, number: "2", title: null },
        { gcdId: 3, number: "10", title: null },
      ],
    });
    expect(deps.metron.findIssueByGcdId).not.toHaveBeenCalled();
  });

  it("série inconnue ou sans fascicule : introuvable", async () => {
    const withoutIssues = fakeDeps({ gcd: { getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])) } });
    expect(await resolveGcdSeries(42, withoutIssues)).toEqual({ kind: "not-found", coverUrl: null });
    expect(await resolveGcdSeries(42, fakeDeps({ gcd: { findIssuesBySeries: vi.fn(async () => [gcdIssue()]) } }))).toEqual({
      kind: "not-found",
      coverUrl: null,
    });
  });

  it("panne ≠ absence : une base en rade REMONTE (la route en fait un 503), jamais un faux « introuvable »", async () => {
    const deps = fakeDeps({ gcd: { findIssuesBySeries: vi.fn(async () => Promise.reject(new Error("base indisponible"))) } });
    await expect(resolveGcdSeries(42, deps)).rejects.toThrow("base indisponible");
  });
});

describe("un UPC nu de série ne désigne personne (#399)", () => {
  /** Une couverture Metron : l'enrichissement fait écrire le cache quand il est permis. */
  const metronWithCover = {
    findIssueByGcdId: vi.fn(async () => ({
      metronId: 5,
      storeDate: null,
      coverDate: null,
      issueName: "Nightwing #1",
      seriesName: "Nightwing",
      number: "1",
      coverUrl: "https://static.metron.cloud/nightwing.jpg",
      seriesType: "Single Issue",
      mainCoverUrl: null,
      variants: [],
      matchedVariantUpc: null,
      publisher: "DC",
      pageCount: 32,
    })),
  };

  it("pickExactIssue : le code complet prime sur sa base, la principale représente, l'ambigu rend null", () => {
    const full = gcdIssue({ gcdId: 7, number: "7", barcode: "76194134174300711" });
    const base = gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" });
    expect(pickExactIssue("76194134174300711", "761941341743", [base, full])?.gcdId).toBe(7);
    // Repli sur la base (review #400, M2) : le supplément dit « n° 7 », le seul fascicule connu est le n° 1 → personne.
    expect(pickExactIssue("76194134174300711", "761941341743", [base])).toBeNull();
    expect(pickExactIssue("76194134174300111", "761941341743", [base])?.gcdId).toBe(1);
    // Le code complet sous sa forme EAN-13 chez GCD compte comme le code complet.
    expect(pickExactIssue("76194134174300711", "761941341743", [base, { ...full, barcode: "076194134174300711" }])?.gcdId).toBe(7);
    expect(pickExactIssue("761941341743", "761941341743", [base, gcdIssue({ gcdId: 2, number: "2", barcode: "761941341743" })])).toBeNull();
    const variant = gcdIssue({ gcdId: 9, number: "1", barcode: "0761941341743" });
    expect(pickExactIssue("761941341743", "761941341743", [variant, base])?.number).toBe("1");
    expect(pickExactIssue("761941341743", "761941341743", [])).toBeNull();
  });

  it("partagé par plusieurs numéros : « quel numéro ? », rien en cache, Metron jamais appelé", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [
          gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" }),
          gcdIssue({ gcdId: 2, number: "2", barcode: "0761941341743" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: metronWithCover,
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result).toMatchObject({ kind: "pick-issue", seriesName: "Nightwing" });
    if (result.kind === "pick-issue") expect(result.issues.map((issue) => issue.number)).toEqual(["1", "2"]);
    // La forme EAN-13 est cherchée aussi : GCD indexe les deux.
    expect(deps.gcd.findIssuesByBarcode).toHaveBeenCalledWith(["761941341743", "0761941341743"]);
    expect(deps.cache.set).not.toHaveBeenCalled();
    expect(deps.cache.setMiss).not.toHaveBeenCalled();
    expect(deps.metron.findIssueByUpc).not.toHaveBeenCalled();
  });

  it("propre à un fascicule, même sous la forme EAN-13 chez GCD : résolu, caché sous le code imprimé", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [gcdIssue({ gcdId: 1, number: "1", barcode: "0761941341743" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: metronWithCover,
    });
    const result = await resolveScannedCode("761941341743", deps);

    expect(result).toMatchObject({ kind: "resolved", book: { barcode: "761941341743", issueNumber: "1" } });
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "761941341743", source: "gcd" }));
  });

  it("un code COMPLET dont seule la base est ambiguë tente Metron puis la liste — jamais le premier venu", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [
          gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" }),
          gcdIssue({ gcdId: 2, number: "2", barcode: "761941341743" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    const result = await resolveScannedCode("76194134174300511", deps);

    expect(deps.metron.findIssueByUpc).toHaveBeenCalledWith("76194134174300511");
    expect(result.kind).toBe("pick-issue");
    expect(deps.cache.set).not.toHaveBeenCalled();
  });

  it("après un choix dans la liste, le code de série du fascicule n'est pas caché ; un code propre l'est, sous sa forme imprimée", async () => {
    const sharedBare = fakeDeps({
      gcd: {
        getIssueByGcdId: vi.fn(async () => gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" })),
        findIssuesByBarcode: vi.fn(async () => [
          gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" }),
          gcdIssue({ gcdId: 2, number: "2", barcode: "761941341743" }),
        ]),
      },
      metron: metronWithCover,
    });
    expect(await resolveGcdIssue(1, sharedBare)).toMatchObject({ kind: "resolved" });
    expect(sharedBare.cache.set).not.toHaveBeenCalled();

    const uniquePadded = fakeDeps({
      gcd: {
        getIssueByGcdId: vi.fn(async () => gcdIssue({ gcdId: 1, number: "1", barcode: "0761941341743" })),
        findIssuesByBarcode: vi.fn(async () => [gcdIssue({ gcdId: 1, number: "1", barcode: "0761941341743" })]),
      },
      metron: metronWithCover,
    });
    expect(await resolveGcdIssue(1, uniquePadded)).toMatchObject({ kind: "resolved", book: { barcode: "761941341743" } });
    expect(uniquePadded.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "761941341743" }));

    const complete = fakeDeps({
      gcd: { getIssueByGcdId: vi.fn(async () => gcdIssue({ gcdId: 1, number: "123" })) },
      metron: metronWithCover,
    });
    await resolveGcdIssue(1, complete);
    // Un UPC complet est propre au fascicule : GCD n'est pas réinterrogé.
    expect(complete.gcd.findIssuesByBarcode).not.toHaveBeenCalled();
    expect(complete.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "76194134174312311" }));
  });
});

describe("la règle d'admission vaut pour TOUT le cache UPC (review #400)", () => {
  const metronIssue = {
    metronId: 9,
    storeDate: null,
    coverDate: null,
    issueName: "Nouveauté #1",
    seriesName: "Nouveauté",
    number: "1",
    coverUrl: "https://static.metron.cloud/new.jpg",
    seriesType: "Single Issue",
    mainCoverUrl: null,
    variants: [],
    matchedVariantUpc: null,
    publisher: "Image",
    pageCount: 32,
  };
  const cachedEntry = {
    barcode: "761941341743",
    title: "Nightwing #1",
    seriesName: "Nightwing",
    issueNumber: "1",
    authors: null,
    publisher: "DC",
    pageCount: 32,
    coverUrl: null,
    suggestedCategory: "issue" as const,
    source: "gcd" as const,
    sourceId: "1",
  };

  it("I1 — un UPC nu inconnu de GCD, résolu par Metron : servi, mais jamais caché ; GCD en panne non plus", async () => {
    const unknown = fakeDeps({ metron: { findIssueByUpc: vi.fn(async () => metronIssue) } });
    expect(await resolveScannedCode("761941341743", unknown)).toMatchObject({ kind: "resolved", book: { source: "metron" } });
    expect(unknown.cache.set).not.toHaveBeenCalled();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = fakeDeps({
      gcd: { findIssuesByBarcode: vi.fn(async () => Promise.reject(new Error("base indisponible"))) },
      metron: { findIssueByUpc: vi.fn(async () => metronIssue) },
    });
    expect(await resolveScannedCode("761941341743", down)).toMatchObject({ kind: "resolved" });
    expect(down.cache.set).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("I2 — une entrée de cache dont l'UPC nu n'est plus propre à un fascicule est ignorée : la liste revient", async () => {
    const deps = fakeDeps({
      cache: { get: vi.fn(async () => cachedEntry as never) },
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [
          gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" }),
          gcdIssue({ gcdId: 2, number: "2", barcode: "761941341743" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    expect((await resolveScannedCode("761941341743", deps)).kind).toBe("pick-issue");

    const stillUnique = fakeDeps({
      cache: { get: vi.fn(async () => cachedEntry as never) },
      gcd: { findIssuesByBarcode: vi.fn(async () => [gcdIssue({ gcdId: 1, number: "1", barcode: "761941341743" })]) },
    });
    expect(await resolveScannedCode("761941341743", stillUnique)).toMatchObject({ kind: "resolved", book: { title: "Nightwing #1" } });
  });

  it("M1 — un UPC à 14 chiffres (supplément de 2) : base cherchée sous ses deux formes, caché seulement si propre", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [gcdIssue({ gcdId: 1, number: "1", barcode: "0761941341743" })]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
      metron: { findIssueByGcdId: vi.fn(async () => metronIssue) },
    });
    expect(await resolveScannedCode("76194134174301", deps)).toMatchObject({ kind: "resolved" });
    expect(deps.gcd.findIssuesByBarcode).toHaveBeenCalledWith(["76194134174301", "076194134174301", "761941341743", "0761941341743"]);
    expect(deps.cache.set).toHaveBeenCalledWith(expect.objectContaining({ barcode: "76194134174301" }));
  });

  it("M3 — deux spéciaux sans numéro sous le même UPC nu ne sont pas un seul fascicule", async () => {
    const deps = fakeDeps({
      gcd: {
        findIssuesByBarcode: vi.fn(async () => [
          gcdIssue({ gcdId: 1, number: "[nn]", barcode: "761941341743" }),
          gcdIssue({ gcdId: 2, number: "[nn]", barcode: "761941341743" }),
        ]),
        getSeriesByIds: vi.fn(async () => new Map([[42, gcdSeries()]])),
      },
    });
    expect((await resolveScannedCode("761941341743", deps)).kind).not.toBe("resolved");
    expect(deps.cache.set).not.toHaveBeenCalled();
  });
});
