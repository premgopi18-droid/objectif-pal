import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { GENERIC_ERROR_MESSAGE } from "./errors";
import { LOAN_COPY } from "@/lib/loans/copy";
import { closeLoanReadInThePast, closeOpenLoan } from "@/lib/loans/close-loan";
import type { BookInput } from "./actions";
import { cancelLoan, recordLoan, restoreLoan, returnLoan } from "./loan-actions";
import { purchaseBook } from "./book-writes";

let fake = createFakeSupabase();
let bookAlreadyExisted = false;
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// La fiche se trouve ou se crée hors de ces tests (#397, book-writes.test) : seul le geste d'emprunt est sous la loupe.
vi.mock("./book-writes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./book-writes")>()),
  findOrCreateBook: async () => ({ bookId: "book-1", alreadyExisted: bookAlreadyExisted }),
  scheduleManualEntryCache: () => undefined,
}));

const input: BookInput = {
  title: "Le Petit Prince",
  seriesName: null,
  issueNumber: null,
  authors: "Antoine de Saint-Exupéry",
  publisher: null,
  pageCount: null,
  coverUrl: null,
  category: "roman",
  barcodeRaw: null,
  barcodeType: null,
  isbn: null,
  metadataSource: "manual",
  metadataSourceId: null,
};

const activeOwnership = { id: "o-1", owned_since: null, disposed_at: null, deleted_at: null, declared_at: "2026-01-01T12:00:00Z", reopened_after: null };

