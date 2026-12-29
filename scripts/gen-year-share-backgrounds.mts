/**
 * Génère les FONDS de la carte de l'année (#371, specs §4.19) — Néon, Manga,
 * Grimoire — et leurs vignettes.
 *
 * Contrairement aux fonds du mois (illustrations générées par Prem, calées au
 * labo), ceux-ci sont DESSINÉS EN CODE depuis la grille `YEAR_SHARE_LAYOUT` :
 * SVG → sharp (librsvg) → WebP. Ils ne portent AUCUN texte — les cadres, les
 * séparateurs et l'ornement seulement ; le moteur écrit tout le reste avec les
 * polices auto-hébergées. Conséquence : une seule source de vérité pour la
 * géométrie (le cadre et le texte ne peuvent pas se décaler), et aucun libellé
 * incrusté à traduire un jour (§4.18).
 *
 * Déterministe (aléa à graine fixe) : relancer sans toucher à la grille rend
 * les mêmes images — à version de sharp/librsvg égale (une montée de version
 * peut changer quelques octets ; la géométrie, elle, ne bouge pas). Toucher à la grille = relancer ET bumper
 * `YEAR_SHARE_BACKGROUND_VERSION`.
 *
 * Usage : `npm run share:year-backgrounds` (les WebP sont committés).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { type CardRect, YEAR_SHARE_LAYOUT as L } from "@/lib/share/year-themes";

const WIDTH = 1024;
const HEIGHT = 1536;
const BACKGROUND_QUALITY = 86;
const THUMBNAIL_WIDTH = 128; // mêmes réglages que scripts/gen-share-thumbs.mjs
const THUMBNAIL_QUALITY = 75;
const RANDOM_SEED = 2026;

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const themesDirectory = join(projectRoot, "public", "share", "themes");

/** Aléa à graine fixe (mulberry32) : les mêmes lignes, étoiles et éclats à chaque génération. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Les cinq cartouches de la grille, dans l'ordre de lecture. */
const PANELS: readonly CardRect[] = [L.identityPanel, L.scorePanel, L.trioPanel, L.graphPanel, L.tablePanel];

const rect = (r: CardRect, attributes: string, inset = 0, radius = r.radius): string =>
  `<rect x="${r.x + inset}" y="${r.y + inset}" width="${r.width - 2 * inset}" height="${r.height - 2 * inset}" rx="${Math.max(0, radius - inset)}" ${attributes}/>`;

const line = (x1: number, y1: number, x2: number, y2: number, attributes: string): string =>
  `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" ${attributes}/>`;

/** Les séparateurs de la grille (trio, graphe, tableau) — le style change, pas la géométrie. */
function gridRules(styles: { divider: string; baseline: string; headerRule: string; rowRule: string; columnRule: string }): string {
  const { trio, graph, table } = L;
  return [
    ...trio.dividers.map((x) => line(x, trio.dividerTop, x, trio.dividerBottom, styles.divider)),
    line(graph.left - 12, graph.baseY, graph.right + 12, graph.baseY, styles.baseline),
    line(table.rulesLeft, table.headerRuleY, table.rulesRight, table.headerRuleY, styles.headerRule),
    ...table.rowRules.map((y) => line(table.rulesLeft, y, table.rulesRight, y, styles.rowRule)),
    ...table.columnRules.map((x) => line(x, table.rulesTop, x, table.rulesBottom, styles.columnRule)),
  ].join("");
}

