import { CATEGORY_LABELS } from "@/lib/books/categories";
import { formatMonthNameFrench } from "@/lib/dates";
import { formatShortMonth, pluralize } from "@/lib/locale";
import type { BookCategory, Month } from "@/lib/scoring/types";

/**
 * Les mots du palmarès de l'année (#372, specs §4.14 et §4.19) — un seul
 * endroit pour la page du cercle et l'écran « cercle » de la story.
 */
export const PALMARES_COPY = {
  title: (year: string) => `Palmarès ${year}`,
  /** La ligne de détail d'un classé : « 29 lectures · BD · depuis oct. ». */
  rankedMeta: (readingCount: number, topCategory: BookCategory | null, sinceMonth: Month | null) =>
    [
      pluralize(readingCount, "lecture"),
      ...(topCategory !== null ? [CATEGORY_LABELS[topCategory]] : []),
      ...(sinceMonth !== null ? [`depuis ${formatShortMonth(sinceMonth)}`] : []),
    ].join(" · "),
  lockedMeta: (lockedMonth: Month) => `${formatMonthNameFrench(lockedMonth)} à révéler`,
  lockedScore: "🔒 à révéler",
  /** La nuit du 1ᵉʳ : la ligne du mois n'est pas encore écrite (review #405). */
  pendingMeta: (month: Month) => `${formatMonthNameFrench(month)} en cours de clôture`,
  pendingScore: "⏳ en route",
  noneMeta: (year: string) => `pas de bilan en ${year}`,
  unavailableMeta: "bilan indisponible",
  unavailableScore: "indisponible",
  me: " (moi)",
  myLockBadge: "Pas encore révélé au cercle",
  /** L'encart de ma ligne tant que mon mois n'est pas révélé (page du cercle). */
  myPending: {
    title: (month: Month) => `Ton ${formatMonthNameFrench(month)} est encore 🔒.`,
    body: "Tes amis te voient « 🔒 à révéler », hors du palmarès — on le révèle après l'émission.",
    action: (month: Month) => `Révéler mon ${formatMonthNameFrench(month)} au cercle →`,
  },
  /** `autoRevealMonth` : la bascule de décembre — dite seulement tant que l'année n'est pas complète. */
  legend: (year: string, autoRevealMonth: Month | null) =>
    `Trois états, jamais confondus : classé · 🔒 à révéler (hors classement) · « — » pas de bilan en ${year}. ` +
    "« depuis » : premier bilan en cours d'année." +
    (autoRevealMonth !== null ? ` Bascule automatique au 1ᵉʳ ${formatMonthNameFrench(autoRevealMonth)}.` : ""),
  complete: (year: string) => `${year} est complète : tous ses mois sont révélés au cercle.`,
  story: {
    kicker: (year: string) => `Le cercle en ${year}`,
    leadFilling: "Le palmarès se remplit au fil des reveals de décembre",
    leadComplete: "Tout le cercle est révélé",
    note: (autoRevealMonth: Month | null) =>
      (autoRevealMonth !== null ? `Complet au 1ᵉʳ ${formatMonthNameFrench(autoRevealMonth)} au plus tard. ` : "") +
      "Pas de notes, pas de pile : seulement ce que vos bilans partagent déjà.",
  },
} as const;
