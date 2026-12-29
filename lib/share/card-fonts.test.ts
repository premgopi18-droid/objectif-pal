import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatNumber } from "@/lib/locale";
import { formatPoints, formatPointsLabel } from "@/lib/scoring/report-text";
import { toCardGlyphs } from "@/lib/share/canvas-text";
import { coveredCodePoints } from "@/lib/testing/woff2-cmap";

/**
 * Le contrat polices ↔ moteur des cartes (§4.15, review #418) : chaque
 * caractère que les nombres et les points envoient au canvas existe dans
 * CHAQUE police auto-hébergée. Sinon le canvas le prend dans une police
 * système — un glyphe qui change d'un téléphone à l'autre sur une image
 * partagée à l'antenne.
 */
const FONTS_DIRECTORY = join(process.cwd(), "public/share/fonts");
const fonts = readdirSync(FONTS_DIRECTORY).filter((file) => file.endsWith(".woff2"));

// Ce que le moteur dessine des nombres : groupes de milliers, décimales, signes.
const numberTexts = [formatNumber(1234567.5), formatPoints(-1234.5), formatPoints(7.5), formatPointsLabel(-1), formatPointsLabel(2)];
const drawnCodePoints = [...new Set([...numberTexts.map(toCardGlyphs).join("")].map((character) => character.codePointAt(0)!))];

describe("les polices des cartes couvrent les nombres que le moteur dessine (#418)", () => {
  it("le répertoire des polices n'est pas vide", () => {
    expect(fonts.length).toBeGreaterThan(0);
  });

  it.each(fonts)("%s", (file) => {
    const covered = coveredCodePoints(readFileSync(join(FONTS_DIRECTORY, file)), drawnCodePoints);
    const missing = drawnCodePoints.filter((codePoint) => !covered.has(codePoint)).map((codePoint) => `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`);
    expect(missing).toEqual([]);
  });

  it("sans la normalisation, l'espace fine U+202F manquerait : le contrat départage", () => {
    const thinSpace = 0x202f;
    expect(formatNumber(1234)).toContain(String.fromCodePoint(thinSpace));
    expect(toCardGlyphs(formatNumber(1234))).not.toContain(String.fromCodePoint(thinSpace));
    const withThinSpace = fonts.filter((file) => coveredCodePoints(readFileSync(join(FONTS_DIRECTORY, file)), [thinSpace]).has(thinSpace));
    expect(withThinSpace).toEqual([]);
  });
});