const svgDocument = (defs: string, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><defs>${defs}</defs>${body}</svg>`;

// ─── Néon : nuit synthwave, cadres lumineux rose → violet → cyan ───────────────

function neonBackground(): string {
  const random = seededRandom(RANDOM_SEED);
  const stars = Array.from({ length: 140 }, () => {
    const radius = random() < 0.85 ? 0.8 + random() * 0.9 : 1.6 + random() * 1.2;
    return `<circle cx="${round(random() * WIDTH)}" cy="${round(random() * HEIGHT)}" r="${round(radius)}" fill="#ffffff" opacity="${round(0.25 + random() * 0.6)}"/>`;
  }).join("");

  // La grille en perspective du sol, sous les cartouches du bas.
  const horizonY = 860;
  const vanishingX = WIDTH / 2;
  const floor = [
    ...Array.from({ length: 23 }, (_, index) => {
      const x = -1100 + index * 147;
      return line(vanishingX, horizonY, x, HEIGHT, `stroke="#7a58f2" stroke-width="1.4" opacity=".28"`);
    }),
    ...Array.from({ length: 12 }, (_, index) => {
      const y = horizonY + (HEIGHT - horizonY) * ((index + 1) / 12) ** 1.8;
      return line(0, y, WIDTH, y, `stroke="#ff45c8" stroke-width="1.4" opacity="${round(0.08 + index * 0.025)}"`);
    }),
  ].join("");

  const defs = `
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140d33"/><stop offset=".55" stop-color="#0b0820"/><stop offset="1" stop-color="#070514"/></linearGradient>
    <radialGradient id="glowPink" cx="160" cy="210" r="520" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff45c8" stop-opacity=".30"/><stop offset="1" stop-color="#ff45c8" stop-opacity="0"/></radialGradient>
    <radialGradient id="glowCyan" cx="900" cy="1320" r="560" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2bd8d8" stop-opacity=".22"/><stop offset="1" stop-color="#2bd8d8" stop-opacity="0"/></radialGradient>
    <linearGradient id="neon" x1="0" y1="0" x2="${WIDTH}" y2="${HEIGHT}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff45c8"/><stop offset=".5" stop-color="#7a58f2"/><stop offset="1" stop-color="#2bd8d8"/></linearGradient>
    <linearGradient id="floorFade" x1="0" y1="${horizonY}" x2="0" y2="${HEIGHT}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".25" stop-color="#fff" stop-opacity="1"/></linearGradient>
    <mask id="floorMask"><rect x="0" y="${horizonY}" width="${WIDTH}" height="${HEIGHT - horizonY}" fill="url(#floorFade)"/></mask>
    <filter id="glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;

  const panelFill = `fill="#120b2c" fill-opacity=".80"`;
  const neonStroke = (width: number) => `fill="none" stroke="url(#neon)" stroke-width="${width}"`;
  const body = `
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glowPink)"/>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glowCyan)"/>
    ${stars}
    <g mask="url(#floorMask)">${floor}</g>
    <g filter="url(#glow)">${rect(L.frame, neonStroke(4))}</g>
    ${rect(L.frame, `fill="none" stroke="#ffffff" stroke-opacity=".12" stroke-width="1.5"`, 12)}
    ${PANELS.map((panel) => rect(panel, panelFill)).join("")}
    <g filter="url(#glow)">
      ${PANELS.map((panel) => rect(panel, neonStroke(2.5))).join("")}
      <circle cx="${L.avatar.cx}" cy="${L.avatar.cy}" r="${L.avatar.rx + 8}" ${neonStroke(5)}/>
    </g>
    <circle cx="${L.avatar.cx}" cy="${L.avatar.cy}" r="${L.avatar.rx + 18}" fill="none" stroke="#2bd8d8" stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="3 9"/>
    ${gridRules({
      divider: `stroke="#8f6ac6" stroke-opacity=".45" stroke-width="2"`,
      baseline: `stroke="#8f6ac6" stroke-opacity=".6" stroke-width="2"`,
      headerRule: `stroke="url(#neon)" stroke-width="2"`,
      rowRule: `stroke="#8f6ac6" stroke-opacity=".22" stroke-width="1.5"`,
      columnRule: `stroke="#8f6ac6" stroke-opacity=".3" stroke-width="1.5"`,
    })}`;
  return svgDocument(defs, body);
}

// ─── Manga : papier, encre, lignes de vitesse et trame ─────────────────────────

