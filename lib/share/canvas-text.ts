import { arcGlyphPlacements, splitGraphemes } from "@/lib/share/arc-layout";
import { SHARE_FONTS, type ShareFontKey, type ShareGradient, type ShareTextStyle } from "@/lib/share/themes";

/**
 * Les briques canvas COMMUNES aux cartes de partage (§4.15) — la carte du mois
 * (`render-card.ts`) et celle de l'année (`render-year-card.ts`, #371) : polices
 * auto-hébergées, images, texte et avatar. Côté client uniquement : tout se
 * dessine sur l'appareil, rien ne part sur un serveur.
 *
 * Parité CSS assumée explicitement (le labo de calage fait foi) :
 * - centrage vertical par la boîte de ligne (`line-height: 1`) : la ligne de
 *   base tombe à y + (ascender − descender) / 2 — métriques de police, pas
 *   boîte des glyphes, sinon « 0 » et « +48,5 » ne se centreraient pas pareil ;
 * - l'interlettrage traîne après le dernier glyphe : la largeur utile le
 *   retranche (le proto compensait par margin-right négatif) ;
 * - les ombres CSS se peignent premier-listé AU-DESSUS : le canvas les dessine
 *   en ordre inverse, puis contour, puis remplissage ;
 * - rétrécissement automatique réservé aux zones à `maxWidth` (instances
 *   uniques) — les valeurs répétées gardent leur corps fixe.
 */

const FONT_BASE_PATH = "/share/fonts/";

/** Le dégradé signature de l'app — le repli avatar (initiale) le porte. */
const FALLBACK_AVATAR_GRADIENT: [string, string] = ["#e33d8f", "#38d1c1"];

export type Ctx = CanvasRenderingContext2D;

// --- Chargement (poli, mutualisé) ------------------------------------------

const loadedFontKeys = new Set<ShareFontKey>();

/**
 * Charge des polices (woff2 auto-hébergés) — une seule fois chacune. Une police
 * introuvable DÉGRADE le rendu (le canvas retombe sur une police système) mais
 * ne le bloque jamais : un client resté sur un ancien bundle peut demander une
 * police retirée depuis (review #356), et la carte doit partir quand même.
 * L'échec n'est pas mémorisé : un rendu suivant retentera. Renvoie les clés qui
 * n'ont pas pu être chargées.
 */
export async function loadShareFonts(keys: readonly ShareFontKey[]): Promise<ShareFontKey[]> {
  const failed: ShareFontKey[] = [];
  await Promise.all(
    [...new Set(keys)].map(async (key) => {
      if (loadedFontKeys.has(key)) return;
      const font = SHARE_FONTS[key];
      const face = new FontFace(font.family, `url(${FONT_BASE_PATH}${font.file})`, {
        weight: String(font.weight),
        style: font.italic ? "italic" : "normal",
      });
      try {
        await face.load();
      } catch {
        failed.push(key);
        return;
      }
      document.fonts.add(face);
      loadedFontKeys.add(key);
    }),
  );
  return failed;
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();

/**
 * Charge une image dessinable au canvas. `crossOrigin` : l'avatar vient du
 * Storage Supabase — sans lui, le canvas serait « tainted » et `toBlob`
 * refuserait d'exporter.
 *
 * Les `blob:` (photos d'invités, uniques par choix puis révoquées) ne sont
 * JAMAIS mises en cache : le Map module-level ne se vide pas, et retenir
 * chaque photo décodée ferait gonfler la mémoire à chaque invité du live
 * (review #267). Les URLs stables (fonds, avatar) restent cachées.
 */
export function loadCardImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => {
      imageCache.delete(src);
      reject(new Error(`image introuvable : ${src}`));
    };
    image.src = src;
  });
  if (!src.startsWith("blob:")) imageCache.set(src, promise);
  return promise;
}

// --- Texte ------------------------------------------------------------------

function cssFont(style: ShareTextStyle): string {
  const font = SHARE_FONTS[style.font];
  return `${font.italic ? "italic " : ""}${font.weight} ${style.size}px "${font.family}"`;
}

