import { describe, expect, it } from "vitest";
import { deriveWishlist, type WishlistRow } from "./derive-wishlist";

const wishRow = (overrides: Partial<WishlistRow> = {}, book: Partial<NonNullable<WishlistRow["books"]>> = {}): WishlistRow => ({
  id: "wish-1",
  origin: "scan",
  wished_at: "2026-12-01",
  closed_at: null,
  deleted_at: null,
  books: {
    id: "book-1",
    title: "Blacksad",
    series_name: "Blacksad",
    issue_number: "1",
    category: "bd",
    cover_url: null,
    authors: null,
    publisher: "Dargaud",
    deleted_at: null,
    readings: [],
    ...book,
  },
  ...overrides,
});

describe("deriveWishlist (#384)", () => {
  it("une envie ouverte devient une ligne du segment, fiche à plat", () => {
    expect(deriveWishlist([wishRow()])).toEqual([
      {
        wishId: "wish-1",
        bookId: "book-1",
        title: "Blacksad",
        seriesName: "Blacksad",
        issueNumber: "1",
        category: "bd",
        coverUrl: null,
        authors: null,
        publisher: "Dargaud",
        origin: "scan",
        wishedAt: "2026-12-01",
        readings: [],
      },
    ]);
  });

  it("écarte les envies closes, retirées et celles d'une fiche supprimée (défense en profondeur)", () => {
    const entries = deriveWishlist([
      wishRow({ id: "closed", closed_at: "2026-12-10T10:00:00Z" }),
      wishRow({ id: "deleted", deleted_at: "2026-12-10T10:00:00Z" }),
      wishRow({ id: "dead-book" }, { deleted_at: "2026-12-10T10:00:00Z" }),
      wishRow({ id: "no-book", books: null }),
      wishRow({ id: "alive" }),
    ]);
    expect(entries.map((entry) => entry.wishId)).toEqual(["alive"]);
  });

  it("le repérage le plus récent d'abord, puis le titre à égalité", () => {
    const entries = deriveWishlist([
      wishRow({ id: "old", wished_at: "2026-11-02" }, { title: "Asterix" }),
      wishRow({ id: "b", wished_at: "2026-12-20" }, { title: "Zaï Zaï Zaï Zaï" }),
      wishRow({ id: "a", wished_at: "2026-12-20" }, { title: "Élan" }),
    ]);
    expect(entries.map((entry) => entry.wishId)).toEqual(["a", "b", "old"]);
  });

  it("porte les lectures de la fiche (le coût d'achat en dépend), [] quand l'embed est vide", () => {
    const reading = { status: "finished" as const, started_at: null, finished_at: "2026-10-01", deleted_at: null };
    expect(deriveWishlist([wishRow({}, { readings: [reading] })])[0].readings).toEqual([reading]);
    expect(deriveWishlist([wishRow({}, { readings: null })])[0].readings).toEqual([]);
  });

  it("ne mute pas les lignes reçues", () => {
    const rows = [wishRow({ id: "x", wished_at: "2026-01-01" }), wishRow({ id: "y", wished_at: "2026-02-01" })];
    deriveWishlist(rows);
    expect(rows.map((row) => row.id)).toEqual(["x", "y"]);
  });
});
