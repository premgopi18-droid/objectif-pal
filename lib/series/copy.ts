import { formatDateFrench } from "@/lib/dates";
import { formatNumber, pluralize, pluralSelect } from "@/lib/locale";
import type { BookCategory } from "@/lib/scoring/types";
import type {
  KnownMax,
  SeriesFactSource,
  SeriesNext,
  SeriesProgress,
  SeriesStatus,
  SeriesVolumeState,
} from "@/lib/series/derive-series";

/**
 * Les textes du suivi de séries (lot B de l'epic #289, specs §4.17) — la
 * partie PURE, testée : libellés d'état, ligne de compteurs, carte « à lire
 * ensuite », auteur du fait. Rien d'autre : le composant pose, ne formule pas.
 */

export type SeriesStatusBadge = "reading" | "done" | "idle" | "abandoned";

/** Le badge d'état — les cinq états de §4.17-7, dans le vêtement de `Badge`. */
export const SERIES_STATUS_LABELS: Record<SeriesStatus, { label: string; badge: SeriesStatusBadge }> = {
  "in-progress": { label: "En cours", badge: "reading" },
  "up-to-date": { label: "À jour", badge: "done" },
  complete: { label: "Complète ✓", badge: "done" },
  "unknown-total": { label: "Total à déclarer", badge: "idle" },
  approximate: { label: "≈ approximatif", badge: "abandoned" },
};

/**
 * Les chips du segment — EXCLUSIVES (#325) : « À commencer » (rien de lu, des
 * tomes dans la pile), « En cours » (entamée, reste à lire OU à renseigner :
 * total à déclarer et ≈ approximatif compris), « À jour », « Complètes » ;
 * « Toutes » = leur union, chip par défaut — la liste y est ordonnée par
 * groupe, à commencer d'abord.
 */
export type SeriesFilter = "all" | "not-started" | "in-progress" | "up-to-date" | "complete";

export const DEFAULT_SERIES_FILTER: SeriesFilter = "all";

export const SERIES_FILTER_LABELS: Record<SeriesFilter, string> = {
  all: "Toutes",
  "not-started": "À commencer",
  "in-progress": "En cours",
  "up-to-date": "À jour",
  complete: "Complètes",
};

/** Le badge d'une série à commencer — l'état reste « en cours », le mot change (#323). */
export const NOT_STARTED_BADGE: { label: string; badge: SeriesStatusBadge } = { label: "À commencer", badge: "idle" };

export const matchesSeriesFilter = (progress: Pick<SeriesProgress, "status" | "isNotStarted">, filter: SeriesFilter): boolean => {
  if (filter === "all") return true;
  if (filter === "not-started") return progress.isNotStarted;
  if (progress.isNotStarted) return false;
  if (filter === "in-progress") return progress.status === "in-progress" || progress.status === "unknown-total" || progress.status === "approximate";
  return progress.status === filter;
};

/** Le badge d'une carte ou d'une fiche : « À commencer » prime sur l'état quand rien n'est lu. */
export const seriesBadge = (progress: Pick<SeriesProgress, "status" | "isNotStarted">): { label: string; badge: SeriesStatusBadge } =>
  progress.isNotStarted && progress.status !== "approximate" ? NOT_STARTED_BADGE : SERIES_STATUS_LABELS[progress.status];

/** « 12 tomes », « 1 volume » — un total inconnu se dit « ? tomes », comme avant. */
const volumesText = (total: number | null, unit: string): string => (total === null ? `? ${unit}s` : pluralize(total, unit));

/** « 8 lus · 2 dans la pile · sur 12 » / « parution en cours » / « total ? ». */
export function seriesCountsText(
  progress: Pick<SeriesProgress, "read" | "pile" | "wished" | "totalVolumes" | "isOngoing" | "missing">,
): string {
  const parts = [pluralize(progress.read, "lu")];
  if (progress.pile > 0) parts.push(`${progress.pile} dans la pile`);
  // L'envie a sa place dans le décompte (review #395, M2) : ni lue, ni dans la pile, ni « pas possédée ».
  if (progress.wished > 0) parts.push(`${formatNumber(progress.wished)} en envie`);
  // Le troisième état (lu · dans la pile · pas possédé) dès qu'un total OU un plancher dit ce qui existe (#307).
  if (progress.missing !== null && progress.missing > 0) parts.push(pluralize(progress.missing, "pas possédé", "pas possédés"));
  if (progress.totalVolumes !== null) parts.push(`sur ${progress.totalVolumes}`);
  else if (progress.isOngoing) parts.push("parution en cours");
  else parts.push("total ?");
  return parts.join(" · ");
}

/** Ce qu'une case de la grille dit à un lecteur d'écran (review #395, M2) : son numéro, son état, sa fiche. */
const VOLUME_CELL_STATES: Record<SeriesVolumeState | "missing", string> = {
  read: "lu",
  pile: "dans ta pile",
  wish: "sur ta liste d'envies",
  other: "ni lu ni dans ta pile",
  missing: "pas possédé",
};

