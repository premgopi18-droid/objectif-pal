import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogBook, CatalogSeries } from "./types";
import { searchCatalog, searchCatalogGoogle, type CatalogGoogleDeps, type CatalogSearchDeps } from "./search";

const book = (barcode: string, source: CatalogBook["source"], title = "Seul sur Mars"): CatalogBook => ({
  barcode,
  title,
  seriesName: null,
  issueNumber: null,
  authors: null,
  publisher: null,
  publishedDate: null,
  pageCount: null,
  coverUrl: null,
  source,
});

const series: CatalogSeries = { seriesId: 7, name: "Seul sur Mars", publisher: null, yearBegan: 2015, issueCount: 3, isFrench: true };

const searchDeps = (overrides: Partial<CatalogSearchDeps> = {}): CatalogSearchDeps => ({
  allowAccount: vi.fn(async () => true),
  searchKnown: vi.fn(async () => [book("1", "known")]),
  searchGcdSeries: vi.fn(async () => [series]),
  searchBnf: vi.fn(async () => [book("2", "bnf")]),
  searchOpenLibrary: vi.fn(async () => [book("3", "open_library")]),
  budgetMilliseconds: 50,
  ...overrides,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("searchCatalog — à la frappe (#383)", () => {
  it("toutes les sources gratuites en parallèle, fusionnées, chacune avec son état", async () => {
    const outcome = await searchCatalog("seul sur mars", searchDeps());
    expect(outcome).toEqual({
      kind: "ok",
      response: {
        query: "seul sur mars",
        books: [book("1", "known"), book("2", "bnf"), book("3", "open_library")],
        series: [series],
        sources: { known: "ok", gcd: "ok", bnf: "ok", open_library: "ok" },
      },
    });
  });

  it("une source en panne ou trop lente ne fait pas tomber la réponse : elle est `unavailable`, les autres arrivent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const outcome = await searchCatalog(
      "seul sur mars",
      searchDeps({
        searchBnf: async () => {
          throw new Error("BnF : HTTP 503");
        },
        searchOpenLibrary: () => new Promise(() => {}),
      }),
    );
    expect(outcome.kind === "ok" && outcome.response.sources).toEqual({ known: "ok", gcd: "ok", bnf: "unavailable", open_library: "unavailable" });
    expect(outcome.kind === "ok" && outcome.response.books.map((entry) => entry.barcode)).toEqual(["1"]);
  });

  it("le log d'une source ne porte que le message — jamais l'erreur brute (sa cause peut porter une URL à clé)", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new TypeError("fetch failed", { cause: new Error("https://x/?key=SECRET") });
    await searchCatalog("seul sur mars", searchDeps({ searchBnf: async () => Promise.reject(failure) }));
    const lines = logged.mock.calls.map((call) => call.map(String).join(" "));
    expect(lines.some((line) => line.includes("fetch failed"))).toBe(true);
    expect(lines.some((line) => line.includes("SECRET"))).toBe(false);
  });

  it("quota du compte refusé : aucune source EXTERNE n'est interrogée", async () => {
    const deps = searchDeps({ allowAccount: async () => false });
    expect(await searchCatalog("seul sur mars", deps)).toEqual({ kind: "rate-limited" });
    expect(deps.searchBnf).not.toHaveBeenCalled();
    expect(deps.searchOpenLibrary).not.toHaveBeenCalled();
  });

  it("ce qui est chez nous part EN MÊME TEMPS que le quota, pas après (un étage de moins)", async () => {
    let releaseQuota: (allowed: boolean) => void = () => {};
    const deps = searchDeps({ allowAccount: () => new Promise((resolve) => (releaseQuota = resolve)) });
    const pending = searchCatalog("seul sur mars", deps);
    expect(deps.searchKnown).toHaveBeenCalledOnce();
    expect(deps.searchGcdSeries).toHaveBeenCalledOnce();
    expect(deps.searchBnf).not.toHaveBeenCalled();
    releaseQuota(true);
    expect((await pending).kind).toBe("ok");
    expect(deps.searchBnf).toHaveBeenCalledOnce();
  });
});

describe("searchCatalogGoogle — au tap (#383)", () => {
  const googleDeps = (overrides: Partial<CatalogGoogleDeps> = {}): CatalogGoogleDeps => ({
    allowAccount: vi.fn(async () => true),
    allowSearchBudget: vi.fn(async () => true),
    searchGoogle: vi.fn(async () => [book("9", "google_books")]),
    budgetMilliseconds: 50,
    ...overrides,
  });

  it("les quotas dans l'ordre : le compte, puis le sous-plafond, puis la recherche", async () => {
    const order: string[] = [];
    const outcome = await searchCatalogGoogle(
      "seul sur mars",
      googleDeps({
        allowAccount: async () => (order.push("compte"), true),
        allowSearchBudget: async () => (order.push("sous-plafond"), true),
        searchGoogle: async () => (order.push("google"), [book("9", "google_books")]),
      }),
    );
    expect(order).toEqual(["compte", "sous-plafond", "google"]);
    expect(outcome).toEqual({
      kind: "ok",
      response: { query: "seul sur mars", books: [book("9", "google_books")], series: [], sources: { google_books: "ok" } },
    });
  });

  it("compte refusé : le budget commun n'est pas entamé", async () => {
    const deps = googleDeps({ allowAccount: async () => false });
    expect(await searchCatalogGoogle("seul sur mars", deps)).toEqual({ kind: "rate-limited" });
    expect(deps.allowSearchBudget).not.toHaveBeenCalled();
    expect(deps.searchGoogle).not.toHaveBeenCalled();
  });

  it("sous-plafond atteint : épuisé, Google n'est pas appelé (et le quota de la clé reste au scan)", async () => {
    const deps = googleDeps({ allowSearchBudget: async () => false });
    expect(await searchCatalogGoogle("seul sur mars", deps)).toEqual({ kind: "exhausted" });
    expect(deps.searchGoogle).not.toHaveBeenCalled();
  });

  it("Google en panne : une réponse vide marquée `unavailable`, pas une erreur", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const outcome = await searchCatalogGoogle("seul sur mars", googleDeps({ searchGoogle: async () => Promise.reject(new Error("429")) }));
    expect(outcome).toEqual({ kind: "ok", response: { query: "seul sur mars", books: [], series: [], sources: { google_books: "unavailable" } } });
  });
});
