import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COVER_COPY } from "@/lib/covers/copy";
import type { GcdIssue } from "@/lib/resolution/providers/gcd";
import { createFakeSupabase } from "@/lib/testing/fake-supabase";
import { shareCover } from "./cover-share-actions";

let fake = createFakeSupabase();
let gcdRows: GcdIssue[] = [];
const isActionAllowed = vi.fn(async () => true);
const storageCopy = vi.fn(async () => ({ error: null }));

vi.mock("@/lib/supabase/server", () => ({ getSessionOrError: async () => ({ supabase: fake.client, user: { id: "user-1" } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/resolution/lookup-rate-limit", () => ({ isActionAllowed: () => isActionAllowed(), LOOKUP_RATE_LIMIT_MESSAGE: "quota" }));
vi.mock("@/lib/resolution/providers/gcd", () => ({ createGcdProvider: () => ({ findIssuesByBarcode: async () => gcdRows }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ copy: storageCopy, getPublicUrl: () => ({ data: { publicUrl: "https://x.supabase.co/storage/v1/object/public/covers/shared/c.webp" } }) }) },
  }),
}));

const issue = (gcdId: number, number: string): GcdIssue => ({
  gcdId,
  barcode: "761941341743",
  seriesId: 42,
  number,
  pageCount: null,
  isbn: null,
  title: null,
  onSaleDate: null,
  keyDate: null,
});

describe("shareCover — un UPC nu de série n'alimente pas le pool (#399)", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    gcdRows = [];
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    isActionAllowed.mockClear();
    storageCopy.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refusé avant le quota et la copie : la couverture reste au livre", async () => {
    gcdRows = [issue(1, "1"), issue(2, "2")];
    fake.queue("books", "select", {
      data: { barcode_raw: "761941341743", cover_url: "https://x.supabase.co/storage/v1/object/public/covers/user-1/b.webp" },
    });
    expect(await shareCover("book-1")).toEqual({ ok: false, error: COVER_COPY.seriesLevelBarcode });
    expect(isActionAllowed).not.toHaveBeenCalled();
    expect(storageCopy).not.toHaveBeenCalled();
    expect(fake.callsTo("cover_contributions", "upsert")).toHaveLength(0);
  });

  it("propre à un fascicule : la copie part dans le dossier commun", async () => {
    gcdRows = [issue(1, "1")];
    fake.queue("books", "select", {
      data: { barcode_raw: "761941341743", cover_url: "https://x.supabase.co/storage/v1/object/public/covers/user-1/b.webp" },
    });
    expect(await shareCover("book-1", { silent: true })).toEqual({ ok: true, shared: true });
    expect(storageCopy).toHaveBeenCalledWith("user-1/b.webp", expect.stringMatching(/^shared\/761941341743\//));
    expect(fake.callsTo("cover_contributions", "upsert")[0].values).toMatchObject({ barcode: "761941341743" });
  });
});
