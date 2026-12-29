import { describe, expect, it } from "vitest";
import { bilanMonthHref, openingBilanMonth, parseBilanMonth } from "./routes";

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

describe("openingBilanMonth (#408) — le mois d'ouverture du Bilan", () => {
  it("un ?mois= passé l'emporte sur le mois courant", () => {
    expect(openingBilanMonth("2026-12", "2027-01")).toBe("2026-12");
  });

  it("sans ?mois=, le mois courant", () => {
    expect(openingBilanMonth(null, "2027-01")).toBe("2027-01");
  });

  it("un ?mois= courant ou futur retombe sur le mois courant (jamais un mois à venir)", () => {
    expect(openingBilanMonth("2027-01", "2027-01")).toBe("2027-01");
    expect(openingBilanMonth("2027-02", "2027-01")).toBe("2027-01");
  });

  it("à l'hydratation la nuit du 1ᵉʳ, un appareil encore en décembre (Montréal) ouvre décembre", () => {
    // Le serveur a rendu janvier (Paris) ; l'appareil corrige juste après.
    expect(openingBilanMonth(null, "2026-12")).toBe("2026-12");
  });
});
