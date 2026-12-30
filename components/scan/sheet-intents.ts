import { SCORING_SCALE } from "@/lib/scoring/scale";
import type { ScanIntent } from "@/lib/books/scan-inbox";
import { formatPoints, formatPointsLabel } from "@/lib/scoring/report-text";
import { pluralNoun } from "@/lib/locale";
import { LOAN_COPY } from "@/lib/loans/copy";

/**
 * Les intentions de la feuille d'actions du scan simple (#165, specs §4.1) —
 * la logique PURE, hors React, testable sous Vitest (environnement node).
 *
 * Les clés reprennent celles de la rafale (`ScanIntent`, §4.13) + `start` :
 * la feuille et la rafale parlent la même langue, et ne peuvent plus diverger
 * silencieusement (test de cohérence sur `INTENT_LABELS`).
 */

/**
 * `wish` (#384) : « ♡ Envie » — la feuille seulement. La rafale capte une
 * étagère qu'on a déjà ; l'envie se note livre par livre, en librairie.
 * `loan` (#164) est une intention de rafale comme les autres (le retour de
 * médiathèque, cinq livres d'un coup) : elle vient de `ScanIntent`.
 */
export type SheetIntent = ScanIntent | "start" | "wish";

/** Le malus affiché vient du barème — jamais recopié en dur (CLAUDE.md). */
const PENALTY_POINTS = Math.abs(SCORING_SCALE.unreadPurchasePenalty);

export type SheetIntentConfig = {
  /** Le libellé de la carte radio. */
  label: string;
  /** Le sous-titre de la carte — ce que le geste fait, en une ligne. */
  hint: string;
  /**
   * La note contextuelle affichée sous les choix. CHAQUE intention en a une :
   * pour l'information, et pour que la hauteur de la feuille ne saute pas
   * quand on change d'intention (stabilité de layout, #165).
   */
  note: string;
  /** Le libellé du champ date — le champ « à quatre sens muets » n'existe plus. */
  dateLabel: string;
  /** Vrai pour l'étagère d'avant l'app (§4.13) : on n'invente pas une date inconnue. */
  dateOptional: boolean;
  /**
   * Vrai si « Je ne sais plus quand » est COCHÉ à la sélection (#254) : le
   * rattrapage de l'étagère d'avant, dont la date est presque toujours
   * inconnue. Faux pour l'emprunt (#164) : facultative, mais on rentre de la
   * médiathèque — c'est aujourd'hui.
   */
  dateUnknownByDefault: boolean;
  /**
   * Vrai pour l'envie (#384, tranché par Prem le 27/12/2026) : sa date ne remonte
   * pas avant le 1ᵉʳ du mois courant — « J'ai résisté » ne réécrit pas un mois clos.
   */
  dateFromCurrentMonth: boolean;
  /** Le libellé du bouton de validation — il répète l'intention, toujours. */
  cta: string;
};

/** L'ordre d'affichage : le quotidien d'abord, le rattrapage ensuite. `start` en tête = la pré-sélection. */
export const SHEET_INTENT_ORDER: readonly SheetIntent[] = ["start", "purchase", "own", "own_read", "read", "loan", "wish"];

/*
 * Libellés vs rafale (review #166) : les CLÉS sont identiques (verrouillé par
 * test), les libellés divergent VOLONTAIREMENT là où le contexte change —
 * « Je le possède déjà » à l'unité (le « déjà » dit le rattrapage) contre
 * « Je possède » sur un segment court de session ; « −N pt » pour UN livre
 * contre « −N/livre » quand l'intention vaut pour toute la rafale. Ne pas
 * « harmoniser » sans repasser par cette réflexion.
 */
