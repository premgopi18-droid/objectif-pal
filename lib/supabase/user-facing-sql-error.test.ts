import { afterEach, describe, expect, it, vi } from "vitest";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { POSTGRES_RAISE_EXCEPTION, SQL_USER_MESSAGES, userFacingSqlError } from "./user-facing-sql-error";

/**
 * Le seul passage d'un refus SQL vers l'écran (§4.18, décision 6) : une clé
 * se traduit, une phrase d'avant le lot 0 passe telle quelle, tout le reste —
 * panne, erreur sans marqueur, clé oubliée — devient le message générique.
 */
const catalogue = { series_name_invalid: "Le nom de la série est vide ou trop long" };

describe("userFacingSqlError — le catalogue des refus (#329)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("une clé du catalogue → sa phrase, même derrière le préfixe de PostgREST", () => {
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: series_name_invalid", catalogue)).toBe("Le nom de la série est vide ou trop long");
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "ERROR: UX: series_name_invalid ", catalogue)).toBe("Le nom de la série est vide ou trop long");
  });

  it("une phrase d'avant le lot 0 s'affiche telle quelle", () => {
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: Livre introuvable", catalogue)).toBe("Livre introuvable");
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: Le total doit être entre 1 et 5000")).toBe("Le total doit être entre 1 et 5000");
  });

  it("une clé ABSENTE du catalogue n'est jamais affichée brute : générique, et journalisée", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: total_out_of_range", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("une clé qui est un nom du prototype ne lit pas le prototype", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: constructor", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "UX: tostring", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
  });

  it("sans le marqueur, ou sur un autre code : jamais d'interne à l'écran", () => {
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "duplicate key value", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(userFacingSqlError("23505", "UX: series_name_invalid", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(userFacingSqlError(undefined, "UX: Livre introuvable")).toBe(GENERIC_ERROR_MESSAGE);
  });

  it("le catalogue livré ne contient que des clés de la bonne forme", () => {
    for (const key of Object.keys(SQL_USER_MESSAGES)) expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
  });
});