/** La ligne de base d'un texte centré dans sa boîte de ligne (`line-height: 1`). */
function lineBoxBaseline(ctx: Ctx, y: number): number {
  const metrics = ctx.measureText("Hg");
  return y + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
}

/**
 * Firefox n'implémente pas `letterSpacing` sur le canvas : l'affectation y est
 * inerte et le texte se dessine resserré — dégradation ASSUMÉE (mesure et
 * rendu partagent le même état, tout reste centré). Le prototype fait foi :
 * une affectation ratée laisserait une propriété propre trompeuse (review #264).
 */
const letterSpacingSupported = (): boolean =>
  typeof CanvasRenderingContext2D !== "undefined" && "letterSpacing" in CanvasRenderingContext2D.prototype;

/**
 * Largeur utile du texte : l'interlettrage traînant du dernier glyphe est
 * retranché — seulement s'il s'applique réellement (sinon le centre glisserait
 * de ls/2 sur les navigateurs sans letterSpacing).
 */
function usefulWidth(ctx: Ctx, text: string, style: ShareTextStyle): number {
  const trailing = letterSpacingSupported() ? (style.letterSpacing ?? 0) * style.size : 0;
  return Math.max(1, ctx.measureText(text).width - trailing);
}

function applyLetterSpacing(ctx: Ctx, style: ShareTextStyle): void {
  if (!letterSpacingSupported()) return;
  ctx.letterSpacing = `${(style.letterSpacing ?? 0) * style.size}px`;
}

function textPaint(ctx: Ctx, style: ShareTextStyle, x: number, width: number, baseline: number): string | CanvasGradient {
  if (style.gradient === undefined) return style.color ?? "#000000";
  return cssGradient(ctx, style.gradient, x - width / 2, baseline - style.size * 0.72, width, style.size);
}

/** Un dégradé à l'angle CSS (0° = vers le haut, 90° = vers la droite) sur une boîte. */
export function cssGradient(ctx: Ctx, gradient: ShareGradient, x: number, y: number, width: number, height: number): CanvasGradient {
  const angle = (gradient.angleDeg * Math.PI) / 180;
  const dirX = Math.sin(angle);
  const dirY = -Math.cos(angle);
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  // La longueur de la ligne de dégradé, comme en CSS.
  const length = Math.abs(width * dirX) + Math.abs(height * dirY);
  const paint = ctx.createLinearGradient(
    centerX - (dirX * length) / 2,
    centerY - (dirY * length) / 2,
    centerX + (dirX * length) / 2,
    centerY + (dirY * length) / 2,
  );
  for (const stop of gradient.stops) paint.addColorStop(stop.at, stop.color);
  return paint;
}

export type TextAlign = "center" | "left" | "right";

/**
 * Le texte tel que les polices des cartes savent le dessiner (review #418) :
 * `formatNumber` groupe les milliers par l'espace fine insécable U+202F, qu'AUCUNE
 * des polices auto-hébergées ne porte — le canvas la prendrait dans une police
 * système, de largeur variable selon l'appareil. L'espace insécable U+00A0, que
 * toutes portent (test de contrat `card-fonts.test.ts`), la remplace.
 */
export const toCardGlyphs = (text: string): string => text.replace(/\u202f/g, "\u00a0");

/**
 * Dessine un texte : ombres (ordre CSS), contour, remplissage — avec
 * rétrécissement automatique si `maxWidth` est fourni (instances uniques).
 */
