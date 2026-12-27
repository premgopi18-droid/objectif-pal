import { describe, expect, it, vi } from "vitest";
import type { BookInput } from "@/lib/books/actions";
import { findOrCreateBook, withCanonicalBarcode, type SessionSupabaseClient } from "./book-writes";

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

/**
 * Un client Supabase réduit à ce que `findOrCreateBook` appelle : il note les
 * filtres de la recherche de dédup et la ligne insérée, et rend `existing`.
 */
function fakeSupabase(existing: { id: string } | null) {
  const filters: [string, unknown][] = [];
  const inserted: Record<string, unknown>[] = [];
  const updated: Record<string, unknown>[] = [];
  const lookup = {
    eq(column: string, value: unknown) {
      filters.push([column, value]);
      return lookup;
    },
    maybeSingle: async () => ({ data: existing, error: null }),
  };
  const client = {
    from: () => ({
      select: () => lookup,
      insert(row: Record<string, unknown>) {
        inserted.push(row);
        return { select: () => ({ single: async () => ({ data: { id: "created" }, error: null }) }) };
      },
      update(row: Record<string, unknown>) {
        updated.push(row);
        return { eq: async () => ({ error: null }) };
      },
    }),
  };
  return { client: client as unknown as SessionSupabaseClient, filters, inserted, updated };
}

describe("withCanonicalBarcode (#397)", () => {
  it("rend le code sous la forme du routeur, sans le zéro de tête de zxing", () => {
    expect(withCanonicalBarcode(input("076194134174312321")).barcodeRaw).toBe("76194134174312321");
  });

  it("laisse une saisie sans code telle quelle", () => {
    const withoutCode = input(null);
    expect(withCanonicalBarcode(withoutCode)).toBe(withoutCode);
  });
});

describe("findOrCreateBook — un code, une forme stockée (#397)", () => {
  it("la dédup cherche, et l'écriture stocke, la forme du routeur (préfixe compris)", async () => {
    const supabase = fakeSupabase(null);
    await findOrCreateBook(supabase.client, "user-1", input("076194134174312321"));
    expect(supabase.filters).toContainEqual(["barcode_raw", "76194134174312321"]);
    expect(supabase.inserted[0]).toMatchObject({ barcode_raw: "76194134174312321", barcode_prefix: "761941341743" });
  });

  it("le code brut du scanner retrouve la fiche stockée sous la forme imprimée", async () => {
    const supabase = fakeSupabase({ id: "book-1" });
    const result = await findOrCreateBook(supabase.client, "user-1", input("0761941341743"));
    expect(supabase.filters).toContainEqual(["barcode_raw", "761941341743"]);
    expect(result).toEqual({ bookId: "book-1", alreadyExisted: true });
    expect(supabase.inserted).toHaveLength(0);
  });
});
