import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { thumbnailPath } from "./theme-thumbnail";
import { CARD_HEIGHT, CARD_WIDTH, SHARE_FONTS } from "./themes";
import {
  type CardRect,
  versionedYearBackgroundUrl,
  YEAR_SHARE_BACKGROUND_VERSION,
  YEAR_SHARE_LAYOUT as L,
  YEAR_SHARE_THEMES,
  YEAR_TABLE_ROW_COUNT,
  yearThemeFontKeys,
} from "./year-themes";

/**
 * La carte de l'année (#371) : UNE grille dessine les cadres du fond
 * (`scripts/gen-year-share-backgrounds.mts`) et place le texte du moteur.
 * Ces tests tiennent les deux ensemble — un texte hors de son cartouche, un
 * fond ou une vignette absents, une police non auto-hébergée.
 */

const inside = (rect: CardRect, x: number, y: number): boolean =>
  x > rect.x && x < rect.x + rect.width && y > rect.y && y < rect.y + rect.height;

describe("YEAR_SHARE_THEMES", () => {
  it("trois thèmes, identifiants uniques, fond ET vignette committés sous public/", () => {
    expect(YEAR_SHARE_THEMES.map((theme) => theme.label)).toEqual(["Néon", "Manga", "Grimoire"]);
    expect(new Set(YEAR_SHARE_THEMES.map((theme) => theme.id)).size).toBe(YEAR_SHARE_THEMES.length);
    for (const theme of YEAR_SHARE_THEMES) {
      for (const path of [theme.background, thumbnailPath(theme.background)]) {
        const file = join(process.cwd(), "public", path);
        expect(existsSync(file), `fond absent : ${file} — npm run share:year-backgrounds`).toBe(true);
      }
    }
  });

  it("les URL servies portent la version des fonds annuels", () => {
    expect(versionedYearBackgroundUrl("/share/themes/year_neon.webp")).toBe(
      `/share/themes/year_neon.webp?v=${YEAR_SHARE_BACKGROUND_VERSION}`,
    );
  });

  it("chaque police est auto-hébergée (registre et fichier)", () => {
    for (const theme of YEAR_SHARE_THEMES) {
      for (const key of yearThemeFontKeys(theme)) {
        expect(SHARE_FONTS[key], `${theme.id} : ${key}`).toBeDefined();
        expect(existsSync(join(process.cwd(), "public", "share", "fonts", SHARE_FONTS[key].file))).toBe(true);
      }
    }
  });

  it("la colonne des points : trois encres pleines, jamais un dégradé", () => {
    for (const theme of YEAR_SHARE_THEMES) {
      expect(theme.points.style.color).toMatch(/^#/);
      expect(theme.points.penaltyColor).toMatch(/^#/);
      expect(theme.points.zeroColor).toMatch(/^#/);
    }
  });
});

describe("YEAR_SHARE_LAYOUT — la grille commune au fond et au texte", () => {
  it("le cadre et les cartouches tiennent dans la carte, les cartouches dans le cadre sans se chevaucher", () => {
    const { frame } = L;
    expect(frame.x + frame.width).toBeLessThanOrEqual(CARD_WIDTH);
    expect(frame.y + frame.height).toBeLessThanOrEqual(CARD_HEIGHT);
    const panels = [L.scorePanel, L.trioPanel, L.graphPanel, L.tablePanel];
    for (const panel of [L.identityPanel, ...panels]) {
      expect(panel.x).toBeGreaterThan(frame.x);
      expect(panel.x + panel.width).toBeLessThan(frame.x + frame.width);
      expect(panel.y + panel.height).toBeLessThan(frame.y + frame.height);
    }
    panels.slice(1).forEach((panel, index) => {
      const above = panels[index];
      expect(panel.y, "chevauchement").toBeGreaterThan(above.y + above.height);
    });
    expect(L.scorePanel.y).toBeGreaterThan(L.identityPanel.y + L.identityPanel.height);
  });

  it("chaque texte tombe dans son cartouche", () => {
    const { identity } = L;
    for (const rows of [identity.single, identity.withNote]) {
      expect(inside(L.identityPanel, identity.x, rows.nameY)).toBe(true);
      expect(inside(L.identityPanel, identity.x, rows.dateY)).toBe(true);
      expect(rows.dateY).toBeGreaterThan(rows.nameY);
    }
    expect(inside(L.identityPanel, identity.x, identity.withNote.noteY)).toBe(true);
    expect(identity.withNote.noteY).toBeGreaterThan(identity.withNote.dateY);
    expect(inside(L.scorePanel, L.scoreLabel.x, L.scoreLabel.y)).toBe(true);
    expect(inside(L.scorePanel, L.score.x, L.score.y)).toBe(true);
    for (const x of L.trio.columns) {
      expect(inside(L.trioPanel, x, L.trio.valueY)).toBe(true);
      expect(inside(L.trioPanel, x, L.trio.labelY)).toBe(true);
    }
    for (const y of [L.table.headerY, ...L.table.rows]) {
      expect(inside(L.tablePanel, L.table.labelX, y)).toBe(true);
      expect(inside(L.tablePanel, L.table.pointsX, y)).toBe(true);
    }
    // La note de bas de carte : sous le tableau, dans le cadre.
    expect(L.footnote.y).toBeGreaterThan(L.tablePanel.y + L.tablePanel.height);
    expect(L.footnote.y).toBeLessThan(L.frame.y + L.frame.height);
  });

  it("le pseudo, l'année et sa nuance tiennent dans la largeur du cartouche", () => {
    const { identity } = L;
    expect(identity.x - identity.maxWidth / 2).toBeGreaterThanOrEqual(L.identityPanel.x);
    expect(identity.x + identity.maxWidth / 2).toBeLessThanOrEqual(L.identityPanel.x + L.identityPanel.width);
  });

  it("les filets du tableau restent dans leur cartouche, et chaque colonne est centrée entre ses filets", () => {
    const { table } = L;
    const [countRule, pointsRule] = table.columnRules;
    expect(table.rulesLeft).toBeGreaterThan(L.tablePanel.x);
    expect(table.rulesRight).toBeLessThan(L.tablePanel.x + L.tablePanel.width);
    expect(table.countX).toBe((countRule + pointsRule) / 2);
    expect(table.pointsX).toBe((pointsRule + table.rulesRight) / 2);
  });

  it("la grille a une colonne par case du trio et une barre minimale positive", () => {
    expect(L.trio.columns).toHaveLength(3);
    expect(L.graph.minBarHeight).toBeGreaterThan(0);
    expect(L.graph.minBarHeight).toBeLessThan(L.graph.maxHeight);
  });

  it("le tableau : 8 lignes croissantes, un séparateur entre deux, des colonnes entre leurs filets", () => {
    const { table } = L;
    expect(table.rows).toHaveLength(YEAR_TABLE_ROW_COUNT);
    table.rows.slice(1).forEach((y, index) => expect(y).toBeGreaterThan(table.rows[index]));
    table.rowRules.forEach((rule, index) => {
      expect(rule).toBeGreaterThan(table.rows[index]);
      expect(rule).toBeLessThan(table.rows[index + 1]);
    });
    const [countRule, pointsRule] = table.columnRules;
    expect(table.labelX + table.labelMaxWidth).toBeLessThanOrEqual(countRule);
    expect(table.countX - table.cellMaxWidth / 2).toBeGreaterThanOrEqual(countRule);
    expect(table.countX + table.cellMaxWidth / 2).toBeLessThanOrEqual(pointsRule);
    expect(table.pointsX - table.cellMaxWidth / 2).toBeGreaterThanOrEqual(pointsRule);
  });

  it("le graphe : 12 barres dans le cartouche, assez espacées pour leur largeur, initiales sous la ligne de base", () => {
    const { graph } = L;
    expect(graph.centers).toHaveLength(12);
    graph.centers.slice(1).forEach((x, index) => expect(x - graph.centers[index]).toBeGreaterThan(graph.barWidth));
    for (const x of graph.centers) expect(inside(L.graphPanel, x, graph.baseY - graph.maxHeight)).toBe(true);
    expect(graph.initialY).toBeGreaterThan(graph.baseY);
    expect(inside(L.graphPanel, graph.centers[0], graph.initialY)).toBe(true);
  });

  it("le masque photo tient dans le cadre, à gauche du cartouche d'identité", () => {
    const { avatar, frame } = L;
    expect(avatar.cx - avatar.rx).toBeGreaterThan(frame.x);
    expect(avatar.cy - avatar.rx).toBeGreaterThan(frame.y);
    expect(avatar.cx + avatar.rx).toBeLessThan(L.identityPanel.x);
  });
});

describe("loadYearThemeFonts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("charge toutes les polices du thème sans rien rejeter", async () => {
    vi.resetModules();
    const added: string[] = [];
    vi.stubGlobal(
      "FontFace",
      class {
        constructor(public family: string) {}
        load() {
          return Promise.resolve(this);
        }
      },
    );
    vi.stubGlobal("document", { fonts: { add: (face: { family: string }) => added.push(face.family) } });
    const { loadYearThemeFonts } = await import("./render-year-card");
    await expect(loadYearThemeFonts(YEAR_SHARE_THEMES[2])).resolves.toEqual([]);
    expect(added.length).toBe(new Set(yearThemeFontKeys(YEAR_SHARE_THEMES[2])).size);
  });
});
