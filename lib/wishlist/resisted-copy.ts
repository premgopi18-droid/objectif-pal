import { pluralize } from "@/lib/locale";

/**
 * Les textes de « J'ai résisté » (#384, §4.22) — à part du reste de la copy des
 * envies : le texte d'antenne (`lib/scoring/report-text.ts`) les lit aussi, et
 * `lib/wishlist/copy.ts` dépend déjà du barème (pas de cycle). Un compteur, deux
 * surfaces, une seule formulation (review #395, N3).
 */

const resistedBooks = (count: number): string => pluralize(count, "livre repéré", "livres repérés");

/** La section « Hors barème » du Bilan : son titre, ce que veut dire zéro, et la règle en une ligne. */
export const RESISTED_COPY = {
  label: "Hors barème",
  none: "Pas de résistance ce mois-ci — la ligne n'apparaît pas dans le bilan partagé.",
  hint: "Repérés ce mois-ci, pas achetés ce mois-ci. Le barème n'en sait rien.",
} as const;

/** « ♡ J'ai résisté à 3 livres repérés. » — provisoire tant que le mois court. */
export const resistedLabel = (count: number, isCurrentMonth: boolean): string =>
  `♡ J'ai résisté à ${resistedBooks(count)}${isCurrentMonth ? " — pour l'instant" : ""}.`;

/** La ligne du texte partagé, après le score. */
export const resistedShareLine = (count: number): string => `♡ J'ai résisté à ${resistedBooks(count)} (hors barème)`;
