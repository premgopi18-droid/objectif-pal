import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import type { BookInput } from "./actions";
import { recordPastReading, startReading } from "./actions";

/**
 * « Lu — emprunt » et « Je commence » face aux emprunts (#439) : la lecture
 * d'un livre qui n'est pas à soi est un emprunt, noté clos et rattaché à elle ;
 * celle d'un livre à soi n'en crée jamais.
 */

let fake = createFakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// La garde « une lecture en cours » a ses propres tests : ici, aucune n'est en cours.
vi.mock("./reading-guards", () => ({ getReadingInProgressError: async () => null }));
vi.mock("./book-writes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./book-writes")>()),
  findOrCreateBook: async () => ({ bookId: "book-1", alreadyExisted: true }),
  scheduleManualEntryCache: () => undefined,
}));

const input: BookInput = {
  title: "Le Petit Prince",
  seriesName: null,
  issueNumber: null,
  authors: null,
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
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("recordPastReading — « Lu — emprunt » (#439)", () => {
  it("un livre qui n'est pas à soi : un emprunt clos, rattaché à la lecture, avec la source de la feuille", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    const result = await recordPastReading(input, "2026-12-28", undefined, { kind: "library", name: " Médiathèque de Roubaix " });
    expect(result).toMatchObject({ ok: true });
    const [loan] = fake.callsTo("loans", "insert");
    expect(loan.values).toMatchObject({
      user_id: "user-1",
      book_id: "book-1",
      borrowed_at: null,
      end_reason: "started",
      ended_at: expect.any(String),
      reading_id: "reading-1",
      lender_kind: "library",
      lender_name: "Médiathèque de Roubaix",
    });
  });

  it("sans source donnée, l'emprunt existe quand même, « non précisé »", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    await recordPastReading(input, null);
    expect(fake.callsTo("loans", "insert")[0].values).toMatchObject({ lender_kind: null, lender_name: null, reading_id: "reading-1" });
  });

  it("un livre à soi n'est pas un emprunt : aucune ligne", async () => {
    fake.queue("ownerships", "select", { data: [activeOwnership] });
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    expect(await recordPastReading(input, "2026-12-28")).toMatchObject({ ok: true });
    expect(fake.callsTo("loans", "insert")).toHaveLength(0);
  });

  it("l'emprunt en cours qu'elle ferme est rattaché, et aucun second n'est créé", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    fake.queue("loans", "select", { data: { id: "loan-1", borrowed_at: "2026-12-10", created_at: "2026-12-10T09:00:00Z", lender_kind: "person" } });
    fake.queue("loans", "update", { count: 1 });
    await recordPastReading(input, "2026-12-28");
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ reading_id: "reading-1", end_reason: "started" });
    expect(fake.callsTo("loans", "insert")).toHaveLength(0);
  });

  it("une lecture d'AVANT l'emprunt en cours vient d'un emprunt d'avant : il est noté clos, l'emprunt en cours reste ouvert (review #440, Q8)", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    fake.queue("loans", "select", { data: { id: "loan-1", borrowed_at: "2026-12-10", created_at: "2026-12-10T09:00:00Z", lender_kind: "person" } });
    await recordPastReading(input, "2009-06-01", undefined, { kind: "library", name: "Faidherbe" });
    expect(fake.callsTo("loans", "update")).toHaveLength(0);
    expect(fake.callsTo("loans", "insert")[0].values).toMatchObject({ reading_id: "reading-1", end_reason: "started", lender_kind: "library" });
  });

  it("si l'emprunt en cours n'a pas pu être lu, rien n'est inventé (review #440, S7)", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    fake.queue("loans", "select", { error: { message: "boom" } });
    expect(await recordPastReading(input, "2026-12-28")).toMatchObject({ ok: true });
    expect(fake.callsTo("loans", "insert")).toHaveLength(0);
  });

  it("refuse une source invalide avant toute écriture", async () => {
    expect(await recordPastReading(input, null, undefined, { kind: null, name: "Léna" })).toEqual({
      ok: false,
      error: LOAN_SERVER_COPY.invalidLender,
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("l'échec de l'emprunt ne fait pas échouer la lecture, qui compte déjà", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-1" } });
    fake.queue("loans", "insert", { error: { message: "boom" } });
    expect(await recordPastReading(input, null)).toMatchObject({ ok: true });
  });
});

describe("startReading — l'emprunt fermé se rattache à la lecture (#439)", () => {
  it("passe l'id de la lecture créée à la fermeture de l'emprunt", async () => {
    fake.queue("readings", "insert", { data: { id: "reading-7" } });
    fake.queue("loans", "update", { count: 1 });
    expect(await startReading(input, "2026-12-30")).toMatchObject({ ok: true });
    expect(fake.callsTo("loans", "update")[0].values).toMatchObject({ end_reason: "started", reading_id: "reading-7" });
  });
});