export function drawText(
  ctx: Ctx,
  rawText: string,
  x: number,
  y: number,
  style: ShareTextStyle,
  options: { maxWidth?: number; align?: TextAlign } = {},
): void {
  const text = toCardGlyphs(rawText);
  ctx.save();
  ctx.font = cssFont(style);
  applyLetterSpacing(ctx, style);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  const width = usefulWidth(ctx, text, style);
  const scale = options.maxWidth !== undefined ? Math.min(1, options.maxWidth / width) : 1;
  const baseline = lineBoxBaseline(ctx, y);
  const anchorX =
    options.align === "right" ? x - width * scale : options.align === "left" ? x : x - (width * scale) / 2;

  // Échelle et penché autour du point d'ancrage — comme le span du proto.
  ctx.translate(anchorX, baseline);
  if (scale !== 1) ctx.scale(scale, scale);
  // Étirement vertical autour de la ligne de base : le pied des glyphes reste en place.
  if (style.scaleY !== undefined) ctx.scale(1, style.scaleY);
  const applySkew = () => {
    if (style.skewDeg) ctx.transform(1, 0, Math.tan((style.skewDeg * Math.PI) / 180), 1, 0, 0);
  };

  const paint = textPaint(ctx, style, width / 2, width, 0);

  // Les trois couches d'un texte, à l'origine courante.
  const paintRun = (run: string, left: number) => {
    // CSS peint la première ombre AU-DESSUS des suivantes → ordre inverse ici.
    for (const shadow of [...(style.shadows ?? [])].reverse()) {
      ctx.save();
      ctx.shadowColor = shadow.color;
      ctx.shadowOffsetX = shadow.dx;
      ctx.shadowOffsetY = shadow.dy;
      ctx.shadowBlur = shadow.blur;
      ctx.fillStyle = paint;
      ctx.fillText(run, left, 0);
      ctx.restore();
    }
    if (style.stroke) {
      ctx.lineWidth = style.stroke.width;
      ctx.lineJoin = "round";
      ctx.strokeStyle = style.stroke.color;
      ctx.strokeText(run, left, 0);
    }
    ctx.fillStyle = paint;
    ctx.fillText(run, left, 0);
  };

  if (style.arcRadius === undefined) {
    applySkew();
    paintRun(text, 0);
  } else {
    // Texte cintré : chaque glyphe sur l'arc, incliné sur sa tangente, autour du
    // centre du mot. Le rayon est en px de la carte : un pseudo rétréci garde la
    // courbure de son cartouche. Les ombres restent verticales (le canvas les
    // décale dans l'espace de l'écran, pas dans celui du glyphe).
    const characters = splitGraphemes(text);
    const prefixWidths = characters.map((_, index) => ctx.measureText(characters.slice(0, index).join("")).width);
    prefixWidths.push(ctx.measureText(text).width);
    const spacing = letterSpacingSupported() ? (style.letterSpacing ?? 0) * style.size : 0;
    arcGlyphPlacements(prefixWidths, spacing, style.arcRadius / scale).forEach((glyph, index) => {
      ctx.save();
      ctx.translate(width / 2 + glyph.x, glyph.y);
      ctx.rotate(glyph.angle);
      applySkew();
      paintRun(characters[index], -glyph.width / 2);
      ctx.restore();
    });
  }
  ctx.restore();
}

// --- Le nom sur deux lignes (#403) ---------------------------------------------

/**
 * L'échelle maximale des deux lignes : leur bloc (2 × 0,46 × 1 ≈ 0,92 corps)
 * tient dans la boîte d'UNE ligne — les cartouches du mois, calés au labo pour
 * une ligne au pixel près, la contiennent (vérifié au rendu sur les 11 thèmes).
 */
export const TWO_LINE_MAX_SCALE = 0.46;
/** L'interligne des deux lignes, en corps rétréci. */
export const TWO_LINE_SPACING = 1;

/**
 * Toutes les façons de couper un nom en deux lignes, à chaque espace (les
 * espaces multiples comptent pour une). Un seul mot : aucune coupe.
 */
export function twoLineSplits(text: string): [string, string][] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  return words.slice(1).map((_, index) => [words.slice(0, index + 1).join(" "), words.slice(index + 1).join(" ")]);
}

function measureTextWidth(ctx: Ctx, text: string, style: ShareTextStyle): number {
  ctx.save();
  ctx.font = cssFont(style);
  applyLetterSpacing(ctx, style);
  const width = usefulWidth(ctx, text, style);
  ctx.restore();
  return width;
}

/**
 * La demi-hauteur des capitales au corps plein, étirement vertical compris, en
 * px. \`drawText\` rétrécit autour de la ligne de base du corps plein (le pied
 * des glyphes reste en place) : une ligne à l'échelle \`s\` voit le centre de
 * ses capitales descendre de cette demi-hauteur × (1 − s). Les cartouches du
 * labo sont calés sur le centre des capitales d'une ligne pleine.
 */
