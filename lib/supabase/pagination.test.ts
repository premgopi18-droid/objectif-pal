import { describe, expect, it, vi } from "vitest";
import { fetchAllRows, fetchAllRowsByKey, fetchAllRowsOrError, POSTGREST_MAX_ROWS } from "./pagination";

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

  it("maxRows multiple exact du plafond : aucune page vide en trop", async () => {
    const fetchPage = pageFetcher(POSTGREST_MAX_ROWS * 3);
    expect(await fetchAllRows(fetchPage, { maxRows: POSTGREST_MAX_ROWS * 2 })).toHaveLength(POSTGREST_MAX_ROWS * 2);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("maxRows à 0 : aucune requête", async () => {
    const fetchPage = pageFetcher(10);
    expect(await fetchAllRows(fetchPage, { maxRows: 0 })).toEqual([]);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("maxRows invalide (NaN, négatif, fractionnaire) : erreur claire, jamais une liste vide", async () => {
    for (const maxRows of [Number.NaN, -1, 1.5]) {
      await expect(fetchAllRows(pageFetcher(10), { maxRows })).rejects.toThrow(/maxRows invalide/);
    }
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

  it("transmet maxRows à la pagination", async () => {
    const rows = Array.from({ length: 50 }, (_, index) => index);
    const fetchPage = vi.fn((from: number, to: number) => ok(rows.slice(from, to + 1)));
    expect(await fetchAllRowsOrError(fetchPage, { maxRows: 11 })).toEqual({ data: rows.slice(0, 11), error: null });
    expect(fetchPage).toHaveBeenCalledWith(0, 10);
  });

  it("data null sans erreur vaut une page vide", async () => {
    expect(await fetchAllRowsOrError(() => Promise.resolve({ data: null, error: null }))).toEqual({ data: [], error: null });
  });

  it("une exception étrangère (signal Next, bug) remonte telle quelle", async () => {
    const signal = new Error("Dynamic server usage");
    await expect(fetchAllRowsOrError(() => Promise.reject(signal))).rejects.toBe(signal);
  });
});

/**
 * La pagination PAR CLÉ (review 2 de #379) : la purge ne doit jamais sauter une
 * ligne, même quand l'ensemble rétrécit entre deux pages.
 */
describe("fetchAllRowsByKey", () => {
  type Row = { id: string };
  const idsOf = (count: number) => Array.from({ length: count }, (_, index) => ({ id: String(index).padStart(6, "0") }));
  /** Une table triée sur `id` : la page commence APRÈS la clé, comme `.gt("id", …)`. */
  const keyedFetcher = (table: Row[]) =>
    vi.fn(async (afterKey: string | null, pageSize: number) => ({
      data: table.filter((row) => afterKey === null || row.id > afterKey).slice(0, pageSize),
      error: null,
    }));

  it("au-delà du plafond : tout, une seule fois, page reprise après la dernière clé", async () => {
    const table = idsOf(POSTGREST_MAX_ROWS + 5);
    const fetchPage = keyedFetcher(table);
    const result = await fetchAllRowsByKey(fetchPage, (row) => row.id);
    expect(result.data).toEqual(table);
    expect(fetchPage).toHaveBeenNthCalledWith(2, table[POSTGREST_MAX_ROWS - 1].id, POSTGREST_MAX_ROWS);
  });

  it("une ligne supprimée entre deux pages ne fait sauter AUCUNE autre ligne (là où l'offset en perdrait une)", async () => {
    const table = idsOf(POSTGREST_MAX_ROWS + 5);
    const result = await fetchAllRowsByKey(
      async (afterKey, pageSize) => {
        const page = table.filter((row) => afterKey === null || row.id > afterKey).slice(0, pageSize);
        // Après la 1ʳᵉ page, une ligne DÉJÀ lue disparaît (suppression en cascade).
        if (afterKey === null) table.splice(3, 1);
        return { data: page, error: null };
      },
      (row) => row.id,
    );
    expect(result.data).toHaveLength(POSTGREST_MAX_ROWS + 5);
    expect(new Set(result.data?.map((row) => row.id)).size).toBe(POSTGREST_MAX_ROWS + 5);
  });

  it("une page en erreur : l'erreur, jamais un partiel", async () => {
    const fullPage = idsOf(POSTGREST_MAX_ROWS);
    const result = await fetchAllRowsByKey(
      async (afterKey) => (afterKey === null ? { data: fullPage, error: null } : { data: null, error: { message: "boom" } }),
      (row: Row) => row.id,
    );
    expect(result).toEqual({ data: null, error: { message: "boom" } });
  });
});
