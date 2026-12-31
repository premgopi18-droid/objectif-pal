import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { addToScanInbox, completeScanInboxItem, type ScanInboxCapture } from "./scan-inbox-actions";
import type { BookInput, ScanActionResult } from "./actions";
import { PURCHASE_NEEDS_DATE_MESSAGE } from "./scan-inbox";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import { NO_LENDER, NO_LOAN_DETAILS, type LoanDetails } from "@/lib/loans/lender";

const recordLoan = vi.fn<(input: BookInput, borrowedAt: string | null, details?: LoanDetails) => Promise<ScanActionResult>>(async () => ({
  ok: true,
  bookId: "book-1",
  bookAlreadyExisted: false,
  loanId: "loan-1",
}));
vi.mock("./loan-actions", () => ({
  recordLoan: (input: BookInput, borrowedAt: string | null, details?: LoanDetails) => recordLoan(input, borrowedAt, details),
}));

// Les gestes du scan, observés : la finition doit leur passer LA bonne date (review #427, S5).
const gestures = vi.hoisted(() => {
  const ok = async () => ({ ok: true as const, bookId: "book-1", bookAlreadyExisted: false });
  return {
    recordOwnership: vi.fn(ok),
    recordOwnedPastReading: vi.fn(ok),
    recordPastReading: vi.fn(ok),
    recordPurchase: vi.fn(ok),
  };
});
vi.mock("./actions", () => gestures);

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
  loan: NO_LOAN_DETAILS,
});

/** Les colonnes de source d'une ligne de la boîte (#439) — « non précisé » par défaut. */
const noLender = { lender_kind: null, lender_name: null, due_at: null };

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

  it("une capture ne stocke que les dates que son intention rejouera (review #427, N6)", async () => {
    fake.queue("scan_inbox", "insert", { data: { id: "inbox-1" } });
    await addToScanInbox({ ...capture("9782205087246"), intent: "loan", ownedSince: "2026-01-01", finishedAt: "2026-02-01", borrowedAt: "2026-12-28" });
    expect(fake.callsTo("scan_inbox", "insert")[0].values).toMatchObject({ owned_since: null, finished_at: null, borrowed_at: "2026-12-28" });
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
      data: { id: "inbox-1", intent: "loan", owned_since: null, finished_at: null, borrowed_at: "2026-12-28", ...noLender, status: "pending" },
    });
    const input = { title: "Le Petit Prince" } as BookInput;
    expect(await completeScanInboxItem("inbox-1", input)).toMatchObject({ ok: true, loanId: "loan-1" });
    expect(recordLoan).toHaveBeenCalledWith(input, "2026-12-28", NO_LOAN_DETAILS);
    expect(fake.callsTo("scan_inbox", "update")[0].values).toMatchObject({ status: "completed" });
  });

  it("un refus de l'emprunt (livre déjà à soi) laisse l'élément en attente", async () => {
    recordLoan.mockResolvedValueOnce({ ok: false, error: "Il est déjà à toi — pas besoin d'emprunt." });
    fake.queue("scan_inbox", "select", {
      data: { id: "inbox-1", intent: "loan", owned_since: null, finished_at: null, borrowed_at: null, ...noLender, status: "pending" },
    });
    expect(await completeScanInboxItem("inbox-1", { title: "X" } as BookInput)).toMatchObject({ ok: false });
    expect(fake.callsTo("scan_inbox", "update")).toHaveLength(0);
  });

  it("la capture garde la source et l'échéance de la session — celles que l'intention lit (#439)", async () => {
    const loan = { lender: { kind: "library" as const, name: " Faidherbe " }, dueAt: "2027-01-18" };
    fake.queue("scan_inbox", "insert", { data: { id: "inbox-1" } });
    await addToScanInbox({ ...capture("9782205087246"), intent: "loan", borrowedAt: "2026-12-28", loan });
    expect(fake.callsTo("scan_inbox", "insert")[0].values).toMatchObject({ lender_kind: "library", lender_name: "Faidherbe", due_at: "2027-01-18" });

    fake.queue("scan_inbox", "insert", { data: { id: "inbox-2" } });
    await addToScanInbox({ ...capture("9782205087247"), intent: "read", loan });
    expect(fake.callsTo("scan_inbox", "insert")[1].values).toMatchObject({ lender_kind: "library", due_at: null });

    fake.queue("scan_inbox", "insert", { data: { id: "inbox-3" } });
    await addToScanInbox({ ...capture("9782205087248"), intent: "own", loan });
    expect(fake.callsTo("scan_inbox", "insert")[2].values).toMatchObject({ lender_kind: null, lender_name: null, due_at: null });
  });

  it("une source invalide ou une échéance avant l'emprunt sont refusées avant toute écriture", async () => {
    const forged = { ...capture("9782205087246"), intent: "loan" as const, loan: { lender: { kind: null, name: "Léna" }, dueAt: null } };
    expect(await addToScanInbox(forged)).toEqual({ ok: false, error: LOAN_SERVER_COPY.invalidLender });
    const early = { ...capture("9782205087246"), intent: "loan" as const, borrowedAt: "2026-12-28", loan: { lender: NO_LENDER, dueAt: "2026-12-01" } };
    expect(await addToScanInbox(early)).toMatchObject({ ok: false });
    expect(fake.callsTo("scan_inbox", "insert")).toHaveLength(0);
  });

  it("finaliser rejoue la source et l'échéance captées", async () => {
    fake.queue("scan_inbox", "select", {
      data: {
        id: "inbox-1",
        intent: "loan",
        owned_since: null,
        finished_at: null,
        borrowed_at: "2026-12-28",
        lender_kind: "person",
        lender_name: "Léna",
        due_at: "2027-01-10",
        status: "pending",
      },
    });
    const input = { title: "Le Petit Prince" } as BookInput;
    await completeScanInboxItem("inbox-1", input);
    expect(recordLoan).toHaveBeenCalledWith(input, "2026-12-28", { lender: { kind: "person", name: "Léna" }, dueAt: "2027-01-10" });
  });
});

