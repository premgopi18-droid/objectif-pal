import type { AvatarMask } from "@/lib/share/canvas-text";
import type { ShareFontKey, ShareGradient, ShareTextStyle } from "@/lib/share/themes";

/**
 * La carte de l'ANNÉE (#371, specs §4.19) — sa grille et ses 3 thèmes.
 *
 * Différence de fond avec la carte du mois : les fonds annuels sont GÉNÉRÉS
 * depuis cette grille (`scripts/gen-year-share-backgrounds.mts`) et ne portent
 * AUCUN texte — les cadres seulement. Les libellés (« SCORE DE L'ANNÉE », les
 * catégories…) sont dessinés par le moteur depuis le fichier de copy : pas de
 * calage au labo (la géométrie est connue au pixel, c'est elle qui dessine les
 * cadres), et rien d'incrusté à traduire un jour (§4.18).
 *
 * Toucher à la grille = régénérer les fonds ET bumper
 * `YEAR_SHARE_BACKGROUND_VERSION` (le cache HTTP sert les fonds sous la même URL).
 */

export type CardRect = { x: number; y: number; width: number; height: number; radius: number };

/** Version des fonds annuels — à bumper à chaque régénération (cf. `SHARE_BACKGROUND_VERSION`). */
export const YEAR_SHARE_BACKGROUND_VERSION = 1;

/** Le nombre de lignes du tableau : les 6 catégories, l'achat non lu, les objectifs atteints. */
export const YEAR_TABLE_ROW_COUNT = 8;

const TABLE_FIRST_ROW_Y = 1150;
const TABLE_ROW_STEP = 38;
const TABLE_PANEL_X = 96;
const TABLE_PANEL_WIDTH = 832;
const TABLE_RULES_INSET = 24;
const TABLE_RULES_LEFT = TABLE_PANEL_X + TABLE_RULES_INSET;
const TABLE_RULES_RIGHT = TABLE_PANEL_X + TABLE_PANEL_WIDTH - TABLE_RULES_INSET;
const TABLE_COUNT_RULE = 612;
const TABLE_POINTS_RULE = 768;
const GRAPH_LEFT = 136;
const GRAPH_RIGHT = 888;
const GRAPH_MONTHS = 12;

/** LA grille, en px de l'espace 1024×1536 — commune aux 3 thèmes. */
export const YEAR_SHARE_LAYOUT = {
  frame: { x: 40, y: 40, width: 944, height: 1456, radius: 40 },
  brand: { x: 512, y: 92, maxWidth: 500 },
  avatar: { cx: 236, cy: 250, rx: 112 } satisfies AvatarMask,
  /** Le cartouche du pseudo et de la date, à droite de la photo. */
  identityPanel: { x: 396, y: 150, width: 532, height: 200, radius: 26 },
  /**
   * Le pseudo, l'année et, s'il y en a une, sa nuance (« arrivée en juillet »)
   * sur une 3ᵉ ligne — deux répartitions verticales selon qu'elle existe.
   */
  identity: {
    x: 662,
    maxWidth: 470,
    single: { nameY: 222, dateY: 298 },
    withNote: { nameY: 206, dateY: 270, noteY: 316 },
  },
  scorePanel: { x: 96, y: 396, width: 832, height: 204, radius: 28 },
  scoreLabel: { x: 512, y: 438, maxWidth: 760 },
  score: { x: 512, y: 528, maxWidth: 720 },
  trioPanel: { x: 96, y: 630, width: 832, height: 170, radius: 28 },
  trio: {
    /** Centres des trois colonnes : lectures, pages, pile. */
    columns: [235, 512, 789] as const,
    /** Les deux séparateurs verticaux entre colonnes. */
    dividers: [373, 651] as const,
    dividerTop: 656,
    dividerBottom: 774,
    valueY: 698,
    labelY: 762,
    valueMaxWidth: 250,
  },
  graphPanel: { x: 96, y: 830, width: 832, height: 190, radius: 28 },
  graph: {
    /** Le pied des barres — la ligne de base dessinée par le fond. */
    baseY: 960,
    maxHeight: 100,
    /** Un mois à une lecture reste visible face à un record à 30. */
    minBarHeight: 6,
    barWidth: 30,
    /** Centres x des 12 barres, janvier → décembre. */
    centers: Array.from({ length: GRAPH_MONTHS }, (_, index) => GRAPH_LEFT + ((GRAPH_RIGHT - GRAPH_LEFT) / GRAPH_MONTHS) * (index + 0.5)),
    initialY: 990,
    left: GRAPH_LEFT,
    right: GRAPH_RIGHT,
  },
  tablePanel: { x: TABLE_PANEL_X, y: 1050, width: TABLE_PANEL_WIDTH, height: 400, radius: 28 },
  table: {
    headerY: 1092,
    headerRuleY: 1116,
    /** Les filets horizontaux, en retrait du cartouche (le fond les dessine). */
    rulesLeft: TABLE_RULES_LEFT,
    rulesRight: TABLE_RULES_RIGHT,
    rows: Array.from({ length: YEAR_TABLE_ROW_COUNT }, (_, index) => TABLE_FIRST_ROW_Y + TABLE_ROW_STEP * index),
    /** Les séparateurs entre lignes, à mi-chemin (le fond les dessine). */
    rowRules: Array.from({ length: YEAR_TABLE_ROW_COUNT - 1 }, (_, index) => TABLE_FIRST_ROW_Y + TABLE_ROW_STEP * (index + 0.5)),
    labelX: 136,
    /** La catégorie s'arrête avant le premier séparateur de colonne. */
    labelMaxWidth: 456,
    /** Centres des colonnes NB et PTS, entre leurs filets (vérifié par les tests). */
    countX: (TABLE_COUNT_RULE + TABLE_POINTS_RULE) / 2,
    pointsX: (TABLE_POINTS_RULE + TABLE_RULES_RIGHT) / 2,
    cellMaxWidth: 124,
    /** Les deux séparateurs de colonnes (catégorie | nb | pts). */
    columnRules: [TABLE_COUNT_RULE, TABLE_POINTS_RULE] as const,
    rulesTop: 1066,
    rulesBottom: 1436,
  },
  footnote: { x: 512, y: 1474, maxWidth: 820 },
} as const;

