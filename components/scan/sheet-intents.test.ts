import { describe, expect, it } from "vitest";
import { INTENT_LABELS } from "@/lib/books/scan-inbox";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { ctaLabel, dateFloorOf, defaultDateUnknown, submittedDate, SHEET_INTENT_ORDER, SHEET_INTENTS } from "./sheet-intents";

/**
 * La feuille d'actions du scan simple (#165) : cinq intentions égales, un
 * bouton Valider. Ces tests fixent les invariants qui ont motivé la refonte —
 * cohérence de vocabulaire avec la rafale, dates facultatives SEULEMENT pour
 * l'étagère d'avant, et plus jamais de malus recopié en dur.
 */

describe("SHEET_INTENT_ORDER — l'ordre d'affichage", () => {
  it("couvre exactement les intentions déclarées, sans doublon", () => {
    expect([...SHEET_INTENT_ORDER].sort()).toEqual(Object.keys(SHEET_INTENTS).sort());
    expect(new Set(SHEET_INTENT_ORDER).size).toBe(SHEET_INTENT_ORDER.length);
  });

  it("commence par « start » — la pré-sélection garde le quotidien à un tap", () => {
    expect(SHEET_INTENT_ORDER[0]).toBe("start");
  });
});

describe("SHEET_INTENTS — la cohérence avec la rafale", () => {
  it("réutilise les clés de la rafale (ScanIntent) + start + wish + loan : les deux surfaces ne peuvent plus diverger", () => {
    const burstKeys = Object.keys(INTENT_LABELS).sort();
    // `wish` (#384) est propre à la feuille : l'envie se note livre par livre, pas en rafale.
    // `loan` (#164) : la feuille d'abord, la rafale l'adoptera (PR B).
    const sheetKeys = Object.keys(SHEET_INTENTS)
      .filter((key) => key !== "start" && key !== "wish" && key !== "loan")
      .sort();
    expect(sheetKeys).toEqual(burstKeys);
  });

  it("la date n'est facultative QUE pour l'étagère d'avant l'app et l'emprunt (§4.13)", () => {
    expect(SHEET_INTENTS.start.dateOptional).toBe(false);
    expect(SHEET_INTENTS.purchase.dateOptional).toBe(false);
    expect(SHEET_INTENTS.own.dateOptional).toBe(true);
    expect(SHEET_INTENTS.own_read.dateOptional).toBe(true);
    expect(SHEET_INTENTS.read.dateOptional).toBe(true);
    expect(SHEET_INTENTS.wish.dateOptional).toBe(false); // le jour du repérage date « J'ai résisté » (#384)
    expect(SHEET_INTENTS.loan.dateOptional).toBe(true); // aucun flux ne la lit : on n'en invente pas (#164)
  });

  it("seule l'envie a un plancher : le 1ᵉʳ du mois courant (#384 — pas de résistance dans un mois clos)", () => {
    expect(dateFloorOf("wish", "2026-12-27")).toBe("2026-12-01");
    for (const intent of SHEET_INTENT_ORDER.filter((candidate) => candidate !== "wish")) {
      expect(dateFloorOf(intent, "2026-12-27")).toBeNull();
    }
  });

  it("le malus affiché vient du barème, jamais recopié en dur", () => {
    const penalty = String(Math.abs(SCORING_SCALE.unreadPurchasePenalty));
    expect(SHEET_INTENTS.purchase.label).toContain(`−${penalty}`);
    expect(SHEET_INTENTS.purchase.cta).toContain(`−${penalty}`);
    expect(SHEET_INTENTS.purchase.note).toContain(`−${penalty}`);
  });

  it("chaque intention porte une note — l'info, et la hauteur de feuille qui ne saute pas", () => {
    for (const intent of SHEET_INTENT_ORDER) {
      expect(SHEET_INTENTS[intent].note.length).toBeGreaterThan(0);
    }
  });
});

describe("submittedDate — la date réellement soumise", () => {
  const date = "2026-07-28";

  it("date obligatoire : la case résiduelle est ignorée, la date part toujours", () => {
    expect(submittedDate("start", date, true)).toBe(date);
    expect(submittedDate("purchase", date, true)).toBe(date);
  });

  it("date facultative + « je ne sais plus » : nulle — on n'invente pas une date inconnue", () => {
    expect(submittedDate("own", date, true)).toBeNull();
    expect(submittedDate("own_read", date, true)).toBeNull();
    expect(submittedDate("read", date, true)).toBeNull();
  });

  it("date facultative renseignée : elle part telle quelle", () => {
    expect(submittedDate("own", date, false)).toBe(date);
    expect(submittedDate("read", date, false)).toBe(date);
    expect(submittedDate("loan", date, false)).toBe(date);
  });

  it("l'emprunt sans date : nul, par la case ou par le champ vidé (#164)", () => {
    expect(submittedDate("loan", date, true)).toBeNull();
    expect(submittedDate("loan", "", false)).toBeNull();
  });

  it("champ vidé à la main sur un geste facultatif : nulle aussi — jamais de CTA bloqué sans cause (review #166)", () => {
    expect(submittedDate("own", "", false)).toBeNull();
    expect(submittedDate("own_read", "", false)).toBeNull();
    expect(submittedDate("read", "", false)).toBeNull();
  });

  it("champ vidé sur un geste à date obligatoire : la fonction rend la date telle quelle — la garde du composant bloque en amont", () => {
    expect(submittedDate("start", "", false)).toBe("");
    expect(submittedDate("purchase", "", false)).toBe("");
  });
});

describe("defaultDateUnknown — le défaut du rattrapage (#254)", () => {
  it("« Je ne sais plus quand » est PRÉ-COCHÉ sur les gestes à date facultative — un inventaire d'étagère ne se date pas à aujourd'hui", () => {
    expect(defaultDateUnknown("own")).toBe(true);
    expect(defaultDateUnknown("own_read")).toBe(true);
    expect(defaultDateUnknown("read")).toBe(true);
  });

  it("décoché sur les gestes à date obligatoire — aujourd'hui y est le bon défaut", () => {
    expect(defaultDateUnknown("start")).toBe(false);
    expect(defaultDateUnknown("purchase")).toBe(false);
  });

  it("décoché sur l'emprunt, pourtant facultatif : on rentre de la médiathèque, c'est aujourd'hui (#164)", () => {
    expect(SHEET_INTENTS.loan.dateOptional).toBe(true);
    expect(defaultDateUnknown("loan")).toBe(false);
  });
});

describe("ctaLabel — le bouton répète l'intention", () => {
  it("« Oui, je le relis » remplace UNIQUEMENT le CTA de start quand le livre a été terminé (§4.2)", () => {
    expect(ctaLabel("start", true)).toBe("Oui, je le relis");
    expect(ctaLabel("start", false)).toBe(SHEET_INTENTS.start.cta);
  });

  it("les autres intentions sont insensibles à la relecture", () => {
    for (const intent of SHEET_INTENT_ORDER.filter((candidate) => candidate !== "start")) {
      expect(ctaLabel(intent, true)).toBe(SHEET_INTENTS[intent].cta);
      expect(ctaLabel(intent, false)).toBe(SHEET_INTENTS[intent].cta);
    }
  });
});
