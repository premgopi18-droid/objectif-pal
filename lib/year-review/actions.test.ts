import { beforeEach, describe, expect, it, vi } from "vitest";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { electYearWork, removeYearWork } from "./actions";
import { YEAR_REVIEW_COPY } from "./copy";
import { YEAR_WORK_COMMENT_MAX_LENGTH } from "./derive-year-review";

/**
 * Les actions de l'œuvre de l'année (#373, review #423) : ce qu'elles refusent
 * AVANT la base, la candidature qu'elles exigent, et ce qu'elles écrivent.
 */
let fake = createFakeSupabase();
const revalidatePath = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));

const ERRORS = YEAR_REVIEW_COPY.yearWork.errors;

describe("electYearWork (#373)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    revalidatePath.mockClear();
  });

  it.each(["1999", "2101", "26", "2026-01", "abcd"])("refuse l'année « %s » sans toucher la base", async (year) => {
    expect(await electYearWork(year, "r1", null)).toEqual({ ok: false, error: ERRORS.invalidYear });
    expect(fake.calls).toHaveLength(0);
  });

  it("accepte les bornes de la contrainte SQL", async () => {
    for (const year of ["2000", "2100"]) {
      fake.queue("monthly_picks", "select", { data: { id: "p1" } });
      expect(await electYearWork(year, "r1", null)).toEqual({ ok: true });
    }
  });

  it("refuse un mot trop long (après trim) sans toucher la base", async () => {
    const tooLong = "a".repeat(YEAR_WORK_COMMENT_MAX_LENGTH + 1);
    expect(await electYearWork("2026", "r1", `  ${tooLong}  `)).toEqual({ ok: false, error: ERRORS.commentTooLong(YEAR_WORK_COMMENT_MAX_LENGTH) });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuse une lecture qui n'est pas un coup de cœur vivant de l'année", async () => {
    expect(await electYearWork("2026", "r1", null)).toEqual({ ok: false, error: ERRORS.notCandidate });
    expect(fake.callsTo("yearly_picks", "upsert")).toHaveLength(0);
  });

  it("la candidature : un coup de cœur de l'année, lecture ET livre vivants", async () => {
    fake.queue("monthly_picks", "select", { data: { id: "p1" } });
    await electYearWork("2026", "r1", null);
    const [query] = fake.callsTo("monthly_picks", "select");
    expect(query.filters).toEqual(
      expect.arrayContaining([
        ["eq", "user_id", "user-1"],
        ["eq", "kind", "favorite"],
        ["eq", "reading_id", "r1"],
        ["gte", "month", "2026-01-01"],
        ["lte", "month", "2026-12-01"],
        ["is", "reading.deleted_at", null],
        ["is", "reading.book.deleted_at", null],
      ]),
    );
  });

  it("élit : une ligne par année (upsert), le mot rogné, la page revalidée", async () => {
    fake.queue("monthly_picks", "select", { data: { id: "p1" } });
    expect(await electYearWork("2026", "r1", "  Un choc  ")).toEqual({ ok: true });
    const [write] = fake.callsTo("yearly_picks", "upsert");
    expect(write.values).toEqual({ user_id: "user-1", year: 2026, reading_id: "r1", comment: "Un choc" });
    expect(revalidatePath).toHaveBeenCalledWith("/bilan/annee/2026");
  });

  it("un mot vide s'enregistre comme pas de mot", async () => {
    fake.queue("monthly_picks", "select", { data: { id: "p1" } });
    await electYearWork("2026", "r1", "   ");
    expect(fake.callsTo("yearly_picks", "upsert")[0].values).toMatchObject({ comment: null });
  });

  it("une panne de la base se dit en message générique", async () => {
    fake.queue("monthly_picks", "select", { data: { id: "p1" } });
    fake.queue("yearly_picks", "upsert", { error: { message: "boom" } });
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    expect(await electYearWork("2026", "r1", null)).toEqual({ ok: false, error: GENERIC_ERROR_MESSAGE });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("removeYearWork (#373)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    revalidatePath.mockClear();
  });

  it("retire l'œuvre de l'année de CETTE année, la mienne", async () => {
    fake.queue("yearly_picks", "delete", { count: 1 });
    expect(await removeYearWork("2026")).toEqual({ ok: true });
    expect(fake.callsTo("yearly_picks", "delete")[0].filters).toEqual(
      expect.arrayContaining([
        ["eq", "user_id", "user-1"],
        ["eq", "year", 2026],
      ]),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/bilan/annee/2026");
  });

  it("rien à retirer : « introuvable », pas de revalidation", async () => {
    expect(await removeYearWork("2026")).toEqual({ ok: false, error: ERRORS.notFound });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuse une année invalide sans toucher la base", async () => {
    expect(await removeYearWork("20x6")).toEqual({ ok: false, error: ERRORS.invalidYear });
    expect(fake.calls).toHaveLength(0);
  });
});
