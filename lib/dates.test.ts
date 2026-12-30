import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addMonths,
  earliestCurrentDay,
  earliestCurrentMonth,
  latestCurrentDay,
  viewDayOf,
  appDateOfTimestamp,
  appToday,
  compareIsoDates,
  daysBetween,
  localMonthOfTimestamp,
  isValidIsoDate,
  localToday,
  monthsBetween,
} from "./dates";

/**
 * Les dates « calendrier » — tout est arithmétique de chaînes, donc tout est
 * déterministe. Le point sensible : `addMonths` fait du modulo (les passages
 * d'année dans les deux sens), c'est lui qui mérite le plus de cas.
 */

describe("addMonths — l'arithmétique modulo des mois", () => {
  it("avance dans la même année", () => {
    expect(addMonths("2026-03", 4)).toBe("2026-07");
  });

  it("recule dans la même année", () => {
    expect(addMonths("2026-07", -5)).toBe("2026-02");
  });

  it("décembre + 1 passe à janvier de l'année suivante", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
  });

  it("janvier − 1 revient à décembre de l'année précédente", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("traverse plusieurs années en avant", () => {
    expect(addMonths("2026-07", 30)).toBe("2029-01");
  });

  it("traverse plusieurs années en arrière (le double modulo protège du négatif)", () => {
    expect(addMonths("2026-02", -26)).toBe("2023-12");
  });

  it("un offset nul rend le mois inchangé", () => {
    expect(addMonths("2026-07", 0)).toBe("2026-07");
  });

  it("garde le zéro de tête des mois à un chiffre", () => {
    expect(addMonths("2026-08", 1)).toBe("2026-09");
    expect(addMonths("2026-10", -1)).toBe("2026-09");
  });
});

describe("isValidIsoDate — le garde des Server Actions", () => {
  it.each(["2026-07-14", "1999-01-01", "2026-12-31", "2024-02-29"])("accepte %s", (value) => {
    expect(isValidIsoDate(value)).toBe(true);
  });

  it.each([
    ["", "la chaîne vide"],
    ["14/07/2026", "le format français"],
    ["2026-7-14", "un mois sans zéro de tête"],
    ["2026-07", "un mois seul"],
    ["2026-07-14T00:00:00Z", "un timestamp ISO complet"],
    ["demain", "du texte libre"],
  ])("refuse %s (%s)", (value) => {
    expect(isValidIsoDate(value)).toBe(false);
  });

  it.each([
    ["2026-13-45", "un mois et un jour hors bornes"],
    ["2026-02-30", "le 30 février"],
    ["2026-02-29", "le 29 février d'une année non bissextile"],
    ["2026-00-10", "un mois zéro"],
    ["2026-01-00", "un jour zéro"],
  ])("borne le calendrier — refuse %s (%s)", (value) => {
    expect(isValidIsoDate(value)).toBe(false);
  });
});

describe("localToday — la date LOCALE de l'appareil", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rend la date locale au format YYYY-MM-DD, zéros de tête compris", () => {
    vi.useFakeTimers();
    // Construit en heure LOCALE : le test ne dépend pas du fuseau de la machine.
    vi.setSystemTime(new Date(2026, 2, 5, 9, 30));
    expect(localToday()).toBe("2026-03-05");
  });

  it("le 31 décembre à 23 h reste le 31 décembre (pas de bascule UTC)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 23, 0));
    expect(localToday()).toBe("2026-12-31");
  });
});

