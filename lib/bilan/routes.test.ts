import { describe, expect, it } from "vitest";
import { bilanMonthHref, parseBilanMonth } from "./routes";

describe("les adresses du Bilan (#372)", () => {
  it("le raccourci du palmarès ouvre le mois et vise la section reveal", () => {
    expect(bilanMonthHref("2026-12", { toReveal: true })).toBe("/bilan?mois=2026-12#reveler");
    expect(bilanMonthHref("2026-12")).toBe("/bilan?mois=2026-12");
  });

  it("?mois= n'accepte qu'un vrai mois — tout le reste retombe sur le mois courant", () => {
    expect(parseBilanMonth("2026-12")).toBe("2026-12");
    expect(parseBilanMonth(undefined)).toBeNull();
    expect(parseBilanMonth("2026-13")).toBeNull();
    expect(parseBilanMonth("2026-00")).toBeNull();
    expect(parseBilanMonth("décembre")).toBeNull();
    expect(parseBilanMonth("2026-12-01")).toBeNull();
  });
});
