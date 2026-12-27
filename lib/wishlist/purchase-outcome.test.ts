import { describe, expect, it } from "vitest";
import type { ReadingRow } from "@/lib/pal/derive-pal";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { wishPurchaseConfirmLabel, wishPurchasedMessage } from "./copy";
import { wishPurchaseOutcome } from "./purchase-outcome";

const finished = (finishedAt: string | null, overrides: Partial<ReadingRow> = {}): ReadingRow => ({
  status: "finished",
  started_at: null,
  finished_at: finishedAt,
  deleted_at: null,
  ...overrides,
});

describe("wishPurchaseOutcome — ce que coûte « J'achète » sur une envie (review #394, M2)", () => {
  it("jamais lu : il entre dans la pile, le malus s'applique", () => {
    expect(wishPurchaseOutcome([], "2026-12-20")).toEqual({ entersPile: true, penalized: true });
  });

  it("un emprunt lu un mois PRÉCÉDENT : hors pile (§3.3), et le malus est effacé (règle 3)", () => {
    expect(wishPurchaseOutcome([finished("2026-10-03")], "2026-12-20")).toEqual({ entersPile: false, penalized: false });
  });

  it("lu sans date (« déjà lu ») : hors pile, mais le malus tient — seule une fin DATÉE l'efface", () => {
    expect(wishPurchaseOutcome([finished(null)], "2026-12-20")).toEqual({ entersPile: false, penalized: true });
  });

  it("une lecture supprimée ou abandonnée ne compte pas comme une fin", () => {
    expect(wishPurchaseOutcome([finished("2026-10-03", { deleted_at: "2026-11-01T00:00:00Z" })], "2026-12-20")).toEqual({
      entersPile: true,
      penalized: true,
    });
    expect(wishPurchaseOutcome([finished(null, { status: "abandoned" })], "2026-12-20")).toEqual({
      entersPile: true,
      penalized: true,
    });
  });

  it("le malus suit la date choisie : une fin du mois suivant n'efface pas un achat antidaté", () => {
    expect(wishPurchaseOutcome([finished("2026-12-05")], "2026-11-28").penalized).toBe(true);
    expect(wishPurchaseOutcome([finished("2026-12-05")], "2026-12-20").penalized).toBe(false);
  });
});

describe("les textes de l'achat d'une envie disent le vrai", () => {
  it("le malus n'est annoncé que s'il s'applique, au format du barème", () => {
    expect(wishPurchaseConfirmLabel({ entersPile: true, penalized: true })).toBe(
      `Enregistrer l'achat · −${Math.abs(SCORING_SCALE.unreadPurchasePenalty)} pt`,
    );
    expect(wishPurchaseConfirmLabel({ entersPile: false, penalized: false })).toBe("Enregistrer l'achat");
  });

  it("« il entre dans ta pile » seulement quand c'est vrai", () => {
    expect(wishPurchasedMessage({ entersPile: true, penalized: true })).toContain("il entre dans ta pile (−1 pt");
    expect(wishPurchasedMessage({ entersPile: false, penalized: false })).toBe("Acheté : déjà lu, il n'entre pas dans ta pile.");
    expect(wishPurchasedMessage({ entersPile: false, penalized: true })).toContain("il n'entre pas dans ta pile (−1 pt");
  });
});
