import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import {
  POSTGRES_RAISE_EXCEPTION,
  SQL_MESSAGE_KEY_PATTERN,
  SQL_USER_MESSAGE_PREFIX,
  SQL_USER_MESSAGES,
  userFacingSqlError,
} from "./user-facing-sql-error";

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

  it("une clé mal formée n'est pas prise pour une phrase : générique, jamais brute", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const key of ["seriesNameInvalid", "series-name-invalid", "2fa_required", ""]) {
      expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, `UX: ${key}`, catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    }
  });

  it("une clé qui est un nom du prototype ne lit pas le prototype", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const key of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
      expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, `UX: ${key}`, catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    }
  });

  it("sans le marqueur, ou sur un autre code : jamais d'interne à l'écran", () => {
    expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, "duplicate key value", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(userFacingSqlError("23505", "UX: series_name_invalid", catalogue)).toBe(GENERIC_ERROR_MESSAGE);
    expect(userFacingSqlError(undefined, "UX: Livre introuvable")).toBe(GENERIC_ERROR_MESSAGE);
  });

  it("le catalogue livré ne contient que des clés de la bonne forme", () => {
    for (const key of Object.keys(SQL_USER_MESSAGES)) expect(key).toMatch(SQL_MESSAGE_KEY_PATTERN);
  });
});

/**
 * Le contrat « une RPC lève une clé, le même commit en ajoute la phrase »
 * (§4.18, décision 6) : chaque refus `UX:` des migrations est soit une phrase
 * d'avant le lot 0, soit une clé bien formée présente au catalogue. Une clé
 * oubliée casse ce test au lieu d'afficher le message générique en prod.
 */
describe("les refus UX: des migrations ont tous leur phrase", () => {
  const migrationsDirectory = join(process.cwd(), "supabase", "migrations");
  // Un littéral SQL entre apostrophes, où `''` est une apostrophe.
  const refusalLiteral = new RegExp(`'${SQL_USER_MESSAGE_PREFIX}((?:[^']|'')*)'`, "g");
  const refusals = readdirSync(migrationsDirectory)
    .filter((file) => file.endsWith(".sql"))
    .flatMap((file) =>
      [...readFileSync(join(migrationsDirectory, file), "utf8").matchAll(refusalLiteral)].map((match) => ({
        file,
        text: match[1].replaceAll("''", "'").trim(),
      })),
    );

  it("les migrations lèvent bien des refus (le motif n'est pas devenu aveugle)", () => {
    expect(refusals.length).toBeGreaterThan(0);
  });

  it("chaque clé levée est bien formée et au catalogue", () => {
    const missing = refusals
      .filter(({ text }) => !/\s/.test(text))
      .filter(({ text }) => !SQL_MESSAGE_KEY_PATTERN.test(text) || !Object.hasOwn(SQL_USER_MESSAGES, text))
      .map(({ file, text }) => `${file} : ${text}`);
    expect(missing).toEqual([]);
  });

  it("chaque phrase levée s'affiche telle quelle", () => {
    for (const { text } of refusals.filter(({ text }) => /\s/.test(text))) {
      expect(userFacingSqlError(POSTGRES_RAISE_EXCEPTION, `${SQL_USER_MESSAGE_PREFIX}${text}`)).toBe(text);
    }
  });
});