describe("earliestCurrentMonth — le plancher serveur d'une date venue de l'appareil", () => {
  it("tant qu'un fuseau habité est encore dans le mois d'avant, ce mois-là reste permis", () => {
    // Le 1ᵉʳ janvier à 3 h à Paris : le Québec est encore le 31 décembre au soir.
    expect(earliestCurrentMonth(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12");
    // Midi UTC : même UTC−12 est passé au 1ᵉʳ.
    expect(earliestCurrentMonth(new Date("2027-01-01T12:00:00Z"))).toBe("2027-01");
    expect(earliestCurrentMonth(new Date("2027-01-15T00:00:00Z"))).toBe("2027-01");
  });
});

describe("viewDayOf — le jour d'une vue calculée côté serveur (#333, item 11)", () => {
  // Le 31 décembre à 23 h 30 à Paris (22 h 30 UTC) : Kiribati est déjà au 1ᵉʳ
  // janvier, UTC−12 encore au 31 (10 h 30).
  const reveillon = new Date("2026-12-31T22:30:00Z");

  it("les bornes sont les « aujourd'hui » extrêmes sur Terre", () => {
    expect(earliestCurrentDay(reveillon)).toBe("2026-12-31");
    expect(latestCurrentDay(reveillon)).toBe("2027-01-01");
    // 11 h UTC le 1ᵉʳ : UTC−12 est encore au 31 décembre, UTC+14 déjà au 2 janvier.
    expect(earliestCurrentDay(new Date("2027-01-01T11:00:00Z"))).toBe("2026-12-31");
    expect(latestCurrentDay(new Date("2027-01-01T11:00:00Z"))).toBe("2027-01-02");
  });

  it("un jour d'appareil possible est cru, à chaque bout", () => {
    expect(viewDayOf("2027-01-01", reveillon)).toBe("2027-01-01");
    expect(viewDayOf("2026-12-31", reveillon)).toBe("2026-12-31");
  });

  it("sans jour, ou un jour impossible, abîmé, périmé : le jour de l'app", () => {
    expect(viewDayOf(undefined, reveillon)).toBe("2026-12-31");
    expect(viewDayOf("2027-01-02", reveillon)).toBe("2026-12-31");
    expect(viewDayOf("2026-12-30", reveillon)).toBe("2026-12-31");
    expect(viewDayOf("2026-02-30", reveillon)).toBe("2026-12-31");
    expect(viewDayOf("hier", reveillon)).toBe("2026-12-31");
    // Après minuit à Paris, le jour de l'app a basculé.
    expect(viewDayOf(undefined, new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});

describe("appDateOfTimestamp — le jour dans le fuseau FIXE de l'app (Europe/Paris)", () => {
  it("bascule au jour de Paris, été comme hiver, quel que soit le fuseau de la machine", () => {
    expect(appDateOfTimestamp("2026-06-30T22:30:00Z")).toBe("2026-07-01"); // UTC+2 l'été
    expect(appDateOfTimestamp("2026-06-30T21:30:00Z")).toBe("2026-06-30");
    expect(appDateOfTimestamp("2026-12-31T23:30:00Z")).toBe("2027-01-01"); // UTC+1 l'hiver
    expect(appDateOfTimestamp("2026-12-31T22:30:00Z")).toBe("2026-12-31");
  });

  it("lit les formes Postgres (décalage explicite, microsecondes)", () => {
    expect(appDateOfTimestamp("2026-03-05T09:30:00.123456+00:00")).toBe("2026-03-05");
  });

  it("absent ou illisible : null, jamais une date inventée", () => {
    expect(appDateOfTimestamp(null)).toBeNull();
    expect(appDateOfTimestamp("")).toBeNull();
    expect(appDateOfTimestamp("pas une date")).toBeNull();
  });
});

describe("daysBetween — la différence en jours, sans piège de fuseau", () => {
  it("compte les jours d'un intervalle simple", () => {
    expect(daysBetween("2026-07-01", "2026-07-11")).toBe(10);
  });

  it("le même jour vaut zéro", () => {
    expect(daysBetween("2026-07-05", "2026-07-05")).toBe(0);
  });

  it("un intervalle inversé est négatif (au consommateur d'en décider)", () => {
    expect(daysBetween("2026-07-11", "2026-07-01")).toBe(-10);
  });

  it("traverse un changement de mois", () => {
    expect(daysBetween("2026-06-28", "2026-07-02")).toBe(4);
  });

  it("traverse un 29 février (année bissextile)", () => {
    expect(daysBetween("2024-02-27", "2024-03-01")).toBe(3);
  });

  it("traverse une année non bissextile", () => {
    expect(daysBetween("2025-02-27", "2025-03-01")).toBe(2);
  });

  it("traverse un changement d'heure d'été sans perdre ni gagner un jour", () => {
    // Dernier dimanche de mars 2026 : le calcul est en UTC des deux côtés.
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
  });

  it("traverse une année entière", () => {
    expect(daysBetween("2025-07-19", "2026-07-19")).toBe(365);
  });
});

describe("monthsBetween — les mois calendaires couverts, bornes comprises", () => {
  it("le même mois en couvre un", () => {
    expect(monthsBetween("2026-07", "2026-07")).toBe(1);
  });

  it("mai → juillet en couvre trois", () => {
    expect(monthsBetween("2026-05", "2026-07")).toBe(3);
  });

  it("traverse le passage d'année", () => {
    expect(monthsBetween("2025-11", "2026-02")).toBe(4);
  });

  it("un intervalle inversé rend un compte nul ou négatif", () => {
    expect(monthsBetween("2026-07", "2026-06")).toBe(0);
    expect(monthsBetween("2026-07", "2026-05")).toBe(-1);
  });
});

describe("localMonthOfTimestamp", () => {
  it("le mois au fuseau de l'appareil, pas en UTC", () => {
    // Construit en heure LOCALE : le test tient quel que soit le fuseau de la machine.
    expect(localMonthOfTimestamp(new Date(2026, 6, 1, 0, 30).toISOString())).toBe("2026-07");
    expect(localMonthOfTimestamp(new Date(2026, 5, 30, 23, 59).toISOString())).toBe("2026-06");
  });

  it("un horodatage illisible donne null", () => {
    expect(localMonthOfTimestamp("pas une date")).toBeNull();
  });
});

describe("appToday (#408) — le jour du rendu serveur ET de l'hydratation", () => {
  it("le 1ᵉʳ janvier à 00 h 30 à Paris, c'est déjà 2027 — alors que l'horloge UTC dit encore 2026", () => {
    const newYearsNight = new Date("2026-12-31T23:30:00Z");
    expect(appToday(newYearsNight)).toBe("2027-01-01");
    expect(newYearsNight.toISOString().slice(0, 7)).toBe("2026-12"); // ce que rendait le serveur
  });

  it("l'été aussi (UTC+2) : le 1ᵉʳ juillet à 01 h 30", () => {
    expect(appToday(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(appToday(new Date("2026-06-30T21:30:00Z"))).toBe("2026-06-30");
  });
});

describe("compareIsoDates (#329) — l'ordre des caractères, pas une question de langue", () => {
  it("dates complètes, partielles et horodatages suivent le temps", () => {
    const sorted = ["2026-07-19", "2026", "2025-12-31", "2026-07"].sort(compareIsoDates);
    expect(sorted).toEqual(["2025-12-31", "2026", "2026-07", "2026-07-19"]);
    expect(compareIsoDates("2026-07-19", "2026-07-19")).toBe(0);
  });

  it("au format PostgREST, la seconde ronde passe avant sa fraction (la collation les inversait)", () => {
    expect(compareIsoDates("2026-07-19T12:00:00+00:00", "2026-07-19T12:00:00.5+00:00")).toBeLessThan(0);
    expect("2026-07-19T12:00:00+00:00".localeCompare("2026-07-19T12:00:00.5+00:00")).toBeGreaterThan(0);
  });

  it("des fractions de précision variable (PostgREST coupe les zéros de fin) suivent aussi le temps", () => {
    const stamps = ["2026-07-19T12:00:00.5+00:00", "2026-07-19T12:00:00.123+00:00", "2026-07-19T12:00:00.12+00:00"];
    expect([...stamps].sort(compareIsoDates)).toEqual([
      "2026-07-19T12:00:00.12+00:00",
      "2026-07-19T12:00:00.123+00:00",
      "2026-07-19T12:00:00.5+00:00",
    ]);
  });
});
