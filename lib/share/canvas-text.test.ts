import { describe, expect, it } from "vitest";
import { type Ctx, drawNameText, TWO_LINE_MAX_SCALE, TWO_LINE_SPACING, twoLineSplits } from "./canvas-text";
import type { ShareTextStyle } from "./themes";

/**
 * Le nom long sur deux lignes (#403, review #404). Un faux contexte canvas
 * mesure 0,5 corps par caractère (capitales 0,7 corps, boîte de ligne 0,8 /
 * 0,2) et enregistre où chaque ligne est posée : ancre, ligne de base, échelle.
 */

type Drawn = { text: string; anchorX: number; baseline: number; scale: number };

function fakeContext(): { ctx: Ctx; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  let state = { x: 0, y: 0, scale: 1 };
  const stack: (typeof state)[] = [];
  let font = "";
  const size = () => Number(/([\d.]+)px/.exec(font)?.[1] ?? 0);
  const ctx = {
    get font() {
      return font;
    },
    set font(value: string) {
      font = value;
    },
    save: () => stack.push({ ...state }),
    restore: () => {
      state = stack.pop() ?? { x: 0, y: 0, scale: 1 };
    },
    translate: (x: number, y: number) => {
      state = { ...state, x: state.x + x * state.scale, y: state.y + y * state.scale };
    },
    scale: (factor: number) => {
      state = { ...state, scale: state.scale * factor };
    },
    transform: () => {},
    measureText: (text: string) => ({
      width: text.length * size() * 0.5,
      fontBoundingBoxAscent: size() * 0.8,
      fontBoundingBoxDescent: size() * 0.2,
      actualBoundingBoxAscent: size() * 0.7,
    }),
    fillText: (text: string) => drawn.push({ text, anchorX: state.x, baseline: state.y, scale: state.scale }),
    strokeText: () => {},
  } as unknown as Ctx;
  return { ctx, drawn };
}

const STYLE: ShareTextStyle = { font: "heebo-800", size: 100, color: "#fff" };
const MAX_WIDTH = 500; // 10 caractères tiennent au corps plein (10 × 50 px)

describe("twoLineSplits", () => {
  it("toutes les coupes, à chaque espace — les espaces multiples comptent pour une", () => {
    expect(twoLineSplits("Premou le  Grand")).toEqual([
      ["Premou", "le Grand"],
      ["Premou le", "Grand"],
    ]);
  });

  it("un seul mot ne se coupe pas", () => {
    expect(twoLineSplits("Constantinopolitain")).toEqual([]);
  });
});

describe("drawNameText", () => {
  it("un nom qui tient : une ligne, au corps plein", () => {
    const { ctx, drawn } = fakeContext();
    drawNameText(ctx, "Premou", 512, 200, STYLE, { maxWidth: MAX_WIDTH });
    expect(drawn).toHaveLength(1);
    expect(drawn[0].scale).toBe(1);
  });

  it("jamais plus petit en se coupant : à ×0,5 sur une ligne, le nom ne passe pas à deux lignes à ×0,46", () => {
    const { ctx, drawn } = fakeContext();
    drawNameText(ctx, "Jeanne Martinez Lo", 512, 200, STYLE, { maxWidth: 450 }); // 18 car. → ×0,5
    expect(drawn).toHaveLength(1);
    expect(drawn[0].scale).toBeCloseTo(0.5);
  });

  it("un nom très long : deux lignes, plus grandes qu'une, coupe la plus équilibrée EN LARGEUR", () => {
    const { ctx, drawn } = fakeContext();
    const name = "Jean-Michel Dupont-Lajoie Martin"; // 32 car. → ×0,31 sur une ligne
    drawNameText(ctx, name, 512, 200, STYLE, { maxWidth: MAX_WIDTH });
    expect(drawn.map((line) => line.text)).toEqual(["Jean-Michel", "Dupont-Lajoie Martin"]);
    expect(drawn[0].scale).toBe(drawn[1].scale);
    expect(drawn[0].scale).toBeGreaterThan(MAX_WIDTH / (name.length * 50));
    expect(drawn[0].scale).toBeLessThanOrEqual(TWO_LINE_MAX_SCALE);
  });

  it("le bloc garde le centre des capitales d'une ligne pleine (le rétrécissement fait descendre, on remonte)", () => {
    const { ctx, drawn } = fakeContext();
    const y = 200;
    drawNameText(ctx, "Jean-Michel Dupont-Lajoie Martin", 512, y, STYLE, { maxWidth: MAX_WIDTH });
    const [first, second] = drawn;
    const scale = first.scale;
    // Ligne pleine : base à y + 0,3 corps, capitales de 0,7 corps → centre à y + 0,3 − 0,35 corps.
    const singleCapitalCenter = y + 30 - 35;
    const capitalCenter = (line: Drawn) => line.baseline - 70 * scale * 0.5;
    expect((capitalCenter(first) + capitalCenter(second)) / 2).toBeCloseTo(singleCapitalCenter);
    expect(second.baseline - first.baseline).toBeCloseTo(100 * scale * TWO_LINE_SPACING);
  });

  it("aligné à droite : chaque ligne finit sur l'ancre", () => {
    const { ctx, drawn } = fakeContext();
    drawNameText(ctx, "Jean-Michel Dupont-Lajoie Martin", 900, 200, STYLE, { maxWidth: MAX_WIDTH, align: "right" });
    for (const line of drawn) expect(line.anchorX + line.text.length * 50 * line.scale).toBeCloseTo(900);
  });

  it("le bloc de deux lignes tient dans la boîte d'une ligne (cartouches calés pour une)", () => {
    expect(2 * TWO_LINE_MAX_SCALE * TWO_LINE_SPACING).toBeLessThanOrEqual(1);
  });
});
