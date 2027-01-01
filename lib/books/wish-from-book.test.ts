import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { localToday } from "@/lib/dates";
import { WISHLIST_COPY } from "@/lib/wishlist/copy";
import { GENERIC_ERROR_MESSAGE } from "./errors";
import { recordWishFromBook } from "./wishlist-actions";

/** « ♡ Je veux l'avoir » (#439) : un emprunt qui a plu devient une envie, sur la fiche qui existe déjà. */

let fake = createFakeSupabase();
vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const activeOwnership = { id: "o-1", owned_since: null, disposed_at: null, deleted_at: null, declared_at: "2026-01-01T12:00:00Z", reopened_after: null };

beforeEach(() => {
  fake = createFakeSupabase();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("recordWishFromBook (#439)", () => {
  it("note l'envie sur la fiche, origine `loan`, datée du jour donné", async () => {
    fake.queue("books", "select", { data: { id: "book-1" } });
    const today = localToday();
    expect(await recordWishFromBook("book-1", today)).toEqual({ ok: true });
    const [insert] = fake.callsTo("wishlist_items", "insert");
    expect(insert.values).toEqual({ user_id: "user-1", book_id: "book-1", origin: "loan", wished_at: today });
    // La fiche est cherchée chez SOI seulement (review #441) : la RLS n'est pas le seul rempart.
    const [lookup] = fake.callsTo("books", "select");
    expect(lookup.filters).toContainEqual(["eq", "user_id", "user-1"]);
    expect(lookup.filters).toContainEqual(["is", "deleted_at", null]);
  });

  it("refuse un livre à soi, sans rien écrire", async () => {
    fake.queue("books", "select", { data: { id: "book-1" } });
    fake.queue("ownerships", "select", { data: [activeOwnership] });
    expect(await recordWishFromBook("book-1", localToday())).toEqual({ ok: false, error: WISHLIST_COPY.alreadyOwned });
    expect(fake.callsTo("wishlist_items", "insert")).toHaveLength(0);
  });

  it("une envie déjà ouverte se dit doucement", async () => {
    fake.queue("books", "select", { data: { id: "book-1" } });
    fake.queue("wishlist_items", "insert", { error: { message: "duplicate key", code: "23505" } });
    expect(await recordWishFromBook("book-1", localToday())).toEqual({ ok: false, error: WISHLIST_COPY.alreadyWished });
  });

  it("une fiche introuvable (d'un autre, retirée) ou un mois clos : refus, aucune écriture", async () => {
    expect(await recordWishFromBook("book-x", localToday())).toEqual({ ok: false, error: GENERIC_ERROR_MESSAGE });
    expect(await recordWishFromBook("book-1", "2020-01-01")).toEqual({ ok: false, error: WISHLIST_COPY.wishedAtOutOfMonth });
    expect(fake.callsTo("wishlist_items", "insert")).toHaveLength(0);
  });
});
