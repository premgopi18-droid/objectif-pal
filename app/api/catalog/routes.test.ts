import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Les trois routes du catalogue (#383, review #391 M4) : ce que chacune répond
 * selon la session, la requête, les quotas et les pannes. Le moteur est testé
 * à part (lib/catalog) ; ici, la traduction en statuts HTTP.
 */

const session = { supabase: {}, userId: "user-1" };
const getClaimsSession = vi.fn(async (): Promise<typeof session | null> => session);
vi.mock("@/lib/supabase/server", () => ({ getClaimsSession }));

const searchCatalog = vi.fn();
const searchCatalogGoogle = vi.fn();
vi.mock("@/lib/catalog/search", () => ({ searchCatalog, searchCatalogGoogle }));
vi.mock("@/lib/catalog/sources", () => ({ createCatalogSearchDeps: vi.fn(() => ({})), createCatalogGoogleDeps: vi.fn(() => ({})) }));

const isActionAllowed = vi.fn(async () => true);
vi.mock("@/lib/resolution/lookup-rate-limit", () => ({ isActionAllowed, LOOKUP_RATE_LIMIT_MESSAGE: "trop" }));

const resolveGcdSeries = vi.fn();
vi.mock("@/lib/resolution/resolve", () => ({ resolveGcdSeries }));

const searchRoute = await import("./search/route");
const googleRoute = await import("./google/route");
const seriesRoute = await import("./gcd-series/[seriesId]/route");

const request = (path: string) => new Request(`https://app.test${path}`);
const seriesParams = (seriesId: string) => ({ params: Promise.resolve({ seriesId }) });

const okResponse = { query: "seul sur mars", books: [], series: [], sources: {} };

beforeEach(() => {
  vi.clearAllMocks();
  getClaimsSession.mockResolvedValue(session);
  isActionAllowed.mockResolvedValue(true);
});

describe("GET /api/catalog/search", () => {
  it("sans session : 401, et le moteur ne tourne pas", async () => {
    getClaimsSession.mockResolvedValue(null);
    expect((await searchRoute.GET(request("/api/catalog/search?q=seul+sur+mars"))).status).toBe(401);
    expect(searchCatalog).not.toHaveBeenCalled();
  });

  it("requête absente, trop courte ou sans lettres : 400, et le moteur ne tourne pas", async () => {
    for (const path of ["/api/catalog/search", "/api/catalog/search?q=ab", "/api/catalog/search?q=..."]) {
      expect((await searchRoute.GET(request(path))).status).toBe(400);
    }
    expect(searchCatalog).not.toHaveBeenCalled();
  });

  it("la requête arrive normalisée au moteur ; quota refusé : 429", async () => {
    searchCatalog.mockResolvedValue({ kind: "rate-limited" });
    const response = await searchRoute.GET(request("/api/catalog/search?q=%20Seul%20%20sur%20Mars%20"));
    expect(response.status).toBe(429);
    expect(searchCatalog).toHaveBeenCalledWith("Seul sur Mars", expect.anything());
  });

  it("sinon : 200 avec la réponse du moteur", async () => {
    searchCatalog.mockResolvedValue({ kind: "ok", response: okResponse });
    const response = await searchRoute.GET(request("/api/catalog/search?q=seul+sur+mars"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(okResponse);
  });
});

describe("GET /api/catalog/google", () => {
  it("sans session : 401 ; requête invalide : 400", async () => {
    getClaimsSession.mockResolvedValueOnce(null);
    expect((await googleRoute.GET(request("/api/catalog/google?q=seul+sur+mars"))).status).toBe(401);
    expect((await googleRoute.GET(request("/api/catalog/google?q=a"))).status).toBe(400);
    expect(searchCatalogGoogle).not.toHaveBeenCalled();
  });

  it("compte refusé ou sous-plafond atteint : 429, avec deux messages distincts", async () => {
    searchCatalogGoogle.mockResolvedValueOnce({ kind: "rate-limited" });
    const limited = await googleRoute.GET(request("/api/catalog/google?q=seul+sur+mars"));
    searchCatalogGoogle.mockResolvedValueOnce({ kind: "exhausted" });
    const exhausted = await googleRoute.GET(request("/api/catalog/google?q=seul+sur+mars"));
    expect([limited.status, exhausted.status]).toEqual([429, 429]);
    expect((await limited.json()).error).not.toBe((await exhausted.json()).error);
  });

  it("sinon : 200 avec la réponse", async () => {
    searchCatalogGoogle.mockResolvedValue({ kind: "ok", response: okResponse });
    const response = await googleRoute.GET(request("/api/catalog/google?q=seul+sur+mars"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(okResponse);
  });
});

describe("GET /api/catalog/gcd-series/[seriesId]", () => {
  it("sans session : 401", async () => {
    getClaimsSession.mockResolvedValue(null);
    expect((await seriesRoute.GET(request("/x"), seriesParams("42"))).status).toBe(401);
  });

  it("un identifiant qui n'est pas un entier positif : 400, ni quota ni base", async () => {
    for (const seriesId of ["0", "-1", "1.5", "1e3", "abc", "", "99999999999999999999"]) {
      expect((await seriesRoute.GET(request("/x"), seriesParams(seriesId))).status).toBe(400);
    }
    expect(isActionAllowed).not.toHaveBeenCalled();
    expect(resolveGcdSeries).not.toHaveBeenCalled();
  });

  it("quota de la recherche refusé : 429, la base n'est pas lue", async () => {
    isActionAllowed.mockResolvedValue(false);
    expect((await seriesRoute.GET(request("/x"), seriesParams("42"))).status).toBe(429);
    expect(isActionAllowed).toHaveBeenCalledWith(session.supabase, "catalog_search");
    expect(resolveGcdSeries).not.toHaveBeenCalled();
  });

  it("« quel numéro ? » en 200 ; une panne de la base en 503, jamais un faux introuvable", async () => {
    const pick = { kind: "pick-issue", seriesId: 42, seriesName: "Nightwing", publisher: "DC", issues: [] };
    resolveGcdSeries.mockResolvedValueOnce(pick);
    const ok = await seriesRoute.GET(request("/x"), seriesParams("42"));
    expect([ok.status, await ok.json()]).toEqual([200, pick]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    resolveGcdSeries.mockRejectedValueOnce(new Error("base indisponible"));
    expect((await seriesRoute.GET(request("/x"), seriesParams("42"))).status).toBe(503);
  });
});