describe("replayIntent — la finition rejoue chaque intention avec SA date (review #427, S5)", () => {
  const input = { title: "Blacksad" } as BookInput;
  const pending = (intent: string) => ({
    data: {
      id: "inbox-1",
      intent,
      owned_since: "2026-03-01",
      finished_at: "2026-04-01",
      borrowed_at: "2026-05-01",
      lender_kind: "library",
      lender_name: "Faidherbe",
      due_at: null,
      status: "pending",
    },
  });

  beforeEach(() => {
    fake = createFakeSupabase();
    Object.values(gestures).forEach((gesture) => gesture.mockClear());
  });

  it.each([
    ["own", "recordOwnership", "2026-03-01"],
    ["own_read", "recordOwnedPastReading", "2026-04-01"],
    ["read", "recordPastReading", "2026-04-01"],
    ["purchase", "recordPurchase", "2026-03-01"],
  ] as const)("« %s » → %s, daté du %s", async (intent, gesture, date) => {
    fake.queue("scan_inbox", "select", pending(intent));
    expect(await completeScanInboxItem("inbox-1", input)).toMatchObject({ ok: true });
    expect(gestures[gesture].mock.calls[0].slice(0, 2)).toEqual([input, date]);
    const others = Object.entries(gestures).filter(([name]) => name !== gesture);
    others.forEach(([, other]) => expect(other).not.toHaveBeenCalled());
  });

  it("« Lu — emprunt » rejoue aussi la source captée (#439)", async () => {
    fake.queue("scan_inbox", "select", pending("read"));
    await completeScanInboxItem("inbox-1", input);
    expect(gestures.recordPastReading).toHaveBeenCalledWith(input, "2026-04-01", undefined, { kind: "library", name: "Faidherbe" });
  });

  it("un achat sans date n'est jamais rejoué : l'élément reste en attente", async () => {
    fake.queue("scan_inbox", "select", { data: { ...pending("purchase").data, owned_since: null } });
    expect(await completeScanInboxItem("inbox-1", input)).toEqual({ ok: false, error: PURCHASE_NEEDS_DATE_MESSAGE });
    expect(gestures.recordPurchase).not.toHaveBeenCalled();
    expect(fake.callsTo("scan_inbox", "update")).toHaveLength(0);
  });
});
