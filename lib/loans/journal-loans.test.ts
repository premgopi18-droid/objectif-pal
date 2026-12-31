import { describe, expect, it } from "vitest";
import { batchesOf, journalLoansOf, type JournalLoanBookRow } from "./journal-loans";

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
