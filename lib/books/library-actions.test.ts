import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import type { BookEditInput } from "./book-edit";
import { updateBookDetails } from "./library-actions";

let fake = createFakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// Le référentiel de séries passe par une RPC, hors du faux client : une série nommée est rattachée à « series-1 ».
vi.mock("@/lib/series/link", () => ({
  findOrCreateSeriesId: async (_client: unknown, input: { seriesName: string | null }) => (input.seriesName?.trim() ? "series-1" : null),
}));

const input = (overrides: Partial<BookEditInput> = {}): BookEditInput => ({
  title: "Berserk 3",
  seriesName: "Berserk",
  issueNumber: "3",
  authors: "",
  publisher: "",
  pageCount: "",
  publishedDate: "",
  category: "manga",
  ...overrides,
});

/** Le comptage de la divergence : un select sur `books` (l'écriture, elle, est un update). */
const divergenceCounts = () => fake.callsTo("books", "select");

describe("updateBookDetails — le compte de la série ne retarde plus la réponse (#333, item 12-c)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    // Les échecs simulés sont journalisés par l'action : attendus, pas du bruit.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("une édition sans changement de catégorie ne compte rien", async () => {
    fake.queue("books", "update", { count: 1 });
    const result = await updateBookDetails("book-1", input(), { categoryChanged: false });
    expect(result).toEqual({ ok: true, seriesAlign: null });
    expect(fake.callsTo("books", "update")).toHaveLength(1);
    expect(divergenceCounts()).toHaveLength(0);
  });

  it("une catégorie changée compte les AUTRES tomes de la série à l'autre catégorie", async () => {
    fake.queue("books", "update", { count: 1 });
    fake.queue("books", "select", { count: 3 });
    const result = await updateBookDetails("book-1", input(), { categoryChanged: true });
    expect(result).toEqual({
      ok: true,
      seriesAlign: { seriesId: "series-1", seriesName: "Berserk", category: "manga", divergentCount: 3 },
    });
    expect(divergenceCounts()[0].filters).toEqual(
      expect.arrayContaining([
        ["eq", "user_id", "user-1"],
        ["eq", "series_id", "series-1"],
        ["neq", "id", "book-1"],
        ["neq", "category", "manga"],
      ]),
    );
  });

  it("le compte part EN MÊME TEMPS que l'écriture : un échec d'écriture l'a déjà lancé, et l'emporte", async () => {
    fake.queue("books", "update", { error: { message: "boom" } });
    fake.queue("books", "select", { count: 3 });
    const result = await updateBookDetails("book-1", input(), { categoryChanged: true });
    expect(result.ok).toBe(false);
    // En série, le compte n'aurait jamais été demandé après une écriture ratée.
    expect(divergenceCounts()).toHaveLength(1);
  });

  it("sans série, rien à compter même si la catégorie change", async () => {
    fake.queue("books", "update", { count: 1 });
    const result = await updateBookDetails("book-1", input({ seriesName: "" }), { categoryChanged: true });
    expect(result).toEqual({ ok: true, seriesAlign: null });
    expect(divergenceCounts()).toHaveLength(0);
  });

  it("un échec du comptage ne fait jamais échouer l'enregistrement", async () => {
    fake.queue("books", "update", { count: 1 });
    fake.queue("books", "select", { error: { message: "timeout" } });
    const result = await updateBookDetails("book-1", input(), { categoryChanged: true });
    expect(result).toEqual({ ok: true, seriesAlign: null });
  });
});
