import { describe, expect, it, vi } from "vitest";

/**
 * Le câblage serveur (#383) : la recherche À LA FRAPPE ne construit même pas
 * de provider Google Books — la règle « au tap seulement » (specs §4.21) est
 * tenue par la structure, pas par la discipline d'un appelant.
 */

const createGoogleBooksProvider = vi.fn(() => ({ isEnabled: () => true, searchBooks: vi.fn(async () => []) }));
vi.mock("@/lib/resolution/providers/google-books", () => ({ createGoogleBooksProvider }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const { createCatalogGoogleDeps, createCatalogSearchDeps } = await import("./sources");

type Session = Parameters<typeof createCatalogSearchDeps>[0];

describe("createCatalogSearchDeps", () => {
  it("la recherche à la frappe ne construit aucun provider Google Books", () => {
    createCatalogSearchDeps({} as Session);
    expect(createGoogleBooksProvider).not.toHaveBeenCalled();
  });

  it("le tap « Chercher plus loin », lui, en construit un", () => {
    createCatalogGoogleDeps({} as Session);
    expect(createGoogleBooksProvider).toHaveBeenCalledOnce();
  });

  it("les deux temps consomment le même quota par compte : `catalog_search`", async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    const session = { rpc } as unknown as Session;
    await createCatalogSearchDeps(session).allowAccount();
    await createCatalogGoogleDeps(session).allowAccount();
    expect(rpc.mock.calls).toEqual([
      ["consume_action_quota", { action_kind: "catalog_search" }],
      ["consume_action_quota", { action_kind: "catalog_search" }],
    ]);
  });
});
