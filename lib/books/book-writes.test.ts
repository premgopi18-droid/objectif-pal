import { describe, expect, it, vi } from "vitest";
import type { BookInput } from "@/lib/books/actions";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { adoptScannedCode, findOrCreateBook, withCanonicalBarcode, type SessionSupabaseClient } from "./book-writes";

// Le lien au référentiel de séries n'est pas l'objet de ces tests.
vi.mock("@/lib/series/link", () => ({ findOrCreateSeriesId: async () => null }));

const input = (barcodeRaw: string | null): BookInput => ({
  title: "Nightwing #1",
  seriesName: "Nightwing",
  issueNumber: "1",
  authors: null,
  publisher: "DC",
  pageCount: null,
  coverUrl: null,
  category: "issue",
  barcodeRaw,
  barcodeType: "upc",
  isbn: null,
  metadataSource: "gcd",
  metadataSourceId: "1",
});

const asClient = (fake: ReturnType<typeof createFakeSupabase>) => fake.client as unknown as SessionSupabaseClient;

/** La fiche d'une envie SANS code, telle que `adoptScannedCode` la relit. */
const codelessWishBook = {
  title: "Nightwing 1",
  category: "issue",
  series_name: null,
  series_id: null,
  issue_number: null,
  authors: null,
  publisher: null,
  page_count: null,
  isbn: null,
  cover_url: null,
  published_date: null,
};

describe("withCanonicalBarcode (#397)", () => {
  it("rend le code sous la forme du routeur, sans le zéro de tête de zxing", () => {
    expect(withCanonicalBarcode(input("076194134174312321")).barcodeRaw).toBe("76194134174312321");
  });

  it("idempotente : un code déjà canonique qui commence par 0 reste entier (review #398, I1)", () => {
    expect(withCanonicalBarcode(input("07447016502600111")).barcodeRaw).toBe("07447016502600111");
  });

  it("laisse une saisie sans code telle quelle", () => {
    const withoutCode = input(null);
    expect(withCanonicalBarcode(withoutCode)).toBe(withoutCode);
  });
});

describe("findOrCreateBook — un code, une forme stockée (#397)", () => {
  it("la dédup cherche, et l'écriture stocke, la forme du routeur (préfixe compris)", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "insert", { data: { id: "created" } });
    await findOrCreateBook(asClient(fake), "user-1", input("076194134174312321"));
    expect(fake.callsTo("books", "select")[0].filters).toContainEqual(["eq", "barcode_raw", "76194134174312321"]);
    expect(fake.callsTo("books", "insert")[0].values).toMatchObject({
      barcode_raw: "76194134174312321",
      barcode_prefix: "761941341743",
    });
  });

  it("le code brut du scanner retrouve la fiche stockée sous la forme imprimée", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "select", { data: { id: "book-1" } });
    const result = await findOrCreateBook(asClient(fake), "user-1", input("0761941341743"));
    expect(fake.callsTo("books", "select")[0].filters).toContainEqual(["eq", "barcode_raw", "761941341743"]);
    expect(result).toEqual({ bookId: "book-1", alreadyExisted: true });
    expect(fake.callsTo("books", "insert")).toHaveLength(0);
  });

  it("le code STOCKÉ d'une fiche, renvoyé au rescan, la retrouve tel quel (review #398, I1)", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "select", { data: { id: "book-titan" } });
    await findOrCreateBook(asClient(fake), "user-1", input("07447016502600111"));
    expect(fake.callsTo("books", "select")[0].filters).toContainEqual(["eq", "barcode_raw", "07447016502600111"]);
  });
});

describe("adoptScannedCode — l'envie rapprochée reçoit le code canonique (#393, #397)", () => {
  it("cherche le détenteur et écrit sous la forme du routeur", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "select", { data: codelessWishBook }); // la fiche de l'envie
    fake.queue("books", "select", { data: null }); // personne ne porte le code
    fake.queue("books", "update", { count: 1 });
    const result = await adoptScannedCode(asClient(fake), "user-1", "wish-book", { ...input("076194134174312321"), barcodeRaw: "076194134174312321" });
    expect(result).toEqual({ ok: true });
    expect(fake.callsTo("books", "select")[1].filters).toContainEqual(["eq", "barcode_raw", "76194134174312321"]);
    expect(fake.callsTo("books", "update")[0].values).toMatchObject({
      barcode_raw: "76194134174312321",
      barcode_prefix: "761941341743",
      title: "Nightwing 1", // le titre de l'envie fait foi (règle de merge_books)
    });
  });

  it("une fiche supprimée cède son code avant l'attache (review #396, M3)", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "select", { data: codelessWishBook });
    fake.queue("books", "select", { data: { id: "deleted-book", deleted_at: "2026-12-01T00:00:00Z" } });
    fake.queue("books", "update", { count: 1 }); // le code cédé
    fake.queue("books", "update", { count: 1 }); // l'attache
    const result = await adoptScannedCode(asClient(fake), "user-1", "wish-book", { ...input("0761941341743"), barcodeRaw: "0761941341743" });
    expect(result).toEqual({ ok: true });
    const [release, attach] = fake.callsTo("books", "update");
    expect(release.values).toEqual({ barcode_raw: null, barcode_type: null, barcode_prefix: null });
    expect(release.filters).toContainEqual(["eq", "id", "deleted-book"]);
    expect(attach.values).toMatchObject({ barcode_raw: "761941341743" });
  });

  it("une fiche VIVANTE qui porte le code : refus, rien n'est écrit", async () => {
    const fake = createFakeSupabase();
    fake.queue("books", "select", { data: codelessWishBook });
    fake.queue("books", "select", { data: { id: "live-book", deleted_at: null } });
    const result = await adoptScannedCode(asClient(fake), "user-1", "wish-book", { ...input("0761941341743"), barcodeRaw: "0761941341743" });
    expect(result).toEqual({ ok: false, reason: "code-taken" });
    expect(fake.callsTo("books", "update")).toHaveLength(0);
  });
});
