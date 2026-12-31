import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import type { SessionSupabaseClient } from "@/lib/books/book-writes";
import { batchesOf, JOURNAL_LOANS_BATCH_SIZE, journalLoansOf, loadJournalLoans, type JournalLoanBookRow } from "./journal-loans";

const borrowedBook = (overrides: Partial<JournalLoanBookRow> = {}): JournalLoanBookRow => ({
  id: "book-1",
  purchases: [],
  readings: [{ status: "finished", started_at: null, finished_at: "2026-12-01", deleted_at: null }],
  ownerships: [],
  wishlist_items: [],
  ...overrides,
});
const loan = { reading_id: "reading-1", book_id: "book-1", lender_kind: "library" as const, lender_name: "Faidherbe" };

describe("batchesOf — les identifiants par lots", () => {
  it("découpe sans rien perdre, le dernier lot plus court ; rien pour une liste vide", () => {
    expect(batchesOf(["a", "b", "c", "d", "e"], 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
    expect(batchesOf([], 2)).toEqual([]);
  });
});

describe("journalLoansOf — les lectures empruntées du Journal (#439)", () => {
  it("donne la source, et propose « ♡ » sur un livre qui n'est pas à soi et sans envie ouverte", () => {
    expect(journalLoansOf([loan], [borrowedBook()]).get("reading-1")).toEqual({
      lender: { kind: "library", name: "Faidherbe" },
      canWish: true,
    });
  });

  it("pas de « ♡ » sur un livre à soi, ni sur un livre qui a déjà une envie ouverte ; une envie close ne compte pas", () => {
    const owned = borrowedBook({ purchases: [{ purchased_at: "2026-12-10", deleted_at: null }] });
    expect(journalLoansOf([loan], [owned]).get("reading-1")?.canWish).toBe(false);
    const wished = borrowedBook({ wishlist_items: [{ closed_at: null, deleted_at: null }] });
    expect(journalLoansOf([loan], [wished]).get("reading-1")?.canWish).toBe(false);
    const closedWish = borrowedBook({ wishlist_items: [{ closed_at: "2026-12-02T00:00:00Z", deleted_at: null }] });
    expect(journalLoansOf([loan], [closedWish]).get("reading-1")?.canWish).toBe(true);
  });

  it("un livre qu'on n'a pas pu relire garde sa source, sans « ♡ » ; un emprunt sans lecture est ignoré", () => {
    const map = journalLoansOf([loan, { ...loan, reading_id: null }], []);
    expect([...map.keys()]).toEqual(["reading-1"]);
    expect(map.get("reading-1")?.canWish).toBe(false);
  });
});

describe("loadJournalLoans — la lecture par lots, qui ne bloque jamais la page (review #441)", () => {
  let fake = createFakeSupabase();
  const client = () => fake.client as unknown as SessionSupabaseClient;
  const readingIds = (count: number) => Array.from({ length: count }, (_, index) => `reading-${index + 1}`);

  beforeEach(() => {
    fake = createFakeSupabase();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("interroge par lots de 200, filtrés sur l'utilisateur, puis l'inventaire des seuls livres empruntés", async () => {
    fake.queue("loans", "select", { data: [loan] });
    fake.queue("loans", "select", { data: [] });
    fake.queue("books", "select", { data: [borrowedBook()] });
    const result = await loadJournalLoans(client(), "user-1", readingIds(JOURNAL_LOANS_BATCH_SIZE + 50));

    const loanCalls = fake.callsTo("loans", "select");
    expect(loanCalls.map((call) => (call.filters.find(([method]) => method === "in")?.[2] as string[]).length)).toEqual([
      JOURNAL_LOANS_BATCH_SIZE,
      50,
    ]);
    for (const call of loanCalls) expect(call.filters).toContainEqual(["eq", "user_id", "user-1"]);
    const [booksCall] = fake.callsTo("books", "select");
    expect(booksCall.filters).toContainEqual(["eq", "user_id", "user-1"]);
    expect(booksCall.filters).toContainEqual(["in", "id", ["book-1"]]);
    expect(result.get("reading-1")).toEqual({ lender: { kind: "library", name: "Faidherbe" }, canWish: true });
  });

  it("aucun emprunt : pas de requête d'inventaire", async () => {
    expect((await loadJournalLoans(client(), "user-1", readingIds(3))).size).toBe(0);
    expect(fake.callsTo("books", "select")).toHaveLength(0);
  });

  it("un lot d'emprunts en erreur : le Journal s'affiche sans les sources", async () => {
    fake.queue("loans", "select", { data: [loan] });
    fake.queue("loans", "select", { error: { message: "boom" } });
    expect((await loadJournalLoans(client(), "user-1", readingIds(JOURNAL_LOANS_BATCH_SIZE + 1))).size).toBe(0);
    expect(fake.callsTo("books", "select")).toHaveLength(0);
  });

  it("l'inventaire en erreur : les sources restent, seul « ♡ » se tait", async () => {
    fake.queue("loans", "select", { data: [loan] });
    fake.queue("books", "select", { error: { message: "boom" } });
    expect((await loadJournalLoans(client(), "user-1", ["reading-1"])).get("reading-1")).toEqual({
      lender: { kind: "library", name: "Faidherbe" },
      canWish: false,
    });
  });
});
