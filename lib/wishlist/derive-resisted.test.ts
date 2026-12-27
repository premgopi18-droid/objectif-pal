import { describe, expect, it } from "vitest";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { countResisted, firstResistMonth, type ResistWish } from "./derive-resisted";

const wish = (
  bookId: string,
  wishedAt: string,
  origin: ResistWish["origin"] = "scan",
  closingPurchasedAt: string | null = null,
): ResistWish => ({ bookId, origin, wishedAt, closingPurchasedAt });
const bought = (bookId: string, purchasedAt: string) => ({ bookId, purchasedAt });

describe("countResisted — repéré dans le mois, pas acheté ce mois-là (#384, §4.22)", () => {
  it("une envie du mois sans achat résiste ; une envie d'un autre mois ne compte pas ici", () => {
    const wishes = [wish("a", "2026-12-03"), wish("b", "2026-11-20")];
    expect(countResisted(wishes, [], "2026-12")).toBe(1);
    expect(countResisted(wishes, [], "2026-11")).toBe(1);
    expect(countResisted(wishes, [], "2026-10")).toBe(0);
  });

  it("repérée et achetée le même mois : pas de résistance — même un achat antidaté avant le repérage", () => {
    expect(countResisted([wish("a", "2026-12-10")], [bought("a", "2026-12-20")], "2026-12")).toBe(0);
    expect(countResisted([wish("a", "2026-12-10")], [bought("a", "2026-12-02")], "2026-12")).toBe(0);
  });

  it("repérée en novembre, achetée en décembre : la résistance de novembre reste acquise", () => {
    expect(countResisted([wish("a", "2026-11-25")], [bought("a", "2026-12-05")], "2026-11")).toBe(1);
  });

  it("l'achat qui a CLOS l'envie la défait même antidaté avant le mois (review #395, M3)", () => {
    // « J'achète » le 03/01, daté du 28/12 : le −1 tombe en décembre, et janvier n'affiche pas de résistance.
    expect(countResisted([wish("a", "2027-01-03", "scan", "2026-12-28")], [bought("a", "2026-12-28")], "2027-01")).toBe(0);
    // Close par un achat du mois SUIVANT : la résistance du mois de repérage reste acquise.
    expect(countResisted([wish("a", "2026-11-25", "scan", "2026-12-05")], [bought("a", "2026-12-05")], "2026-11")).toBe(1);
  });

  it("un achat d'un mois antérieur qui n'a pas clos l'envie est un autre épisode : il ne défait rien", () => {
    // Acheté en 2025, cédé, re-convoité en décembre : la résistance de décembre compte.
    expect(countResisted([wish("a", "2026-12-10")], [bought("a", "2025-03-01")], "2026-12")).toBe(1);
  });

  it("un achat annulé rend la résistance : plus actif, et l'envie rouverte n'a plus d'achat qui la clôt", () => {
    expect(countResisted([wish("a", "2026-12-10", "scan", null)], [], "2026-12")).toBe(1);
  });

  it("l'achat d'un AUTRE livre ne défait rien", () => {
    expect(countResisted([wish("a", "2026-12-10")], [bought("z", "2026-12-12")], "2026-12")).toBe(1);
  });

  it("on compte des livres : deux envies du même livre dans le mois n'en font qu'une", () => {
    expect(countResisted([wish("a", "2026-12-01"), wish("a", "2026-12-20"), wish("b", "2026-12-21")], [], "2026-12")).toBe(2);
  });

  it("ni l'import (date de l'import, §12) ni la sortie annoncée (S2 ouvert) ne comptent", () => {
    expect(countResisted([wish("a", "2026-12-01", "import"), wish("b", "2026-12-01", "release")], [], "2026-12")).toBe(0);
    expect(countResisted([wish("a", "2026-12-01", "title_search"), wish("b", "2026-12-01", "manual")], [], "2026-12")).toBe(2);
  });
});

describe("firstResistMonth — la section « Hors barème » naît avec la première envie qui compte", () => {
  it("le plus ancien repérage compté ; null pour une liste importée seule ou vide", () => {
    expect(firstResistMonth([wish("a", "2026-12-03"), wish("b", "2026-10-20", "manual"), wish("c", "2026-01-01", "import")])).toBe("2026-10");
    expect(firstResistMonth([wish("c", "2026-01-01", "import")])).toBeNull();
    expect(firstResistMonth([])).toBeNull();
  });
});

describe("le barème ne bouge pas (#384) — les envies n'entrent jamais dans le score", () => {
  it("le barème est figé : aucune clé « résistance », aucune valeur déplacée", () => {
    expect(SCORING_SCALE).toEqual({
      pointsByCategory: { issue: 0.5, manga: 1, bd: 2, comics: 3, omnibus: 5, roman: 5 },
      unreadPurchasePenalty: -1,
      objectiveBonus: 3,
    });
  });

  it("le moteur du bilan ne prend que lectures, achats et objectif : pas d'envie à lui passer", () => {
    const facts = {
      readings: [{ bookId: "a", category: "bd" as const, status: "finished" as const, startedAt: null, finishedAt: "2026-12-10" }],
      purchases: [bought("b", "2026-12-05")],
    };
    const report = computeMonthlyReport("2026-12", facts);
    expect(report.total).toBe(2 + SCORING_SCALE.unreadPurchasePenalty);
    expect(Object.keys(report).some((key) => /resist|wish/i.test(key))).toBe(false);
  });
});