export const volumeCellLabel = (number: number, state: SeriesVolumeState | "missing", title: string | null): string =>
  `Tome ${formatNumber(number)}, ${VOLUME_CELL_STATES[state]}${title === null ? "" : ` — « ${title} »`}`;

/** Les entrées de la légende de la grille. */
export const VOLUME_LEGEND = { wish: "en envie" } as const;

/** Le bandeau de synthèse du segment. */
export function seriesHeadline(seriesCount: number, debt: number): string {
  const series = pluralize(seriesCount, "série");
  if (debt === 0) return `${series} · rien à lire dans la pile`;
  return `${series} · dette totale : ${pluralize(debt, "tome")} à lire`;
}

export type NextCardCopy = { tone: "read" | "buy" | "calm"; icon: string; title: string; body: string };

/** La carte « à lire ensuite » de la fiche, dans ses quatre formes (§4.17-8). */
export function nextCardCopy(next: SeriesNext, totalVolumes: number | null): NextCardCopy {
  switch (next.kind) {
    case "read-next":
      return { tone: "read", icon: "📖", title: `À lire ensuite : tome ${next.number}`, body: "Il est déjà dans ta pile." };
    case "missing":
      return {
        tone: "buy",
        icon: "🛒",
        title: `Il te manque le tome ${next.number}`,
        body: "Le prochain à lire n'est pas dans ta bibliothèque.",
      };
    case "wished":
      return {
        tone: "calm",
        icon: "♡",
        title: `Le tome ${next.number} est sur ta liste d'envies`,
        body: "Tu résistes — il ne manque pas, il attend.",
      };
    case "up-to-date":
      return { tone: "calm", icon: "🌿", title: "À jour de ta pile", body: "Tout ce que tu possèdes est lu — on guette la suite." };
    case "complete":
      return {
        tone: "calm",
        icon: "🏁",
        title: "Série complète",
        body:
          totalVolumes === null
            ? "Tous les tomes sont lus. Chapeau."
            : pluralSelect(totalVolumes, {
                exactlyOne: "Le tome est lu. Chapeau.",
                one: `${pluralize(totalVolumes, "tome lu")}. Chapeau.`,
                other: `Les ${pluralize(totalVolumes, "tome")} sont lus. Chapeau.`,
              }),
      };
  }
}

/** L'avertissement quand un tome lu n'a pas de numéro : muet plutôt que faux. */
export function approximateWarning(unnumberedRead: number): string {
  return `≈ ${pluralize(unnumberedRead, "tome lu sans numéro", "tomes lus sans numéro")} — la jauge et le tome suivant restent muets plutôt que faux. Un tap sur la case « ? » règle ça.`;
}

/**
 * Qui a déclaré le total, et quand — le pseudo n'est servi qu'au cercle
 * (règle de `get_cover_contributions`) : « toi », un ami par son pseudo, sinon
 * « un membre ».
 */
const SOURCE_NAMES: Record<Exclude<SeriesFactSource, "human">, string> = { gcd: "GCD", anilist: "AniList" };

export function declaredByLabel(
  progress: Pick<SeriesProgress, "totalVolumes" | "isOngoing" | "factDeclaredBy" | "factDeclaredAt" | "factSource" | "factConfirmedBy">,
  declarerLabel: string | null,
): string | null {
  if (progress.factDeclaredAt === null) return null;
  // Le fait posé par la synchronisation GCD (série close / en cours chez GCD, décision du 14/09/2026) :
  // on dit d'où il vient, et il se corrige d'un tap comme les autres.
  if (progress.factSource === "gcd") {
    return progress.isOngoing ? "parution en cours d'après GCD" : `${volumesText(progress.totalVolumes, "numéro")}, série close d'après GCD`;
  }
  // AniList (#304) : l'œuvre japonaise — une édition française normale partage son découpage.
  if (progress.factSource === "anilist") {
    return progress.isOngoing ? "parution en cours d'après AniList" : `${volumesText(progress.totalVolumes, "volume")}, série terminée d'après AniList`;
  }
  const what = progress.isOngoing ? "parution en cours" : volumesText(progress.totalVolumes, "tome");
  const who = declarerLabel ?? "un membre";
  // Découpage pur de l'ISO (jour UTC) : le même rendu serveur et client, pas
  // de décalage d'hydratation autour de minuit (review #296).
  const when = formatDateFrench(progress.factDeclaredAt.slice(0, 10));
  // La validation visible (#317) : une source dit la même chose que l'humain.
  const confirmed = progress.factConfirmedBy === null ? "" : `, confirmé par ${SOURCE_NAMES[progress.factConfirmedBy]}`;
  return `${what}, déclaré par ${who} le ${when}${confirmed}`;
}

