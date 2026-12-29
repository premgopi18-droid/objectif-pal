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
import { formatObjectiveCell, type ShareCardData } from "@/lib/share/card-data";
import { CARD_HEIGHT, CARD_WIDTH, type ShareFontKey, type ShareTheme, versionedBackgroundUrl } from "@/lib/share/themes";
import { toUpperText } from "@/lib/locale";

/**
 * Le moteur de rendu de la carte du MOIS (§4.15, issue #263) — canvas, côté
 * client uniquement. Le rendu reproduit le labo de calage
 * (`docs/protos/proto-share-cards.html`) : mêmes coordonnées, mêmes règles. Les
 * briques communes (polices, texte, avatar, export) vivent dans
 * `canvas-text.ts`, partagées avec la carte de l'année (#371).
 */

function themeFontKeys(theme: ShareTheme): ShareFontKey[] {
  return [
    theme.name.style.font,
    theme.month.style.font,
    theme.score.style.font,
    theme.objectives.valueStyle.font,
    theme.table.countStyle.font,
    theme.table.points.style.font,
  ];
}

/** Charge les polices du thème — voir `loadShareFonts` (une absente dégrade, ne bloque jamais). */
export const loadThemeFonts = (theme: ShareTheme): Promise<ShareFontKey[]> => loadShareFonts(themeFontKeys(theme));

// --- Les blocs de la carte ---------------------------------------------------

function drawObjectives(ctx: Ctx, theme: ShareTheme, data: ShareCardData): void {
  const spec = theme.objectives;
  data.objectives.forEach((cell, index) => {
    const row = index % 3;
    const valueRight = index < 3 ? spec.leftValueRight : spec.rightValueRight;
    drawText(ctx, formatObjectiveCell(cell), valueRight, spec.textRows[row], spec.valueStyle, { align: "right" });

    if (cell === null || cell.ratio <= 0) return;
    const [barStart, barEnd] = index < 3 ? spec.leftBar : spec.rightBar;
    const inset = 6;
    const width = (barEnd - barStart - inset * 2) * cell.ratio;
    const height = Math.max(6, spec.barHeight - 6);
    const top = spec.barRows[row] - height / 2;
    ctx.save();
    ctx.fillStyle =
      typeof spec.gaugeFill === "string"
        ? spec.gaugeFill
        : cssGradient(ctx, spec.gaugeFill, barStart + inset, top, width, height);
    ctx.beginPath();
    ctx.roundRect(barStart + inset, top, width, height, Math.min(spec.gaugeRadius, height / 2));
    ctx.fill();
    ctx.restore();
  });
}

function drawCounts(ctx: Ctx, theme: ShareTheme, data: ShareCardData): void {
  data.counts.forEach((count, index) => {
    drawText(ctx, String(count), theme.table.x, theme.table.rows[index], theme.table.countStyle);
  });
}

/**
 * La colonne PTS : ce que chaque ligne rapporte, à l'encre du signe — gain,
 * malus, ou l'encre neutre du zéro (§4.15).
 */
function drawPoints(ctx: Ctx, theme: ShareTheme, data: ShareCardData): void {
  const { x, style, penaltyColor, zeroColor = theme.table.countStyle.color, align = "center", dy = 0 } = theme.table.points;
  data.points.forEach((points, index) => {
    const color = points > 0 ? style.color : points < 0 ? penaltyColor : zeroColor;
    drawText(ctx, formatPoints(points), x, theme.table.rows[index] + dy, { ...style, color }, { align });
  });
}

// --- L'entrée du moteur ------------------------------------------------------

/**
 * Rend la carte complète sur un canvas (1024×1536). Charge polices et images
 * si nécessaire ; l'avatar manquant (ou en échec) devient l'initiale sur le
 * dégradé — la carte reste toujours présentable.
 */
export async function renderShareCard(
  canvas: HTMLCanvasElement,
  theme: ShareTheme,
  data: ShareCardData,
  avatarUrl: string | null,
): Promise<void> {
  const [background, avatar] = await Promise.all([
    loadCardImage(versionedBackgroundUrl(theme.background)),
    avatarUrl === null ? Promise.resolve(null) : loadCardImage(avatarUrl).catch(() => null),
    loadThemeFonts(theme),
  ]);

  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("canvas 2d indisponible");

  ctx.drawImage(background, 0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawAvatar(ctx, theme.avatar, avatar, toUpperText(data.name[0] ?? "?"));
  drawNameText(ctx, data.name, theme.name.x, theme.name.y, theme.name.style, { maxWidth: theme.name.maxWidth });
  drawText(ctx, data.monthLabel, theme.month.x, theme.month.y, theme.month.style, { maxWidth: theme.month.maxWidth });
  drawText(ctx, data.score, theme.score.x, theme.score.y, theme.score.style, { maxWidth: theme.score.maxWidth });
  drawObjectives(ctx, theme, data);
  drawCounts(ctx, theme, data);
  drawPoints(ctx, theme, data);
}