export type YearShareTheme = {
  id: string;
  label: string;
  /** Le fond généré, sous public/ (1024×1536, WebP) — cadres seuls, aucun texte. */
  background: string;
  text: {
    brand: ShareTextStyle;
    name: ShareTextStyle;
    date: ShareTextStyle;
    dateNote: ShareTextStyle;
    scoreLabel: ShareTextStyle;
    score: ShareTextStyle;
    trioValue: ShareTextStyle;
    trioLabel: ShareTextStyle;
    graphInitial: ShareTextStyle;
    tableHeader: ShareTextStyle;
    tableLabel: ShareTextStyle;
    count: ShareTextStyle;
    footnote: ShareTextStyle;
  };
  /** La colonne PTS : l'encre se choisit au signe — gain, malus, zéro neutre. */
  points: { style: ShareTextStyle & { color: string; gradient?: never }; penaltyColor: string; zeroColor: string };
  bars: {
    fill: string | ShareGradient;
    /** Les mois d'avant l'arrivée : des « déjà lu » datés après coup (§4.19, décision 5). */
    retroFill: string;
    radius: number;
  };
};

export const YEAR_SHARE_THEMES: readonly YearShareTheme[] = [
  {
    id: "year_neon",
    label: "Néon",
    background: "/share/themes/year_neon.webp",
    text: {
      brand: { font: "roboto-900", size: 18, color: "#8f6ac6", letterSpacing: 0.42 },
      name: { font: "exo-2-900", size: 64, color: "#ffffff", letterSpacing: 0.05, skewDeg: -13 },
      date: { font: "roboto-900", size: 22, color: "#8f6ac6", letterSpacing: 0.45 },
      dateNote: { font: "roboto-900", size: 17, color: "#2bd8d8", letterSpacing: 0.32 },
      scoreLabel: { font: "roboto-900", size: 22, color: "#8f6ac6", letterSpacing: 0.45 },
      score: {
        font: "exo-2-800-italic",
        size: 132,
        gradient: { angleDeg: 105, stops: [{ at: 0.05, color: "#ff45c8" }, { at: 0.45, color: "#7a58f2" }, { at: 0.9, color: "#2bd8d8" }] },
        skewDeg: -7,
      },
      trioValue: { font: "heebo-800", size: 56, color: "#eae6f8", letterSpacing: 0.02 },
      trioLabel: { font: "roboto-900", size: 18, color: "#8f6ac6", letterSpacing: 0.36 },
      graphInitial: { font: "roboto-900", size: 18, color: "#8f6ac6" },
      tableHeader: { font: "roboto-900", size: 20, color: "#8f6ac6", letterSpacing: 0.36 },
      tableLabel: { font: "heebo-600", size: 27, color: "#eae6f8" },
      count: { font: "heebo-800", size: 31, color: "#eae6f8", letterSpacing: 0.04 },
      footnote: { font: "heebo-600", size: 18, color: "#8f6ac6" },
    },
    points: { style: { font: "heebo-800", size: 31, color: "#34d5a4", letterSpacing: 0.04 }, penaltyColor: "#d53761", zeroColor: "#eae6f8" },
    bars: { fill: { angleDeg: 0, stops: [{ at: 0, color: "#ff4fa8" }, { at: 1, color: "#2ee6a8" }] }, retroFill: "#4b3a78", radius: 8 },
  },
  {
    id: "year_manga",
    label: "Manga",
    background: "/share/themes/year_manga.webp",
    text: {
      // Contour papier : la marque et la note se détachent des lignes de vitesse du fond.
      brand: { font: "bebas-neue-400", size: 26, color: "#131110", letterSpacing: 0.3, stroke: { width: 9, color: "#f6f1e6" } },
      name: { font: "knewave", size: 78, color: "#131110", letterSpacing: 0.04, skewDeg: -3 },
      date: { font: "bebas-neue-400", size: 32, color: "#131110", letterSpacing: 0.32 },
      dateNote: { font: "bebas-neue-400", size: 25, color: "#9a1613", letterSpacing: 0.26 },
      scoreLabel: { font: "bebas-neue-400", size: 32, color: "#131110", letterSpacing: 0.36 },
      score: { font: "barlow-condensed-800-italic", size: 168, color: "#131110", letterSpacing: 0.03, skewDeg: -9 },
      trioValue: { font: "oswald-600", size: 58, color: "#131110", letterSpacing: 0.03 },
      trioLabel: { font: "bebas-neue-400", size: 27, color: "#131110", letterSpacing: 0.3 },
      graphInitial: { font: "bebas-neue-400", size: 25, color: "#131110" },
      tableHeader: { font: "bebas-neue-400", size: 30, color: "#131110", letterSpacing: 0.22 },
      tableLabel: { font: "asap-condensed-700", size: 28, color: "#131110" },
      count: { font: "oswald-600", size: 31, color: "#0b0907", letterSpacing: 0.06 },
      footnote: { font: "asap-condensed-700", size: 19, color: "#131110", stroke: { width: 8, color: "#f6f1e6" } },
    },
    points: { style: { font: "oswald-600", size: 31, color: "#0b0806", letterSpacing: 0.06 }, penaltyColor: "#9a1613", zeroColor: "#0b0907" },
    bars: { fill: "#131110", retroFill: "#13111059", radius: 3 },
  },
  {
    id: "year_grimoire",
    label: "Grimoire",
    background: "/share/themes/year_grimoire.webp",
    text: {
      brand: { font: "lora-700", size: 18, color: "#cfc0a0", letterSpacing: 0.36 },
      name: { font: "new-rocker-400", size: 74, color: "#d5b26f", letterSpacing: 0.04, shadows: [{ dx: 0, dy: 2, blur: 4, color: "rgba(0,0,0,.65)" }] },
      date: { font: "lora-700", size: 24, color: "#cfc0a0", letterSpacing: 0.3 },
      dateNote: { font: "eb-garamond-500", size: 22, color: "#a99a7c", letterSpacing: 0.12 },
      scoreLabel: { font: "lora-700", size: 24, color: "#cfc0a0", letterSpacing: 0.32 },
      score: { font: "caudex-700", size: 150, color: "#cfa54f", letterSpacing: -0.03, shadows: [{ dx: 0, dy: 2, blur: 5, color: "rgba(0,0,0,.6)" }] },
      trioValue: { font: "eb-garamond-800", size: 58, color: "#d8c9a4" },
      trioLabel: { font: "lora-700", size: 18, color: "#cfc0a0", letterSpacing: 0.3 },
      graphInitial: { font: "lora-700", size: 18, color: "#cfc0a0" },
      tableHeader: { font: "lora-700", size: 20, color: "#cfc0a0", letterSpacing: 0.3 },
      tableLabel: { font: "eb-garamond-500", size: 29, color: "#d8c9a4" },
      count: { font: "eb-garamond-600", size: 32, color: "#d8c9a4", letterSpacing: 0.01 },
      footnote: { font: "eb-garamond-500", size: 19, color: "#a99a7c" },
    },
    points: { style: { font: "eb-garamond-600", size: 32, color: "#c9a25c", letterSpacing: 0.01 }, penaltyColor: "#b0503d", zeroColor: "#d8c9a4" },
    bars: { fill: "#cfa54f", retroFill: "#6b5530", radius: 4 },
  },
];

/** Toutes les polices d'un thème annuel — chargées avant le rendu. */
export const yearThemeFontKeys = (theme: YearShareTheme): ShareFontKey[] => [
  ...Object.values(theme.text).map((style) => style.font),
  theme.points.style.font,
];

/** L'URL servie d'un fond annuel (ou de sa vignette), versionnée. */
export const versionedYearBackgroundUrl = (path: string): string => `${path}?v=${YEAR_SHARE_BACKGROUND_VERSION}`;