/** Une étoile pleine à `points` branches. */
function starPath(cx: number, cy: number, outer: number, inner: number, points: number, rotation = -Math.PI / 2): string {
  const vertices = Array.from({ length: points * 2 }, (_, index) => {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (Math.PI * index) / points;
    return `${round(cx + radius * Math.cos(angle))},${round(cy + radius * Math.sin(angle))}`;
  });
  return `M${vertices.join("L")}Z`;
}

/**
 * Les bandes où le moteur écrit HORS des cartouches (la marque en haut, la note
 * en bas) : les lignes de vitesse s'y arrêtent, le papier y reste lisible.
 */
const TEXT_BANDS = [
  { top: L.brand.y - 26, bottom: L.brand.y + 26 },
  { top: L.footnote.y - 20, bottom: L.frame.y + L.frame.height },
];

function mangaBackground(): string {
  const random = seededRandom(RANDOM_SEED + 1);
  const ink = "#131110";
  const paper = "#f6f1e6";
  const panelRadius = 4;

  // Lignes de vitesse : des coins effilés qui rayonnent du score, visibles dans les marges.
  const focusX = 512;
  const focusY = 500;
  const speedLines = Array.from({ length: 150 }, (_, index) => {
    const angle = (Math.PI * 2 * (index + random() * 0.6)) / 150;
    const spread = 0.004 + random() * 0.01;
    const start = 260 + random() * 160;
    const end = 1500;
    const point = (radius: number, offset: number) =>
      `${round(focusX + radius * Math.cos(angle + offset))},${round(focusY + radius * Math.sin(angle + offset))}`;
    return `<path d="M${point(start, 0)}L${point(end, -spread)}L${point(end, spread)}Z" fill="${ink}" opacity="${round(0.55 + random() * 0.4)}"/>`;
  }).join("");

  // L'éclat derrière la photo : une explosion de case, blanche cernée d'encre.
  const burst = (() => {
    const branches = 18;
    const vertices = Array.from({ length: branches * 2 }, (_, index) => {
      const radius = index % 2 === 0 ? 168 + random() * 18 : 128;
      const angle = (Math.PI * index) / branches;
      return `${round(L.avatar.cx + radius * Math.cos(angle))},${round(L.avatar.cy + radius * Math.sin(angle))}`;
    });
    return `M${vertices.join("L")}Z`;
  })();

  const stars = [
    { x: 948, y: 384, size: 16 },
    { x: 76, y: 620, size: 14 },
    { x: 952, y: 1032, size: 15 },
    { x: 70, y: 1262, size: 16 },
    { x: 956, y: 1318, size: 13 },
  ]
    .map(({ x, y, size }) => `<path d="${starPath(x, y, size, size * 0.42, 5)}" fill="${ink}"/>`)
    .join("");

  const defs = `
    <pattern id="halftone" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="7" cy="7" r="2.6" fill="${ink}"/></pattern>
    <pattern id="halftoneFine" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4.5" cy="4.5" r="1.1" fill="${ink}"/></pattern>
    <radialGradient id="cornerFade" cx="0" cy="0" r="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <mask id="cornerMask">
      <rect width="${WIDTH}" height="${HEIGHT}" fill="#000"/>
      <circle cx="${WIDTH}" cy="0" r="380" fill="url(#cornerFade)"/>
      <circle cx="0" cy="${HEIGHT}" r="420" fill="url(#cornerFade)"/>
    </mask>
    <radialGradient id="speedFade" cx="${focusX}" cy="${focusY}" r="900" gradientUnits="userSpaceOnUse"><stop offset=".25" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="1"/></radialGradient>
    <mask id="speedMask">
      <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#speedFade)"/>
      ${TEXT_BANDS.map((band) => `<rect x="${L.frame.x}" y="${band.top}" width="${L.frame.width}" height="${band.bottom - band.top}" fill="#000"/>`).join("")}
    </mask>`;

  const panel = (r: CardRect) =>
    rect({ ...r, x: r.x + 10, y: r.y + 10 }, `fill="${ink}"`, 0, panelRadius) +
    rect(r, `fill="#fffdf8" stroke="${ink}" stroke-width="6"`, 0, panelRadius);

  const body = `
    <rect width="${WIDTH}" height="${HEIGHT}" fill="${paper}"/>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#halftoneFine)" opacity=".10"/>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#halftone)" mask="url(#cornerMask)" opacity=".85"/>
    <g mask="url(#speedMask)">${speedLines}</g>
    ${rect(L.frame, `fill="none" stroke="${ink}" stroke-width="10"`, 0, 8)}
    ${rect(L.frame, `fill="none" stroke="${ink}" stroke-width="2"`, 14, 4)}
    <path d="${burst}" transform="translate(8 8)" fill="${ink}"/>
    <path d="${burst}" fill="#fffdf8" stroke="${ink}" stroke-width="5" stroke-linejoin="miter"/>
    <circle cx="${L.avatar.cx}" cy="${L.avatar.cy}" r="${L.avatar.rx + 6}" fill="none" stroke="${ink}" stroke-width="8"/>
    ${PANELS.map(panel).join("")}
    ${stars}
    ${gridRules({
      divider: `stroke="${ink}" stroke-width="3"`,
      baseline: `stroke="${ink}" stroke-width="4"`,
      headerRule: `stroke="${ink}" stroke-width="4"`,
      rowRule: `stroke="${ink}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="6 6"`,
      columnRule: `stroke="${ink}" stroke-width="2.5"`,
    })}`;
  return svgDocument(defs, body);
}

// ─── Grimoire : cuir sombre, filets d'or, ornements aux coins ──────────────────

/** Un losange centré. */
const diamond = (cx: number, cy: number, half: number, attributes: string): string =>
  `<path d="M${cx},${cy - half}L${cx + half},${cy}L${cx},${cy + half}L${cx - half},${cy}Z" ${attributes}/>`;

/** L'ornement d'un coin du cadre, dessiné pour le coin haut-gauche puis retourné. */
function cornerOrnament(x: number, y: number, flipX: boolean, flipY: boolean): string {
  const transform = `translate(${x} ${y}) scale(${flipX ? -1 : 1} ${flipY ? -1 : 1})`;
  return `<g transform="${transform}" fill="none" stroke="url(#gold)" stroke-width="2.5" stroke-linecap="round">
    <path d="M14,92 C14,40 40,14 92,14"/>
    <path d="M28,140 C26,70 70,26 140,28"/>
    <path d="M14,92 C30,96 38,110 34,124 M92,14 C96,30 110,38 124,34"/>
    <circle cx="44" cy="44" r="9" fill="url(#gold)" stroke="none"/>
    <circle cx="44" cy="44" r="16"/>
  </g>`;
}

function grimoireBackground(): string {
  const goldStroke = (width: number) => `fill="none" stroke="url(#gold)" stroke-width="${width}"`;
  const frame = L.frame;
  const corners = [
    cornerOrnament(frame.x, frame.y, false, false),
    cornerOrnament(frame.x + frame.width, frame.y, true, false),
    cornerOrnament(frame.x, frame.y + frame.height, false, true),
    cornerOrnament(frame.x + frame.width, frame.y + frame.height, true, true),
  ].join("");

  const panelDiamonds = PANELS.flatMap((panel) => [
    diamond(panel.x + panel.width / 2, panel.y, 7, `fill="url(#gold)"`),
    diamond(panel.x + panel.width / 2, panel.y + panel.height, 7, `fill="url(#gold)"`),
  ]).join("");

  const avatarBeads = Array.from({ length: 24 }, (_, index) => {
    const angle = (Math.PI * 2 * index) / 24;
    const radius = L.avatar.rx + 20;
    return `<circle cx="${round(L.avatar.cx + radius * Math.cos(angle))}" cy="${round(L.avatar.cy + radius * Math.sin(angle))}" r="${index % 2 === 0 ? 3 : 1.8}" fill="url(#gold)"/>`;
  }).join("");

  // Deux losanges encadrent la marque, juste au-delà de sa largeur maximale.
  const brandFlourish = [-1, 1]
    .map((side) => diamond(L.brand.x + side * (L.brand.maxWidth / 2 + 18), L.brand.y, 6, `fill="url(#gold)"`))
    .join("");

  const defs = `
    <radialGradient id="leather" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#3a2618"/><stop offset=".6" stop-color="#24170e"/><stop offset="1" stop-color="#120a05"/></radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="${WIDTH}" y2="${HEIGHT}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e6c77a"/><stop offset=".3" stop-color="#9c7a38"/><stop offset=".55" stop-color="#e9cf8a"/><stop offset=".8" stop-color="#8a6a2f"/><stop offset="1" stop-color="#d9b766"/></linearGradient>
    <filter id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="noise"/>
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 .08  0 0 0 0 .05  0 0 0 0 .02  0 0 0 .55 0"/>
    </filter>
    <filter id="mottle" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".008" numOctaves="3" seed="11" result="noise"/>
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 .55  0 0 0 0 .36  0 0 0 0 .18  0 0 0 .9 -.32"/>
    </filter>
    <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000" flood-opacity=".6"/></filter>`;

  const body = `
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#leather)"/>
    <rect width="${WIDTH}" height="${HEIGHT}" filter="url(#mottle)" opacity=".5"/>
    <rect width="${WIDTH}" height="${HEIGHT}" filter="url(#grain)"/>
    ${rect(frame, goldStroke(3.5))}
    ${rect(frame, goldStroke(1.2), 12)}
    ${corners}
    ${diamond(frame.x + frame.width / 2, frame.y + frame.height, 10, `fill="url(#gold)"`)}
    ${brandFlourish}
    <g filter="url(#shadow)">${PANELS.map((panel) => rect(panel, `fill="#150d07" fill-opacity=".62"`)).join("")}</g>
    ${PANELS.map((panel) => rect(panel, goldStroke(2.2))).join("")}
    ${PANELS.map((panel) => rect(panel, `fill="none" stroke="#cfa54f" stroke-opacity=".35" stroke-width="1"`, 7)).join("")}
    ${panelDiamonds}
    <circle cx="${L.avatar.cx}" cy="${L.avatar.cy}" r="${L.avatar.rx + 8}" ${goldStroke(4)}/>
    ${avatarBeads}
    ${gridRules({
      divider: `stroke="#cfa54f" stroke-opacity=".45" stroke-width="1.5"`,
      baseline: `stroke="url(#gold)" stroke-width="2"`,
      headerRule: `stroke="url(#gold)" stroke-width="2"`,
      rowRule: `stroke="#cfa54f" stroke-opacity=".2" stroke-width="1.2"`,
      columnRule: `stroke="#cfa54f" stroke-opacity=".3" stroke-width="1.2"`,
    })}`;
  return svgDocument(defs, body);
}

const BACKGROUNDS: ReadonlyArray<{ file: string; svg: () => string }> = [
  { file: "year_neon", svg: neonBackground },
  { file: "year_manga", svg: mangaBackground },
  { file: "year_grimoire", svg: grimoireBackground },
];

mkdirSync(themesDirectory, { recursive: true });
for (const { file, svg } of BACKGROUNDS) {
  const background = await sharp(Buffer.from(svg())).resize(WIDTH, HEIGHT).webp({ quality: BACKGROUND_QUALITY }).toBuffer();
  const thumbnail = await sharp(background).resize({ width: THUMBNAIL_WIDTH }).webp({ quality: THUMBNAIL_QUALITY }).toBuffer();
  writeFileSync(join(themesDirectory, `${file}.webp`), background);
  writeFileSync(join(themesDirectory, `${file}-thumb.webp`), thumbnail);
  console.log(`${file}.webp — ${Math.round(background.length / 1024)} Ko (vignette ${Math.round(thumbnail.length / 1024)} Ko)`);
}
