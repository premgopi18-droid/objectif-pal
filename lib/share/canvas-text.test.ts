import { describe, expect, it } from "vitest";
import { splitInTwoLines, TWO_LINE_MAX_SCALE, TWO_LINE_SPACING } from "./canvas-text";

/** Le nom long passe sur deux lignes (#403) : la coupe est pure, testée ici. */
describe("splitInTwoLines", () => {
  it("coupe à l'espace la plus proche du milieu", () => {
    expect(splitInTwoLines("Premou le Grand Paliste")).toEqual(["Premou le", "Grand Paliste"]);
    expect(splitInTwoLines("Jean-Michel Dupont-Lajoie")).toEqual(["Jean-Michel", "Dupont-Lajoie"]);
  });

  it("un seul mot ne se coupe pas", () => {
    expect(splitInTwoLines("Constantinopolitain")).toBeNull();
  });

  it("deux mots : un par ligne, même déséquilibrés", () => {
    expect(splitInTwoLines("Al Montgomery-Wellington")).toEqual(["Al", "Montgomery-Wellington"]);
  });

  it("le bloc des deux lignes tient dans la boîte d'une ligne (cartouches calés pour une)", () => {
    expect(2 * TWO_LINE_MAX_SCALE * TWO_LINE_SPACING).toBeLessThanOrEqual(1);
  });
});
