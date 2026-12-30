import { describe, expect, it } from "vitest";
import { segmentQuery } from "./segment-nav";

describe("segmentQuery — la query d'une bascule de volet", () => {
  it("seuls ?vue= et les paramètres gardés survivent", () => {
    expect(segmentQuery("?vue=stats&jour=2027-01-01&mois=2026-11", "bilan", ["jour"])).toBe("vue=bilan&jour=2027-01-01");
    expect(segmentQuery("?vue=tous&q=asterix", "pile", [])).toBe("vue=pile");
  });

  it("un paramètre gardé absent de la query n'apparaît pas", () => {
    expect(segmentQuery("", "stats", ["jour"])).toBe("vue=stats");
  });
});
