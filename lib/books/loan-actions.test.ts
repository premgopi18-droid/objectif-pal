import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { GENERIC_ERROR_MESSAGE } from "./errors";
import { LOAN_COPY } from "@/lib/loans/copy";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import { closeLoanReadInThePast, closeOpenLoan } from "@/lib/loans/close-loan";
import { NO_LENDER } from "@/lib/loans/lender";
import type { BookInput } from "./actions";
import type { LibraryMatch } from "./library-lookup";
import { attachScanToLoan, cancelLoan, extendLoan, recordLoan, restoreLoan, returnLoan, updateLoanDetails } from "./loan-actions";
import { purchaseBook, type AdoptCodeFailure } from "./book-writes";

let fake = createFakeSupabase();
let bookAlreadyExisted = false;
// Le code qui passe à la fiche (`adoptScannedCode`) est testé dans book-writes.test (#393, #397) : ici, son verdict.
let adoption: { ok: true } | { ok: false; reason: AdoptCodeFailure } = { ok: true };
const adoptScannedCode = vi.fn<(...args: unknown[]) => Promise<typeof adoption>>(async () => adoption);
let libraryMatch: LibraryMatch | null = null;
vi.mock("./library-lookup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./library-lookup")>()),
  findLibraryBookById: async () => libraryMatch,
}));
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// La fiche se trouve ou se crée hors de ces tests (#397, book-writes.test) : seul le geste d'emprunt est sous la loupe.
vi.mock("./book-writes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./book-writes")>()),
  findOrCreateBook: async () => ({ bookId: "book-1", alreadyExisted: bookAlreadyExisted }),
  scheduleManualEntryCache: () => undefined,
  adoptScannedCode: (...args: unknown[]) => adoptScannedCode(...args),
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
  adoption = { ok: true };
  adoptScannedCode.mockClear();
  libraryMatch = null;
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
    expect(fake.callsTo("loans", "insert")[0].values).toEqual({
      user_id: "user-1",
      book_id: "book-1",
      borrowed_at: "2026-12-20",
      lender_kind: null,
      lender_name: null,
      due_at: null,
    });
  });

  it("note la source, nom nettoyé, et l'échéance (#439)", async () => {
    fake.queue("loans", "insert", { data: { id: "loan-1" } });
    await recordLoan(input, "2026-12-20", { lender: { kind: "library", name: "  Médiathèque  de Roubaix " }, dueAt: "2027-01-10" });
    expect(fake.callsTo("loans", "insert")[0].values).toMatchObject({
      lender_kind: "library",
      lender_name: "Médiathèque de Roubaix",
      due_at: "2027-01-10",
    });
  });

  it("refuse une source invalide, et une échéance avant l'emprunt, avant toute écriture (#439)", async () => {
    expect(await recordLoan(input, null, { lender: { kind: null, name: "Léna" }, dueAt: null })).toEqual({
      ok: false,
      error: LOAN_SERVER_COPY.invalidLender,
    });
    expect(await recordLoan(input, "2026-12-20", { lender: NO_LENDER, dueAt: "2026-12-19" })).toEqual({
      ok: false,
      error: LOAN_COPY.dueBeforeBorrowed,
    });
    expect(await recordLoan(input, null, { lender: NO_LENDER, dueAt: "2027-02-30" })).toEqual({
      ok: false,
      error: LOAN_SERVER_COPY.invalidDueDate,
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("re-noter avec plus de détails complète l'emprunt ouvert, ciblé par son id (#439)", async () => {
    fake.queue("loans", "insert", { error: { message: "duplicate key", code: "23505" } });
    fake.queue("loans", "select", { data: { id: "loan-1", borrowed_at: null, lender_kind: null, lender_name: null, due_at: null } });
    fake.queue("loans", "update", { count: 1 });
    await recordLoan(input, null, { lender: { kind: "person", name: "Léna" }, dueAt: null });
    const [completion] = fake.callsTo("loans", "update");
    expect(completion.values).toEqual({ lender_kind: "person", lender_name: "Léna" });
    expect(completion.filters).toEqual(expect.arrayContaining([["eq", "id", "loan-1"], ["is", "ended_at", null], ["is", "deleted_at", null]]));
  });

  it("re-noter n'efface jamais ce que l'emprunt savait : une échéance prolongée ne recule pas, « Léna » reste (review #440, B2)", async () => {
    fake.queue("loans", "insert", { error: { message: "duplicate key", code: "23505" } });
    fake.queue("loans", "select", {
      data: { id: "loan-1", borrowed_at: "2026-12-01", lender_kind: "library", lender_name: "Faidherbe", due_at: "2027-01-12" },
    });
    // La médiathèque pré-remplit J+21 à chaque scan : cette échéance-là ne remplace pas la prolongée.
    await recordLoan(input, "2026-12-30", { lender: { kind: "library", name: null }, dueAt: "2027-01-20" });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("une erreur de lecture de l'emprunt ouvert n'écrit rien, et le geste réussit", async () => {
    fake.queue("loans", "insert", { error: { message: "duplicate key", code: "23505" } });
    fake.queue("loans", "select", { error: { message: "boom" } });
    expect(await recordLoan(input, null, { lender: { kind: "person", name: "Léna" }, dueAt: null })).toMatchObject({ ok: true });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("re-noter sans détails ne réécrit rien", async () => {
    fake.queue("loans", "insert", { error: { message: "duplicate key", code: "23505" } });
    await recordLoan(input, null);
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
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
    expect(await recordLoan(input, null)).toEqual({ ok: false, error: LOAN_SERVER_COPY.alreadyOwned });
    expect(fake.callsTo("loans", "insert")).toHaveLength(0);
  });

  it("refuse une date invalide avant toute écriture", async () => {
    expect(await recordLoan(input, "2026-13-45")).toMatchObject({ ok: false });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("updateLoanDetails et extendLoan — la petite feuille du segment (#439)", () => {
  it("réécrit la source, la date d'emprunt et l'échéance d'un emprunt EN COURS, à soi", async () => {
    fake.queue("loans", "update", { count: 1 });
    const result = await updateLoanDetails("loan-1", {
      lender: { kind: "library", name: "Bibliothèque Faidherbe" },
      borrowedAt: "2026-12-20",
      dueAt: null,
    });
    expect(result).toEqual({ ok: true });
    const [call] = fake.callsTo("loans", "update");
    expect(call.values).toEqual({ borrowed_at: "2026-12-20", lender_kind: "library", lender_name: "Bibliothèque Faidherbe", due_at: null });
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ["eq", "id", "loan-1"],
        ["eq", "user_id", "user-1"],
        ["is", "ended_at", null],
      ]),
    );
  });

  it("dit qu'un emprunt n'est plus en cours quand rien n'a été réécrit", async () => {
    fake.queue("loans", "update", { count: 0 });
    expect(await updateLoanDetails("loan-1", { lender: NO_LENDER, borrowedAt: null, dueAt: null })).toEqual({
      ok: false,
      error: LOAN_COPY.noLongerOpen,
    });
  });

  it("« Prolonger » ajoute 21 jours à la date prévue, filtrée par l'échéance lue", async () => {
    fake.queue("loans", "select", { data: { due_at: "2027-01-10" } });
    fake.queue("loans", "update", { count: 1 });
    expect(await extendLoan("loan-1", "2027-01-10")).toEqual({ ok: true, dueAt: "2027-01-31" });
    const [call] = fake.callsTo("loans", "update");
    expect(call.values).toEqual({ due_at: "2027-01-31" });
    expect(call.filters).toEqual(expect.arrayContaining([["eq", "due_at", "2027-01-10"]]));
  });

  it("ne prolonge pas un emprunt sans échéance", async () => {
    fake.queue("loans", "select", { data: { due_at: null } });
    expect(await extendLoan("loan-1", "2027-01-10")).toEqual({ ok: false, error: LOAN_SERVER_COPY.extendWithoutDueDate });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("un second « Prolonger » sur une échéance déjà prolongée ne rajoute rien, et rend l'échéance réelle (review #440, S9)", async () => {
    fake.queue("loans", "select", { data: { due_at: "2027-01-31" } });
    expect(await extendLoan("loan-1", "2027-01-10")).toEqual({ ok: false, error: LOAN_SERVER_COPY.extendConflict, dueAt: "2027-01-31" });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("une course perdue entre la lecture et l'écriture se dit comme un conflit", async () => {
    fake.queue("loans", "select", { data: { due_at: "2027-01-10" } });
    fake.queue("loans", "update", { count: 0 });
    expect(await extendLoan("loan-1", "2027-01-10")).toEqual({ ok: false, error: LOAN_SERVER_COPY.extendConflict });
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

describe("attachScanToLoan — « 📚 C'est l'emprunt que tu avais noté ? » (#426)", () => {
  const scannedInput: BookInput = { ...input, barcodeRaw: "9782070612758", barcodeType: "isbn", isbn: "9782070612758" };
  const loanBook = { title: "Le Petit Prince" } as LibraryMatch["book"];

  it("« oui » : le livre de l'emprunt OUVERT reçoit le code, la feuille se rouvre sur lui", async () => {
    fake.queue("loans", "select", { data: { book_id: "book-loan" } });
    libraryMatch = { book: loanBook, hasFinishedReading: false, isOwned: false, isWished: false, isLoaned: true };
    expect(await attachScanToLoan("loan-1", scannedInput)).toEqual({ ok: true, match: libraryMatch });
    expect(fake.callsTo("loans", "select")[0].filters).toEqual(
      expect.arrayContaining([
        ["eq", "id", "loan-1"],
        ["eq", "user_id", "user-1"],
        ["is", "ended_at", null],
        ["is", "deleted_at", null],
      ]),
    );
    expect(adoptScannedCode).toHaveBeenCalledWith(fake.client, "user-1", "book-loan", { ...scannedInput, barcodeRaw: "9782070612758" });
    // L'emprunt reste OUVERT : c'est le geste suivant qui le ferme, par ses portes.
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
  });

  it("un emprunt rendu ou commencé entre-temps : le livre sera noté à part, rien n'est écrit", async () => {
    fake.queue("loans", "select", { data: null });
    expect(await attachScanToLoan("loan-1", scannedInput)).toEqual({ ok: false, error: LOAN_SERVER_COPY.matchUnavailable });
    expect(adoptScannedCode).not.toHaveBeenCalled();
  });

  it("le code déjà porté par une autre fiche : le refus le dit, dans les mots de l'emprunt", async () => {
    fake.queue("loans", "select", { data: { book_id: "book-loan" } });
    adoption = { ok: false, reason: "code-taken" };
    expect(await attachScanToLoan("loan-1", scannedInput)).toEqual({ ok: false, error: LOAN_SERVER_COPY.matchCodeTaken });
    adoption = { ok: false, reason: "not-codeless" };
    fake.queue("loans", "select", { data: { book_id: "book-loan" } });
    expect(await attachScanToLoan("loan-1", scannedInput)).toEqual({ ok: false, error: LOAN_SERVER_COPY.matchUnavailable });
  });

  it("sans code scanné, il n'y a rien à donner : aucune lecture", async () => {
    expect(await attachScanToLoan("loan-1", input)).toEqual({ ok: false, error: LOAN_SERVER_COPY.matchUnavailable });
    expect(fake.calls).toHaveLength(0);
  });

  it("une erreur de lecture n'est pas un « changé entre-temps »", async () => {
    fake.queue("loans", "select", { error: { message: "boom" } });
    expect(await attachScanToLoan("loan-1", scannedInput)).toEqual({ ok: false, error: GENERIC_ERROR_MESSAGE });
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
    expect(await restoreLoan("loan-1")).toEqual({ ok: false, error: LOAN_SERVER_COPY.alreadyReading });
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
    const openLoan = { data: { id: "loan-1", borrowed_at: "2026-12-10", created_at: "2026-12-10T09:00:00Z", lender_kind: null } };
    fake.queue("loans", "select", openLoan);
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", "2009-06-01", "reading-1", NO_LENDER)).toBe("kept");
    expect(fake.callsTo("loans", "update")).toHaveLength(0);

    fake.queue("loans", "select", openLoan);
    fake.queue("loans", "update", { count: 1 });
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", "2026-12-28", "reading-1", NO_LENDER)).toBe("closed");
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ end_reason: "started", reading_id: "reading-1" });
  });

  it("closeLoanReadInThePast distingue « aucun emprunt » d'une panne (review #440, S7)", async () => {
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", null, "reading-1", NO_LENDER)).toBe("none");
    fake.queue("loans", "select", { error: { message: "boom" } });
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", null, "reading-1", NO_LENDER)).toBe("failed");
    fake.queue("loans", "select", { data: { id: "loan-1", borrowed_at: null, created_at: "2026-12-10T09:00:00Z", lender_kind: null } });
    fake.queue("loans", "update", { count: 0 });
    expect(await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", null, "reading-1", NO_LENDER)).toBe("failed");
  });

  it("l'emprunt fermé par une lecture passée prend la source de la feuille s'il n'en avait pas, garde la sienne sinon (#439)", async () => {
    const lender = { kind: "library" as const, name: "Médiathèque de Roubaix" };
    fake.queue("loans", "select", { data: { id: "loan-1", borrowed_at: null, created_at: "2026-12-10T09:00:00Z", lender_kind: null } });
    fake.queue("loans", "update", { count: 1 });
    await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", null, "reading-1", lender);
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ lender_kind: "library", lender_name: "Médiathèque de Roubaix" });

    fake.queue("loans", "select", { data: { id: "loan-2", borrowed_at: null, created_at: "2026-12-10T09:00:00Z", lender_kind: "person" } });
    fake.queue("loans", "update", { count: 1 });
    await closeLoanReadInThePast(fake.client as never, "user-1", "book-1", null, "reading-2", lender);
    expect(fake.callsTo("loans", "update")[1].values).not.toHaveProperty("lender_kind");
  });

  it("une lecture qui commence rattache l'emprunt qu'elle ferme (#439) ; une acquisition, jamais", async () => {
    fake.queue("loans", "update", { count: 1 });
    await closeOpenLoan(fake.client as never, "user-1", "book-1", "started", "reading-9");
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ end_reason: "started", reading_id: "reading-9" });

    fake.queue("loans", "update", { count: 1 });
    await closeOpenLoan(fake.client as never, "user-1", "book-1", "acquired", "reading-9");
    expect(fake.callsTo("loans", "update")[1].values).not.toHaveProperty("reading_id");
  });
});