function capitalHalfHeight(ctx: Ctx, style: ShareTextStyle): number {
  ctx.save();
  ctx.font = cssFont(style);
  const capitalHeight = ctx.measureText("H").actualBoundingBoxAscent;
  ctx.restore();
  return (capitalHeight * (style.scaleY ?? 1)) / 2;
}

/**
 * Un nom : sur une ligne, sauf si deux lignes l'écrivent PLUS GRAND (review
 * #404 : un nom qui tenait à ×0,5 ne doit jamais rapetisser en se coupant).
 * La coupe retenue est celle dont la plus large ligne est la plus étroite
 * (mesurée, pas comptée en caractères). Les deux lignes passent par le
 * rétrécissement de \`drawText\` (contour et ombres suivent) et gardent le
 * centre visuel du nom sur une ligne. Le texte cintré reste sur une ligne :
 * l'arc ne se dédouble pas.
 */
export function drawNameText(
  ctx: Ctx,
  rawText: string,
  x: number,
  y: number,
  style: ShareTextStyle,
  options: { maxWidth: number; align?: TextAlign },
): void {
  const text = toCardGlyphs(rawText);
  const singleScale = Math.min(1, options.maxWidth / measureTextWidth(ctx, text, style));
  const best =
    singleScale < TWO_LINE_MAX_SCALE && style.arcRadius === undefined
      ? twoLineSplits(text)
          .map((lines) => ({ lines, widths: lines.map((line) => measureTextWidth(ctx, line, style)) }))
          .reduce<{ lines: [string, string]; widths: number[] } | null>(
            (current, candidate) =>
              current === null || Math.max(...candidate.widths) < Math.max(...current.widths) ? candidate : current,
            null,
          )
      : null;
  const scale = best === null ? 0 : Math.min(TWO_LINE_MAX_SCALE, options.maxWidth / Math.max(...best.widths));
  if (best === null || scale <= singleScale) {
    drawText(ctx, text, x, y, style, options);
    return;
  }
  const offset = (style.size * scale * TWO_LINE_SPACING) / 2;
  // On remonte de ce que le rétrécissement fait descendre : le bloc garde le centre visuel d'une ligne pleine.
  const center = y - capitalHalfHeight(ctx, style) * (1 - scale);
  best.lines.forEach((line, index) => {
    drawText(ctx, line, x, index === 0 ? center - offset : center + offset, style, {
      align: options.align,
      maxWidth: best.widths[index] * scale,
    });
  });
}

// --- L'avatar -----------------------------------------------------------------

/** Le masque photo : une ellipse — `ry` omis = cercle. */
export type AvatarMask = { cx: number; cy: number; rx: number; ry?: number };

/**
 * La photo dans son masque, en « cover » : le masque est TOUJOURS rempli,
 * jamais déformé, jamais dépassé. Sans photo (ou en échec) : l'initiale sur le
 * dégradé signature, comme dans l'app.
 */
export function drawAvatar(ctx: Ctx, mask: AvatarMask, avatar: HTMLImageElement | null, initial: string): void {
  const { cx, cy, rx } = mask;
  const ry = mask.ry ?? rx;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  if (avatar !== null) {
    const scale = Math.max((rx * 2) / avatar.naturalWidth, (ry * 2) / avatar.naturalHeight);
    const drawWidth = avatar.naturalWidth * scale;
    const drawHeight = avatar.naturalHeight * scale;
    ctx.drawImage(avatar, cx - drawWidth / 2, cy - drawHeight / 2, drawWidth, drawHeight);
  } else {
    const paint = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
    paint.addColorStop(0, FALLBACK_AVATAR_GRADIENT[0]);
    paint.addColorStop(1, FALLBACK_AVATAR_GRADIENT[1]);
    ctx.fillStyle = paint;
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    ctx.font = `900 ${Math.round(ry)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#14121a";
    ctx.fillText(initial, cx, cy + ry * 0.04);
  }
  ctx.restore();
}

/** L'image à partager — JPEG qualité 0,9 (~300 Ko), parfait pour une feuille native. */
export function shareCardBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob !== null ? resolve(blob) : reject(new Error("export de la carte impossible"))),
      "image/jpeg",
      0.9,
    );
  });
}
