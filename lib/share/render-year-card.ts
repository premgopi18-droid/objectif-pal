import { formatPoints } from "@/lib/scoring/report-text";
import {
  cssGradient,
  drawAvatar,
  drawNameText,
  drawText,
  loadCardImage,
  loadShareFonts,
  type Ctx,
} from "@/lib/share/canvas-text";
import { CARD_HEIGHT, CARD_WIDTH, type ShareFontKey } from "@/lib/share/themes";
import type { YearShareCardData } from "@/lib/share/year-card-data";
import {
  versionedYearBackgroundUrl,
  YEAR_SHARE_LAYOUT as L,
  yearThemeFontKeys,
  type YearShareTheme,
} from "@/lib/share/year-themes";

/**
 * Le moteur de rendu de la carte de l'ANNÉE (#371) — canvas, côté client
 * uniquement, comme celle du mois (§4.15 : rien ne part sur un serveur). Le
 * fond ne porte que les cadres (`scripts/gen-year-share-backgrounds.mts`) ;
 * tout le texte et le graphe s'écrivent ici, sur LA grille `YEAR_SHARE_LAYOUT`
 * qui a dessiné ces cadres.
 */

/** Charge les polices du thème — une absente dégrade, ne bloque jamais (`loadShareFonts`). */
export const loadYearThemeFonts = (theme: YearShareTheme): Promise<ShareFontKey[]> =>
  loadShareFonts(yearThemeFontKeys(theme));

function drawHeader(ctx: Ctx, theme: YearShareTheme, data: YearShareCardData): void {
  const { identity } = L;
  drawText(ctx, data.brand, L.brand.x, L.brand.y, theme.text.brand, { maxWidth: L.brand.maxWidth });
  const rows = data.dateNote === null ? identity.single : identity.withNote;
  drawNameText(ctx, data.name, identity.x, rows.nameY, theme.text.name, { maxWidth: identity.maxWidth });
  drawText(ctx, data.dateLabel, identity.x, rows.dateY, theme.text.date, { maxWidth: identity.maxWidth });
  if (data.dateNote !== null) {
    drawText(ctx, data.dateNote, identity.x, identity.withNote.noteY, theme.text.dateNote, { maxWidth: identity.maxWidth });
  }
  drawText(ctx, data.scoreLabel, L.scoreLabel.x, L.scoreLabel.y, theme.text.scoreLabel, { maxWidth: L.scoreLabel.maxWidth });
  drawText(ctx, data.score, L.score.x, L.score.y, theme.text.score, { maxWidth: L.score.maxWidth });
}

function drawTrio(ctx: Ctx, theme: YearShareTheme, data: YearShareCardData): void {
  data.trio.forEach((cell, index) => {
    const x = L.trio.columns[index];
    if (x === undefined) return;
    drawText(ctx, cell.value, x, L.trio.valueY, theme.text.trioValue, { maxWidth: L.trio.valueMaxWidth });
    drawText(ctx, cell.label, x, L.trio.labelY, theme.text.trioLabel, { maxWidth: L.trio.valueMaxWidth });
  });
}

/** Les 12 barres du rythme : hauteur relative au mois record, pied sur la ligne de base du fond. */
function drawGraph(ctx: Ctx, theme: YearShareTheme, data: YearShareCardData): void {
  const { graph } = L;
  const top = graph.baseY - graph.maxHeight;
  data.graph.forEach((bar, index) => {
    const center = graph.centers[index];
    if (center === undefined) return;
    drawText(ctx, bar.initial, center, graph.initialY, theme.text.graphInitial);
    if (bar.ratio <= 0) return;
    const height = Math.max(graph.minBarHeight, bar.ratio * graph.maxHeight);
    const left = center - graph.barWidth / 2;
    ctx.save();
    const fill = bar.beforeArrival ? theme.bars.retroFill : theme.bars.fill;
    // Le dégradé couvre la hauteur MAXIMALE : une petite barre en montre le pied, la plus haute tout.
    ctx.fillStyle = typeof fill === "string" ? fill : cssGradient(ctx, fill, left, top, graph.barWidth, graph.maxHeight);
    ctx.beginPath();
    ctx.roundRect(left, graph.baseY - height, graph.barWidth, height, [theme.bars.radius, theme.bars.radius, 0, 0]);
    ctx.fill();
    ctx.restore();
  });
}

/** Le tableau : catégories, achats non lus, objectifs — la colonne des points à l'encre du signe. */
function drawTable(ctx: Ctx, theme: YearShareTheme, data: YearShareCardData): void {
  const { table } = L;
  const { points } = theme;
  drawText(ctx, data.tableHeaders.label, table.labelX, table.headerY, theme.text.tableHeader, { align: "left" });
  drawText(ctx, data.tableHeaders.count, table.countX, table.headerY, theme.text.tableHeader);
  drawText(ctx, data.tableHeaders.points, table.pointsX, table.headerY, theme.text.tableHeader);
  data.rows.forEach((row, index) => {
    const y = table.rows[index];
    if (y === undefined) return;
    drawText(ctx, row.label, table.labelX, y, theme.text.tableLabel, { align: "left", maxWidth: table.labelMaxWidth });
    drawText(ctx, row.count, table.countX, y, theme.text.count, { maxWidth: table.cellMaxWidth });
    const color = row.points > 0 ? points.style.color : row.points < 0 ? points.penaltyColor : points.zeroColor;
    drawText(ctx, formatPoints(row.points), table.pointsX, y, { ...points.style, color }, { maxWidth: table.cellMaxWidth });
  });
}

/**
 * Rend la carte complète (1024×1536). L'avatar manquant (ou en échec) devient
 * l'initiale sur le dégradé — la carte reste toujours présentable.
 */
export async function renderYearCard(
  canvas: HTMLCanvasElement,
  theme: YearShareTheme,
  data: YearShareCardData,
  avatarUrl: string | null,
): Promise<void> {
  const [background, avatar] = await Promise.all([
    loadCardImage(versionedYearBackgroundUrl(theme.background)),
    avatarUrl === null ? Promise.resolve(null) : loadCardImage(avatarUrl).catch(() => null),
    loadYearThemeFonts(theme),
  ]);

  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("canvas 2d indisponible");

  ctx.drawImage(background, 0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawAvatar(ctx, L.avatar, avatar, Array.from(data.name)[0] ?? "?");
  drawHeader(ctx, theme, data);
  drawTrio(ctx, theme, data);
  drawGraph(ctx, theme, data);
  drawTable(ctx, theme, data);
  if (data.footnote !== null) {
    drawText(ctx, data.footnote, L.footnote.x, L.footnote.y, theme.text.footnote, { maxWidth: L.footnote.maxWidth });
  }
}
