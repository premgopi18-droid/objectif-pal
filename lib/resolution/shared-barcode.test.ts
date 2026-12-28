import { describe, expect, it, vi } from "vitest";
import type { GcdIssue } from "./providers/gcd";
import { countDistinctIssues, gcdLookupCodes, isShareableBarcode } from "./shared-barcode";

const row = (overrides: Partial<GcdIssue> = {}): GcdIssue => ({
  gcdId: 1,
  barcode: "761941341743",
  seriesId: 42,
  number: "1",
  pageCount: null,
  isbn: null,
  title: null,
  onSaleDate: null,
  keyDate: null,
  ...overrides,
});

const gcdWith = (rows: GcdIssue[]) => ({ findIssuesByBarcode: vi.fn(async () => rows) });

describe("countDistinctIssues — une série, un numéro (#399)", () => {
  it("les variantes d'un même numéro comptent une fois ; deux numéros ou deux séries, deux", () => {
    expect(countDistinctIssues([row({ gcdId: 1 }), row({ gcdId: 2, barcode: "0761941341743" })])).toBe(1);
    expect(countDistinctIssues([row(), row({ gcdId: 2, number: "2" })])).toBe(2);
    expect(countDistinctIssues([row(), row({ gcdId: 2, seriesId: 43 })])).toBe(2);
    expect(countDistinctIssues([])).toBe(0);
    // Sans numéro (review #400, M3) : chacun compte pour lui-même.
    expect(countDistinctIssues([row({ number: "[nn]" }), row({ gcdId: 2, number: "[nn]" })])).toBe(2);
    expect(countDistinctIssues([row({ number: "" }), row({ gcdId: 1, number: "", barcode: "0761941341743" })])).toBe(1);
  });
});

describe("isShareableBarcode — qui entre dans le partagé (#399)", () => {
  it("un ISBN ou un UPC complet est admis sans interroger GCD", async () => {
    const gcd = gcdWith([]);
    expect(await isShareableBarcode("9782070342266", gcd)).toBe(true);
    expect(await isShareableBarcode("76194134174312311", gcd)).toBe(true);
    expect(gcd.findIssuesByBarcode).not.toHaveBeenCalled();
  });

  it("un UPC nu est admis s'il ne désigne qu'UN fascicule, cherché sous ses deux formes", async () => {
    const gcd = gcdWith([row(), row({ gcdId: 2, barcode: "0761941341743" })]);
    expect(await isShareableBarcode("761941341743", gcd)).toBe(true);
    expect(gcd.findIssuesByBarcode).toHaveBeenCalledWith(gcdLookupCodes("761941341743", "761941341743"));
    expect(gcdLookupCodes("761941341743", "761941341743")).toEqual(["761941341743", "0761941341743"]);
  });

  it("un UPC nu de série (plusieurs numéros), inconnu de GCD, ou une panne : refusé", async () => {
    expect(await isShareableBarcode("761941341743", gcdWith([row(), row({ gcdId: 2, number: "2" })]))).toBe(false);
    expect(await isShareableBarcode("761941341743", gcdWith([]))).toBe(false);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = { findIssuesByBarcode: vi.fn(async () => Promise.reject(new Error("base indisponible"))) };
    expect(await isShareableBarcode("761941341743", failing)).toBe(false);
    errorSpy.mockRestore();
  });

  it("un UPC à 14 chiffres compte aussi les lignes de sa base (review #400, M1)", async () => {
    const gcd = gcdWith([row(), row({ gcdId: 2, number: "2" })]);
    expect(await isShareableBarcode("76194134174301", gcd)).toBe(false);
    expect(gcd.findIssuesByBarcode).toHaveBeenCalledWith(["76194134174301", "076194134174301", "761941341743", "0761941341743"]);
  });

  it("la forme zxing d'un UPC nu passe par la même règle ; un code invalide est refusé", async () => {
    const gcd = gcdWith([row(), row({ gcdId: 2, number: "2" })]);
    expect(await isShareableBarcode("0761941341743", gcd)).toBe(false);
    expect(gcd.findIssuesByBarcode).toHaveBeenCalledWith(["761941341743", "0761941341743"]);
    expect(await isShareableBarcode("12", gcdWith([]))).toBe(false);
  });
});
