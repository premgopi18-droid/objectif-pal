import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GcdIssue } from "@/lib/resolution/providers/gcd";
import type { ResolvedBook, ScanLookupResult } from "@/lib/resolution/types";
import { loadPoolContributions, withContributionCover } from "./contributions";

const book: ResolvedBook = {
  title: "T",
  seriesName: null,
  issueNumber: null,
  seriesRef: null,
  authors: null,
  publisher: null,
  pageCount: null,
  publishedDate: null,
  coverUrl: null,
  suggestedCategory: "bd",
  source: "bnf",
  sourceId: null,
  barcodeType: "isbn",
  barcode: "9782070342266",
  isbn: "9782070342266",
};
const SHARED = "https://x.supabase.co/storage/v1/object/public/covers/shared/9782070342266/a.webp";

describe("withContributionCover (#278) — proposée par défaut seulement quand la cascade n'a rien", () => {
  it("un livre résolu SANS couverture prend la contribution", () => {
    const result = withContributionCover({ kind: "resolved", book }, SHARED);
    expect(result.kind === "resolved" && result.book.coverUrl).toBe(SHARED);
  });

  it("un livre résolu AVEC couverture garde la sienne", () => {
    const result = withContributionCover({ kind: "resolved", book: { ...book, coverUrl: "https://static.metron.cloud/a.jpg" } }, SHARED);
    expect(result.kind === "resolved" && result.book.coverUrl).toBe("https://static.metron.cloud/a.jpg");
  });

  it("un introuvable sans image prend la contribution ; avec image, la garde", () => {
    expect(withContributionCover({ kind: "not-found", coverUrl: null }, SHARED)).toEqual({ kind: "not-found", coverUrl: SHARED });
    expect(withContributionCover({ kind: "not-found", coverUrl: "https://images.epagine.fr/x.jpg" }, SHARED)).toEqual({ kind: "not-found", coverUrl: "https://images.epagine.fr/x.jpg" });
  });

  it("sans contribution, ou sur un pick, rien ne change", () => {
    const pick: ScanLookupResult = { kind: "pick-series", candidates: [] };
    expect(withContributionCover(pick, SHARED)).toBe(pick);
    const bare = { kind: "resolved" as const, book };
    expect(withContributionCover(bare, null)).toBe(bare);
  });
});

describe("loadPoolContributions — la porte de lecture du pool (#278, #399)", () => {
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
  const OTHER_HOST = "https://evil.example/a.webp";
  // `isSharedCoverUrl` reconnaît le dossier commun sur l'URL du projet.
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co"));
  afterEach(() => vi.unstubAllEnvs());

  /** Le client session réduit à la RPC du pool. */
  function sessionWith(rows: { cover_url: string; contributor_label: string | null }[]) {
    const rpc = vi.fn(async () => ({ data: rows, error: null }));
    return { client: { rpc } as unknown as Parameters<typeof loadPoolContributions>[0], rpc };
  }

  it("un ISBN lit le pool, sans GCD, et seule une URL du dossier commun passe", async () => {
    const { client, rpc } = sessionWith([
      { cover_url: OTHER_HOST, contributor_label: null },
      { cover_url: SHARED, contributor_label: "léna" },
    ]);
    const gcd = { findIssuesByBarcode: vi.fn(async () => []) };
    expect(await loadPoolContributions(client, "9782070342266", gcd)).toEqual([{ cover_url: SHARED, contributor_label: "léna" }]);
    expect(rpc).toHaveBeenCalledWith("get_cover_contributions", { target_barcode: "9782070342266" });
    expect(gcd.findIssuesByBarcode).not.toHaveBeenCalled();
  });

  it("un UPC nu de série ne lit rien — la RPC n'est même pas appelée", async () => {
    const { client, rpc } = sessionWith([{ cover_url: SHARED, contributor_label: null }]);
    const gcd = { findIssuesByBarcode: vi.fn(async () => [issue(1, "1"), issue(2, "2")]) };
    expect(await loadPoolContributions(client, "0761941341743", gcd)).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("un UPC nu propre à un fascicule lit le pool sous sa forme imprimée", async () => {
    const { client, rpc } = sessionWith([{ cover_url: SHARED, contributor_label: null }]);
    const gcd = { findIssuesByBarcode: vi.fn(async () => [issue(1, "1")]) };
    expect(await loadPoolContributions(client, "0761941341743", gcd)).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith("get_cover_contributions", { target_barcode: "761941341743" });
  });
});