/**
 * Le fait courant vient d'une source et un humain avait dit autre chose (#317) :
 * « Léna avait dit 12 tomes » — `null` si rien à dire (pas de déclaration
 * humaine, ou la même valeur, ou le fait courant est humain).
 */
export function overriddenByLabel(
  progress: Pick<SeriesProgress, "totalVolumes" | "isOngoing" | "factSource" | "humanTotalVolumes" | "humanIsOngoing" | "humanDeclaredAt">,
  humanLabel: string | null,
): string | null {
  if (progress.factSource === "human" || progress.humanDeclaredAt === null) return null;
  const humanOngoing = progress.humanIsOngoing === true;
  if (humanOngoing === progress.isOngoing && progress.humanTotalVolumes === progress.totalVolumes) return null;
  const said = humanOngoing ? "parution en cours" : volumesText(progress.humanTotalVolumes, "tome");
  const who = humanLabel === "toi" ? "tu avais dit" : `${humanLabel ?? "un membre"} avait dit`;
  return `${who} ${said}`;
}

/** Le bouton qui rejoue la déclaration humaine — et la verrouille (#317). */
export function keepHumanFactLabel(progress: Pick<SeriesProgress, "humanTotalVolumes" | "humanIsOngoing">): string {
  return progress.humanIsOngoing === true ? "Garder « en cours »" : `Garder ${progress.humanTotalVolumes ?? "?"}`;
}

/** Le pré-remplissage du stepper : le plus grand plancher s'il existe, sinon le plus grand possédé (au moins 10, comme le proto). */
export function suggestedTotal(progress: Pick<SeriesProgress, "knownMax" | "gridMax" | "readNumbers" | "pileNumbers">): number {
  const ownedMax = Math.max(0, ...progress.readNumbers, ...progress.pileNumbers);
  const top = progress.knownMax[0]?.value ?? null;
  return Math.max(top ?? 0, ownedMax, top === null ? 10 : 1);
}

/** Une ligne par plancher — GCD (VO) ou une édition déposée à la BnF (VF, #299). */
export function knownMaxLine(known: KnownMax): string {
  if (known.source === "gcd") return `${pluralize(known.value, "numéro paru", "numéros parus")} d'après GCD (au moins)`;
  return `${pluralize(known.value, "tome déposé", "tomes déposés")} à la BnF pour l'édition ${known.label ?? "française"}`;
}

/**
 * Pourquoi aucune source ne connaît la série — mesuré le 14/09/2026 (#307) :
 * aucune source ouverte ne décrit les parutions françaises des romans, et
 * Panini n'est pas indexé par ISBN dans GCD. Le dire vaut mieux qu'un silence.
 */
export function sourcelessReason(context: { category: BookCategory; publisher: string | null }): string | null {
  if (context.category === "roman") return "aucune source ouverte ne décrit les parutions françaises des romans";
  if (context.publisher !== null && /panini/i.test(context.publisher)) return "GCD n'indexe pas les parutions Panini";
  return null;
}

/** La ligne sous les compteurs de la fiche : d'où vient ce que la grille sait (#307) — `null` sans plancher. */
export function knownMaxSummary(knownMax: readonly KnownMax[]): string | null {
  if (knownMax.length === 0) return null;
  return `${knownMax.map(knownMaxLine).join(" · ")}.`;
}

/** La mention sous le stepper — les planchers vivants, ou leur absence (et sa raison), jamais une vérité. */
export function knownMaxHint(knownMax: readonly KnownMax[], context?: { category: BookCategory; publisher: string | null }): string {
  const summary = knownMaxSummary(knownMax);
  if (summary !== null) return summary;
  const reason = context ? sourcelessReason(context) : null;
  return reason === null
    ? "Aucune source ne connaît cette série : à toi de dire."
    : `Aucune source ne connaît cette série (${reason}) : à toi de dire.`;
}

/** Le libellé de la source d'un plancher qui dépasse le total déclaré : « GCD en connaît 15 » / « La BnF en connaît 112 ». */
export function knownMaxExceedsLabel(known: KnownMax): string {
  return `${known.source === "gcd" ? "GCD" : "La BnF"} en connaît ${known.value}.`;
}

/** Les toasts des trois gestes — accordés au fait réel. */
export const seriesToasts = {
  totalDeclared: (name: string, total: number) => `✓ ${name} : ${pluralize(total, "tome")} — jauge à jour`,
  ongoingDeclared: (name: string) => `✓ ${name} : parution en cours`,
  volumeNumbered: (number: string) => `✓ Tome ${number} — progression recalculée`,
  /** `tomes` = lus + dans la pile, ce que la carte compte (review #296 : pas « lus »). */
  merged: (name: string, tomes: number) => `✓ Séries fusionnées — ${name} : ${pluralize(tomes, "tome")}`,
  renamed: (name: string) => `✓ Série renommée : ${name}`,
};