beforeEach(() => {
  fake = createFakeSupabase();
  bookAlreadyExisted = false;
  // Les échecs simulés sont journalisés par les actions : attendus, pas du bruit.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("recordLoan — « Emprunté — à lire » (#164)", () => {
  it("note l'emprunt avec sa date, et dit la vérité sur la fiche", async () => {
    bookAlreadyExisted = true;
    fake.queue("loans", "insert", { data: { id: "loan-1" } });
    const result = await recordLoan(input, "2026-12-20");
    expect(result).toEqual({ ok: true, bookId: "book-1", bookAlreadyExisted: true, loanId: "loan-1" });
    expect(fake.callsTo("loans", "insert")[0].values).toEqual({ user_id: "user-1", book_id: "book-1", borrowed_at: "2026-12-20" });
  });

  it("re-noter un livre déjà dans les emprunts est idempotent (l'index unique refuse le second)", async () => {
    fake.queue("loans", "insert", { error: { message: "duplicate key", code: "23505" } });
    // `loanId: null` : rien de neuf — la rafale en fait un doublon, que son « × » ne défait pas.
    expect(await recordLoan(input, null)).toMatchObject({ ok: true, loanId: null });
  });

  it("une autre erreur d'écriture n'est PAS masquée par l'idempotence", async () => {
    fake.queue("loans", "insert", { error: { message: "boom", code: "42501" } });
    expect(await recordLoan(input, null)).toEqual({ ok: false, error: GENERIC_ERROR_MESSAGE });
  });

  it("refuse un livre déjà à soi — aucune écriture", async () => {
    fake.queue("ownerships", "select", { data: [activeOwnership] });
    expect(await recordLoan(input, null)).toEqual({ ok: false, error: LOAN_COPY.alreadyOwned });
    expect(fake.callsTo("loans", "insert")).toHaveLength(0);
  });

  it("refuse une date invalide avant toute écriture", async () => {
    expect(await recordLoan(input, "2026-13-45")).toMatchObject({ ok: false });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("cancelLoan — le « × » de la rafale (#164, PR B)", () => {
  it("efface l'emprunt OUVERT, à soi — jamais la fiche", async () => {
    fake.queue("loans", "update", { count: 1 });
    expect(await cancelLoan("loan-1")).toEqual({ ok: true });
    const [call] = fake.callsTo("loans", "update");
    expect(call.values).toEqual({ deleted_at: expect.any(String) });
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ["eq", "id", "loan-1"],
        ["eq", "user_id", "user-1"],
        ["is", "ended_at", null],
        ["is", "deleted_at", null],
      ]),
    );
    expect(fake.callsTo("books", "update")).toHaveLength(0);
  });

  it("un emprunt commencé entre-temps ne s'efface plus : il appartient à la lecture", async () => {
    fake.queue("loans", "update", { count: 0 });
    expect(await cancelLoan("loan-1")).toEqual({ ok: false, error: LOAN_COPY.noLongerOpen });
  });
});

describe("returnLoan / restoreLoan — « Rendu sans le lire » et son « Annuler »", () => {
  it("rendre un emprunt déjà fermé ailleurs le dit, sans faux succès", async () => {
    fake.queue("loans", "update", { count: 0 });
    expect(await returnLoan("loan-1")).toEqual({ ok: false, error: LOAN_COPY.noLongerOpen });
  });

  it("« Annuler » rouvre l'emprunt rendu", async () => {
    fake.queue("loans", "select", { data: { book_id: "book-1" } });
    fake.queue("loans", "update", { count: 1 });
    expect(await restoreLoan("loan-1")).toEqual({ ok: true });
    expect(fake.callsTo("loans", "update")[0].values).toEqual({ ended_at: null, end_reason: null });
  });

  it("« Annuler » ne rouvre pas un emprunt sur un livre commencé entre-temps (la garde de recordLoan)", async () => {
    fake.queue("loans", "select", { data: { book_id: "book-1" } });
    fake.queue("readings", "select", { data: [{ status: "reading", started_at: "2026-12-28", finished_at: null, deleted_at: null }] });
    expect(await restoreLoan("loan-1")).toEqual({ ok: false, error: LOAN_COPY.alreadyReading });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("seul un emprunt RENDU se rouvre — jamais un commencé ou un acquis", async () => {
    await restoreLoan("loan-1");
    expect(fake.callsTo("loans", "select")[0].filters).toEqual(expect.arrayContaining([["eq", "end_reason", "returned"]]));
  });
});

describe("les fermetures automatiques (#164)", () => {
  it("closeOpenLoan ferme l'emprunt OUVERT du livre, à soi seulement, et dit s'il en a fermé un", async () => {
    fake.queue("loans", "update", { count: 1 });
    expect(await closeOpenLoan(fake.client as never, "user-1", "book-1", "acquired")).toBe(true);
    const [call] = fake.callsTo("loans", "update");
    expect(call.values).toMatchObject({ end_reason: "acquired" });
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ["eq", "user_id", "user-1"],
        ["eq", "book_id", "book-1"],
        ["is", "ended_at", null],
        ["is", "deleted_at", null],
      ]),
    );
    expect(await closeOpenLoan(fake.client as never, "user-1", "book-1", "acquired")).toBe(false);
  });

  it("une porte d'acquisition — l'achat — ferme l'emprunt en `acquired`", async () => {
    fake.queue("purchases", "insert", { data: { id: "purchase-1" } });
    expect(await purchaseBook(fake.client as never, "user-1", "book-1", "2026-12-30")).toEqual({ purchaseId: "purchase-1" });
    const [closure] = fake.callsTo("loans", "update");
    expect(closure.values).toMatchObject({ end_reason: "acquired" });
    expect(closure.filters).toEqual(expect.arrayContaining([["eq", "book_id", "book-1"], ["is", "ended_at", null]]));
  });

  it("une erreur ne bloque jamais le geste : rien de fermé, aucune exception", async () => {
    fake.queue("loans", "update", { error: { message: "boom" } });
    expect(await closeOpenLoan(fake.client as never, "user-1", "book-1", "started")).toBe(false);
  });

  it("une lecture passée d'APRÈS l'emprunt le ferme ; une d'avant (on réemprunte pour relire) le laisse (review #425, S2)", async () => {
    const openLoan = { data: { id: "loan-1", borrowed_at: "2026-12-10", created_at: "2026-12-10T09:00:00Z" } };
    fake.queue("loans", "select", openLoan);
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", "2009-06-01")).toBe(false);
    expect(fake.callsTo("loans", "update")).toHaveLength(0);

    fake.queue("loans", "select", openLoan);
    fake.queue("loans", "update", { count: 1 });
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", "2026-12-28")).toBe(true);
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ end_reason: "started" });
  });
});
