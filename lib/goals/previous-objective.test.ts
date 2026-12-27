import { describe, expect, it } from "vitest";
import { carriedFromLabel, carriedToastMessage } from "@/lib/goals/copy";
import { applyObjectiveUpdate, findLatestObjectiveBefore, listActiveTargets } from "@/lib/goals/previous-objective";

const SEPTEMBER = { issue: 50, manga: 8, bd: 3, comics: 5, omnibus: 1 };
const NOVEMBER = { issue: 40, manga: 6 };

describe("findLatestObjectiveBefore", () => {
  it("reprend l'objectif du mois précédent", () => {
    expect(findLatestObjectiveBefore({ "2026-11": NOVEMBER }, "2026-12")).toEqual({
      month: "2026-11",
      objective: NOVEMBER,
    });
  });

  it("remonte au dernier objectif existant quand un mois a été oublié", () => {
    expect(findLatestObjectiveBefore({ "2026-09": SEPTEMBER }, "2026-11")).toEqual({
      month: "2026-09",
      objective: SEPTEMBER,
    });
  });

  it("prend le plus récent, quel que soit l'ordre des clés", () => {
    const objectives = { "2026-11": NOVEMBER, "2026-07": { roman: 2 }, "2026-09": SEPTEMBER };
    expect(findLatestObjectiveBefore(objectives, "2026-12")?.month).toBe("2026-11");
  });

  it("traverse le changement d'année", () => {
    expect(findLatestObjectiveBefore({ "2026-12": NOVEMBER }, "2027-01")?.month).toBe("2026-12");
  });

  it("exclut le mois lui-même et ignore les mois postérieurs", () => {
    const objectives = { "2026-12": SEPTEMBER, "2027-01": NOVEMBER };
    expect(findLatestObjectiveBefore(objectives, "2026-12")).toBeNull();
  });

  it("ignore un objectif sans aucune cible visée", () => {
    const objectives = { "2026-10": SEPTEMBER, "2026-11": { issue: 0 } };
    expect(findLatestObjectiveBefore(objectives, "2026-12")?.month).toBe("2026-10");
  });

  it("ne propose rien quand aucun objectif n'a jamais été posé", () => {
    expect(findLatestObjectiveBefore({}, "2026-12")).toBeNull();
  });
});

describe("applyObjectiveUpdate", () => {
  it("pose l'objectif repris sans toucher aux autres mois ni muter l'état reçu", () => {
    const current = { "2026-11": NOVEMBER };
    const next = applyObjectiveUpdate(current, { month: "2026-12", objective: NOVEMBER });
    expect(next).toEqual({ "2026-11": NOVEMBER, "2026-12": NOVEMBER });
    expect(current).toEqual({ "2026-11": NOVEMBER });
  });

  it("retire l'objectif à l'annulation", () => {
    const current = { "2026-11": NOVEMBER, "2026-12": NOVEMBER };
    expect(applyObjectiveUpdate(current, { month: "2026-12", objective: null })).toEqual({ "2026-11": NOVEMBER });
    expect(current).toHaveProperty("2026-12");
  });
});

describe("listActiveTargets", () => {
  it("liste les seules cibles visées, dans l'ordre du barème", () => {
    expect(listActiveTargets({ comics: 5, issue: 50, roman: 0, manga: 8 })).toEqual([
      { category: "issue", target: 50 },
      { category: "manga", target: 8 },
      { category: "comics", target: 5 },
    ]);
  });
});

describe("textes de la reprise", () => {
  it("nomment le mois d'origine avec son année", () => {
    expect(carriedFromLabel("2026-12")).toBe("Comme en décembre 2026");
    expect(carriedToastMessage("2026-12")).toBe("Cibles de décembre 2026 reprises ✓");
  });
});
