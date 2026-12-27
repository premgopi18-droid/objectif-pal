import { describe, expect, it, vi } from "vitest";
import { fetchAllRows, fetchAllRowsOrError, POSTGREST_MAX_ROWS } from "./pagination";

/**
 * L'anti-troncature (#178) : la boucle doit ramener TOUT, y compris quand le
 * total tombe pile sur une frontière de page — le cas piège où la dernière
 * page pleine force un aller-retour de plus pour constater la fin.
 */
describe("fetchAllRows", () => {
  const dataset = (total: number) => Array.from({ length: total }, (_, index) => index);
  const pageFetcher = (total: number) => {
    const rows = dataset(total);
    return vi.fn(async (from: number, to: number) => rows.slice(from, to + 1));
  };

  it("moins d'une page : un seul aller-retour", async () => {
    const fetchPage = pageFetcher(3);
    expect(await fetchAllRows(fetchPage)).toEqual([0, 1, 2]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(0, POSTGREST_MAX_ROWS - 1);
  });

  it("au-delà du plafond : toutes les lignes, dans l'ordre", async () => {
    const total = POSTGREST_MAX_ROWS + 250;
    const fetchPage = pageFetcher(total);
    const rows = await fetchAllRows(fetchPage);
    expect(rows).toHaveLength(total);
    expect(rows[0]).toBe(0);
    expect(rows[total - 1]).toBe(total - 1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("total PILE sur la frontière : un aller-retour de plus, zéro ligne perdue", async () => {
    const total = POSTGREST_MAX_ROWS * 2;
    const fetchPage = pageFetcher(total);
    expect(await fetchAllRows(fetchPage)).toHaveLength(total);
    // 2 pages pleines + 1 page vide qui prouve la fin.
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it("table vide : une page vide, rien d'autre", async () => {
    const fetchPage = pageFetcher(0);
    expect(await fetchAllRows(fetchPage)).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("maxRows : une fenêtre, jamais une page plus large que le reste", async () => {
    const fetchPage = pageFetcher(POSTGREST_MAX_ROWS * 3);
    const rows = await fetchAllRows(fetchPage, { maxRows: POSTGREST_MAX_ROWS + 1 });
    expect(rows).toHaveLength(POSTGREST_MAX_ROWS + 1);
    // 1 000 puis 1 : la 2ᵉ page ne demande que la ligne qui manque.
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0, POSTGREST_MAX_ROWS - 1);
    expect(fetchPage).toHaveBeenNthCalledWith(2, POSTGREST_MAX_ROWS, POSTGREST_MAX_ROWS);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("maxRows sous une page : un aller-retour, fin détectée sur la page courte", async () => {
    const fetchPage = pageFetcher(10);
    expect(await fetchAllRows(fetchPage, { maxRows: 51 })).toHaveLength(10);
    expect(fetchPage).toHaveBeenCalledWith(0, 50);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});

/** Le plafond de sécurité (review #186) : un fetcher fou échoue bruyamment. */
describe("fetchAllRows — plafond de sécurité", () => {
  it("un fetcher qui rend indéfiniment des pages pleines finit en erreur claire", async () => {
    const fullPage = Array.from({ length: POSTGREST_MAX_ROWS }, (_, index) => index);
    await expect(fetchAllRows(async () => fullPage)).rejects.toThrow(/fetcher suspect/);
  });
});

/**
 * La variante `{ data, error }` (#377) : les pages serveur gardent leur
 * `if (error)` — mais une erreur de page ne doit JAMAIS rendre un partiel.
 */
describe("fetchAllRowsOrError", () => {
  const ok = (rows: number[]) => Promise.resolve({ data: rows, error: null });

  it("au-delà du plafond : toutes les lignes, sans erreur", async () => {
    const rows = Array.from({ length: POSTGREST_MAX_ROWS + 3 }, (_, index) => index);
    const result = await fetchAllRowsOrError((from, to) => ok(rows.slice(from, to + 1)));
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(POSTGREST_MAX_ROWS + 3);
  });

  it("une page en erreur : l'erreur, jamais les pages déjà lues", async () => {
    const fullPage = Array.from({ length: POSTGREST_MAX_ROWS }, (_, index) => index);
    const fetchPage = vi.fn((from: number) =>
      from === 0 ? ok(fullPage) : Promise.resolve({ data: null, error: { message: "boom" } }),
    );
    expect(await fetchAllRowsOrError(fetchPage)).toEqual({ data: null, error: { message: "boom" } });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("data null sans erreur vaut une page vide", async () => {
    expect(await fetchAllRowsOrError(() => Promise.resolve({ data: null, error: null }))).toEqual({ data: [], error: null });
  });

  it("une exception étrangère (signal Next, bug) remonte telle quelle", async () => {
    const signal = new Error("Dynamic server usage");
    await expect(fetchAllRowsOrError(() => Promise.reject(signal))).rejects.toBe(signal);
  });
});
