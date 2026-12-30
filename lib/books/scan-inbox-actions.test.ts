import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { addToScanInbox, completeScanInboxItem, type ScanInboxCapture } from "./scan-inbox-actions";
import type { BookInput, ScanActionResult } from "./actions";

const recordLoan = vi.fn<(input: BookInput, borrowedAt: string | null) => Promise<ScanActionResult>>(async () => ({
  ok: true,
  bookId: "book-1",
  bookAlreadyExisted: false,
  loanId: "loan-1",
}));
vi.mock("./loan-actions", () => ({ recordLoan: (input: BookInput, borrowedAt: string | null) => recordLoan(input, borrowedAt) }));

let fake = createFakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const capture = (barcodeRaw: string | null): ScanInboxCapture => ({
  barcodeRaw,
  barcodeType: "upc",
  coverUrl: null,
  resolvedMetadata: null,
  intent: "own",
  ownedSince: null,
  finishedAt: null,
  borrowedAt: null,
});

describe("addToScanInbox — la boîte stocke la forme du routeur (#397)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
  });

  it("la dédup et l'écriture voient le code sans le zéro de tête de zxing", async () => {
    fake.queue("scan_inbox", "insert", { data: { id: "inbox-1" } });
    const result = await addToScanInbox(capture("076194134174312321"));
    expect(result).toEqual({ ok: true, id: "inbox-1", duplicate: false });
    expect(fake.callsTo("scan_inbox", "select")[0].filters).toContainEqual(["eq", "barcode_raw", "76194134174312321"]);
    expect(fake.callsTo("scan_inbox", "insert")[0].values).toMatchObject({ barcode_raw: "76194134174312321" });
  });

  it("le même livre, déjà en attente sous la forme imprimée, est un doublon", async () => {
    fake.queue("scan_inbox", "select", { data: { id: "inbox-1" } });
    const result = await addToScanInbox(capture("0761941341743"));
    expect(result).toEqual({ ok: true, id: "inbox-1", duplicate: true });
    expect(fake.callsTo("scan_inbox", "insert")).toHaveLength(0);
  });

  it("un code qui n'a pas la forme d'un scan est refusé, jamais vidé par la normalisation (review #398, N2)", async () => {
    const result = await addToScanInbox(capture("abc"));
    expect(result).toEqual({ ok: false, error: "Le code-barres est invalide." });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("l'emprunt dans la boîte de finition (#164, PR B)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    recordLoan.mockClear();
  });

  it("la capture garde la date d'emprunt — et seulement pour l'intention qui la lit", async () => {
    fake.queue("scan_inbox", "insert", { data: { id: "inbox-1" } });
    await addToScanInbox({ ...capture("9782205087246"), intent: "loan", borrowedAt: "2026-12-28" });
    expect(fake.callsTo("scan_inbox", "insert")[0].values).toMatchObject({ intent: "loan", borrowed_at: "2026-12-28" });

    fake.queue("scan_inbox", "insert", { data: { id: "inbox-2" } });
    await addToScanInbox({ ...capture("9782205087247"), intent: "own", borrowedAt: "2026-12-28" });
    expect(fake.callsTo("scan_inbox", "insert")[1].values).toMatchObject({ intent: "own", borrowed_at: null });
  });

  it("une date d'emprunt invalide est refusée avant toute écriture", async () => {
    expect(await addToScanInbox({ ...capture(null), coverUrl: null, intent: "loan", borrowedAt: "2026-02-31x" })).toEqual({
      ok: false,
      error: "Date d'emprunt invalide.",
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("finaliser rejoue « Emprunté — à lire » avec la date captée, puis clôt l'élément", async () => {
    fake.queue("scan_inbox", "select", {
      data: { id: "inbox-1", intent: "loan", owned_since: null, finished_at: null, borrowed_at: "2026-12-28", status: "pending" },
    });
    const input = { title: "Le Petit Prince" } as BookInput;
    expect(await completeScanInboxItem("inbox-1", input)).toMatchObject({ ok: true, loanId: "loan-1" });
    expect(recordLoan).toHaveBeenCalledWith(input, "2026-12-28");
    expect(fake.callsTo("scan_inbox", "update")[0].values).toMatchObject({ status: "completed" });
  });

  it("un refus de l'emprunt (livre déjà à soi) laisse l'élément en attente", async () => {
    recordLoan.mockResolvedValueOnce({ ok: false, error: "Il est déjà à toi — pas besoin d'emprunt." });
    fake.queue("scan_inbox", "select", {
      data: { id: "inbox-1", intent: "loan", owned_since: null, finished_at: null, borrowed_at: null, status: "pending" },
    });
    expect(await completeScanInboxItem("inbox-1", { title: "X" } as BookInput)).toMatchObject({ ok: false });
    expect(fake.callsTo("scan_inbox", "update")).toHaveLength(0);
  });
});
