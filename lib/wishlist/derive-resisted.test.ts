import { describe, expect, it } from "vitest";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { countResisted, type ResistWish } from "./derive-resisted";

const wish = (bookId: string, wishedAt: string, origin: ResistWish["origin"] = "scan"): ResistWish => ({ bookId, origin, wishedAt });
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
