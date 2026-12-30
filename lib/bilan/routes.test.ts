import { describe, expect, it } from "vitest";
import { bilanMonthHref, bilanMonthPinQuery, bilanMonthQuery, deviceDayQuery, openingBilanMonth, parseBilanMonth } from "./routes";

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

describe("deviceDayQuery (#333, item 11) — le jour de l'appareil rejoint le serveur", () => {
  it("rien à faire tant que l'appareil n'est pas connu, ou qu'il est d'accord avec la vue", () => {
    expect(deviceDayQuery("?vue=stats", null, "2026-12-31")).toBeNull();
    expect(deviceDayQuery("?vue=stats", "2026-12-31", "2026-12-31")).toBeNull();
  });

  it("un appareil dans un autre jour pose ?jour=, en gardant la query", () => {
    expect(deviceDayQuery("?vue=stats", "2027-01-01", "2026-12-31")).toBe("vue=stats&jour=2027-01-01");
    // Un ?jour= périmé (lien gardé) est remplacé, pas doublé.
    expect(deviceDayQuery("?vue=stats&jour=2026-11-02", "2027-01-01", "2026-12-31")).toBe("vue=stats&jour=2027-01-01");
  });

  it("un jour que l'URL porte déjà n'est pas renvoyé : le serveur l'a refusé, pas de boucle (rechargement compris)", () => {
    expect(deviceDayQuery("?vue=stats&jour=1999-01-01", "1999-01-01", "2026-12-31")).toBeNull();
    // Minuit passé depuis : le nouveau jour se tente.
    expect(deviceDayQuery("?vue=stats&jour=2026-12-30", "2027-01-01", "2026-12-31")).toBe("vue=stats&jour=2027-01-01");
  });
});

describe("bilanMonthPinQuery — le mois affiché s'épingle dans l'URL (#409, B1)", () => {
  it("épinglé dès que l'appareil et la vue sont d'accord, le reste de la query gardé", () => {
    expect(bilanMonthPinQuery("", "2026-12", "2026-12-31", "2026-12-31")).toBe("mois=2026-12");
    expect(bilanMonthPinQuery("?jour=2026-12-31", "2026-12", "2026-12-31", "2026-12-31")).toBe("jour=2026-12-31&mois=2026-12");
  });

  it("pas avant : l'appareil inconnu, ou dans un autre jour (il s'ouvre d'abord sur SON mois)", () => {
    expect(bilanMonthPinQuery("", "2027-01", null, "2027-01-01")).toBeNull();
    expect(bilanMonthPinQuery("", "2027-01", "2026-12-31", "2027-01-01")).toBeNull();
  });

  it("un mois déjà épinglé n'est jamais écrasé", () => {
    expect(bilanMonthPinQuery("?mois=2026-10", "2026-10", "2026-12-31", "2026-12-31")).toBeNull();
  });
});

describe("bilanMonthQuery — changer de mois garde le reste de la query", () => {
  it("le jour de l'appareil et le volet survivent ; le mois est remplacé", () => {
    expect(bilanMonthQuery("?jour=2027-01-01&mois=2026-12", "2026-11")).toBe("jour=2027-01-01&mois=2026-11");
    expect(bilanMonthQuery("", "2026-11")).toBe("mois=2026-11");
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