export const SHEET_INTENTS: Record<SheetIntent, SheetIntentConfig> = {
  start: {
    label: "Je commence la lecture",
    hint: "Lance juste une lecture — n'ajoute rien à la PAL ni à la Biblio",
    // Décision du 28/07/2026 : « Commencer » ne fait qu'UNE chose, et le dit.
    note: "Ne fait que ça : créer la lecture. Déjà dans ta PAL ou ta Biblio ? Rien d'autre ne bouge.",
    dateLabel: "Commencé le",
    dateOptional: false,
    dateUnknownByDefault: false,
    dateFromCurrentMonth: false,
    cta: "Commencer la lecture",
  },
  purchase: {
    label: `J'achète · ${formatPointsLabel(-PENALTY_POINTS)}`,
    hint: "Le retour de librairie — il entre dans la pile",
    note: `${formatPoints(-PENALTY_POINTS)} ${pluralNoun(PENALTY_POINTS, "point")} immédiat, effacé si tu le termines dans le mois.`,
    dateLabel: "Acheté le",
    dateOptional: false,
    dateUnknownByDefault: false,
    dateFromCurrentMonth: false,
    cta: `Enregistrer l'achat · ${formatPointsLabel(-PENALTY_POINTS)}`,
  },
  own: {
    label: "Je le possède déjà",
    hint: "L'étagère d'avant l'app — entre dans la pile",
    note: "Aucun effet sur le score — avec une date, l'entrée alimente la courbe de PAL.",
    dateLabel: "À moi depuis",
    dateOptional: true,
    dateUnknownByDefault: true,
    dateFromCurrentMonth: false,
    cta: "Ajouter à ma bibliothèque",
  },
  own_read: {
    label: "Possédé, déjà lu",
    hint: "À moi et déjà terminé — va en Biblio, pas en PAL",
    note: "Date connue : les points tombent dans le bilan de ce mois-là. Sans date : aucun point.",
    dateLabel: "Terminé le",
    dateOptional: true,
    dateUnknownByDefault: true,
    dateFromCurrentMonth: false,
    cta: "Marquer comme lu",
  },
  read: {
    label: "Lu — emprunt",
    hint: "Médiathèque, prêt — je ne le possède pas",
    note: "Aucune possession — le livre n'entre jamais dans la pile.",
    dateLabel: "Terminé le",
    dateOptional: true,
    dateUnknownByDefault: true,
    dateFromCurrentMonth: false,
    cta: "Enregistrer la lecture (emprunt)",
  },
  loan: {
    label: LOAN_COPY.intentLabel,
    hint: "Médiathèque, prêt — je le lirai plus tard",
    note: "N'entre ni dans la PAL ni dans la Biblio : il t'attend au segment « Emprunts ».",
    dateLabel: "Emprunté le",
    dateOptional: true,
    dateUnknownByDefault: false,
    dateFromCurrentMonth: false,
    cta: "Noter l'emprunt",
  },
  wish: {
    label: "♡ Envie · je résiste",
    hint: "Sur ta liste, sans l'acheter — hors pile, hors barème",
    note: "0 point : ni pile, ni barème. Elle t'attend dans la Biblio, segment « Envies ».",
    dateLabel: "Repéré le",
    dateOptional: false,
    dateUnknownByDefault: false,
    dateFromCurrentMonth: true,
    cta: "Noter sur ma liste ♡",
  },
};

/**
 * L'état initial de « Je ne sais plus quand » à la sélection d'une intention
 * (#254) : COCHÉ pour le rattrapage (`dateUnknownByDefault`). Ces trois gestes sont le
 * rattrapage de l'étagère d'avant l'app — leur vraie date est presque toujours
 * inconnue, et le champ pré-rempli à aujourd'hui fabriquait de fausses données
 * en silence (un inventaire d'étagère devenu « 23 acquisitions du jour » en
 * prod, des points de lecture tombés dans le mauvais bilan). Même défaut que
 * la rafale (« je connais la date » décoché) : les deux surfaces racontent la
 * même histoire. Le cas réel daté (cadeau reçu ce mois-ci, fini hier) reste à
 * un tap : décocher la case rend le champ date.
 */
export const defaultDateUnknown = (intent: SheetIntent): boolean => SHEET_INTENTS[intent].dateUnknownByDefault;

/** La date la plus ancienne qu'accepte l'intention, ou `null` sans plancher — `today` au format ISO. */
export const dateFloorOf = (intent: SheetIntent, today: string): string | null =>
  SHEET_INTENTS[intent].dateFromCurrentMonth ? `${today.slice(0, 7)}-01` : null;

/**
 * La date réellement soumise : nulle SEULEMENT quand le geste autorise le
 * facultatif ET que la date est inconnue — déclarée par la case, OU par un
 * champ vidé à la main (review #166 : bloquer sur champ vide recréait un
 * « bouton grisé sans cause », la friction que la refonte combat). Pour une
 * intention à date obligatoire, case et champ vide sont ignorés — la garde
 * du composant bloque en amont, la fonction rend la date telle quelle.
 */
export const submittedDate = (intent: SheetIntent, date: string, dateUnknown: boolean): string | null =>
  SHEET_INTENTS[intent].dateOptional && (dateUnknown || !date) ? null : date;

/**
 * Le libellé du CTA — « Oui, je le relis » remplace UNIQUEMENT celui de
 * `start` quand le livre a déjà été terminé (§4.2) : le bouton devient la
 * réponse explicite à la bannière, les autres intentions ne changent pas.
 */
export const ctaLabel = (intent: SheetIntent, isRereadingPrompt: boolean): string =>
  intent === "start" && isRereadingPrompt ? "Oui, je le relis" : SHEET_INTENTS[intent].cta;
