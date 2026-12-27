import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { addToScanInbox, type ScanInboxCapture } from "./scan-inbox-actions";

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
