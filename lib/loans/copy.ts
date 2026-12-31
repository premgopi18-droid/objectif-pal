import { formatDate, pluralize } from "@/lib/locale";
import type { LoanDueStatus, LoanLenderKind } from "@/lib/loans/lender";

/**
 * Les textes des emprunts en cours (#164, specs §4.13) — le fichier de copy du
 * domaine (§4.18) : le composant pose, il ne formule pas.
 */
export const LOAN_COPY = {
  segment: "Emprunts",
  /** L'intention, à la feuille du scan comme en rafale (#164). */
  intentLabel: "Emprunté — à lire",
  /** L'état d'un livre emprunté pas encore commencé — badge de la loupe et de la rafale. */
  badge: "Emprunté · à lire",
  alreadyOwned: "Il est déjà à toi — pas besoin d'emprunt.",
  alreadyReading: "Tu es déjà en train de le lire.",
  noLongerOpen: "Cet emprunt n'est plus en cours.",
  alreadyOnLoans: "Déjà dans tes emprunts.",
  saved: "📚 Dans tes emprunts — il t'attend dans la Biblio.",
  returned: "Rendu — il sort de tes emprunts.",
  undo: "Annuler",
  startCta: "Je commence",
  startDateLabel: "Commencé le",
  startConfirm: "Commencer la lecture",
  started: "Lecture commencée !",
  rereadStarted: "Relecture commencée — tu l'avais déjà terminé !",
  returnCta: "Rendu sans le lire",
  cancel: "Annuler",
  empty:
    "Aucun emprunt en cours. Au scan, « Emprunté — à lire » note un livre de la médiathèque ou d'un ami sans le commencer : il n'entre ni dans ta pile ni dans ton score.",
  intro: "Les livres empruntés que tu n'as pas encore commencés : hors pile, hors barème.",
  onYourLoans: "📚 Dans tes emprunts — « Je commence la lecture » le sort de la liste.",
  onYourLoansReread: "📚 Dans tes emprunts — et tu l'as déjà lu : tu le relis ?",
  loadError: "Impossible de charger tes emprunts — réessaie.",
  // À qui j'emprunte, et jusqu'à quand (#439).
  lenderLegend: "Emprunté à",
  lenderNone: "Non précisé",
  lenderKinds: {
    library: { icon: "🏛️", label: "Médiathèque" },
    person: { icon: "👤", label: "Une personne" },
  },
  lenderNamePlaceholder: { library: "Ex. : médiathèque de Roubaix", person: "Ex. : Léna" },
  lenderNameLabel: "Nom (facultatif)",
  dueLabel: "À rendre le",
  borrowedAtLabel: "Emprunté le",
  invalidLender: "Cette source d'emprunt n'est pas valide — 80 caractères au plus.",
  invalidDueDate: "Date de retour invalide.",
  dueBeforeBorrowed: "La date de retour précède la date d'emprunt.",
  extendCta: "Prolonger",
  extendWithoutDueDate: "Cet emprunt n'a pas de date de retour à prolonger.",
  editCta: "Modifier l'emprunt",
  editSave: "Enregistrer",
  edited: "Emprunt mis à jour.",
  dueToday: "À rendre aujourd'hui",
  undatedBorrowing: "Emprunté — date inconnue",
  // Le rapprochement au scan d'un emprunt sans code (#426) — le pendant de celui des envies (#393).
  matchQuestion: "📚 C'est l'emprunt que tu avais noté ?",
  matchAccept: "Oui, c'est lui",
  matchDecline: "Non",
  matchDeclineLabel: "Non, ce n'est pas cet emprunt",
  matchUnavailable: "Cet emprunt a changé entre-temps — ce livre sera noté à part.",
  // « Une autre fiche » et pas « ta bibliothèque » (#160) : celle qui porte le code peut être une envie ou un emprunt (review #432).
  matchCodeTaken: "Ce livre a déjà une autre fiche chez toi — le geste ira sur elle, l'emprunt reste à part.",
} as const;

/** « Emprunté le 12 déc. 2026 », ou la date inconnue (§4.13 : on n'invente pas une date). */
export const borrowedOnLabel = (borrowedAt: string | null): string =>
  borrowedAt === null ? LOAN_COPY.undatedBorrowing : `Emprunté le ${formatDate(borrowedAt)}`;

/** « 🏛️ Médiathèque de Roubaix », « 👤 Léna », « 🏛️ Médiathèque » — la source sous le titre ; null si non précisée. */
export const lenderLabel = (kind: LoanLenderKind | null, name: string | null): string | null => {
  if (kind === null) return null;
  const { icon, label } = LOAN_COPY.lenderKinds[kind];
  return `${icon} ${name ?? label}`;
};

/** Le badge relatif de l'échéance — « à rendre dans 3 j », « en retard de 2 j ». */
export const dueStatusLabel = (status: LoanDueStatus): string => {
  switch (status.kind) {
    case "overdue":
      return `En retard de ${pluralize(status.days, "jour")}`;
    case "today":
      return LOAN_COPY.dueToday;
    case "soon":
    case "later":
      return `À rendre dans ${pluralize(status.days, "jour")}`;
    default:
      return status satisfies never;
  }
};

/** « Prolonger l'emprunt de « titre » » — le nom accessible du bouton. */
export const loanExtendAriaLabel = (title: string): string => `Prolonger l'emprunt de « ${title} »`;
export const loanEditAriaLabel = (title: string): string => `Modifier l'emprunt de « ${title} »`;

/** « 3 emprunts » — le compte du segment. */
export const loanCountLabel = (count: number): string => pluralize(count, "emprunt");

/** Les noms accessibles des gestes d'une ligne — N emprunts, N boutons qu'un lecteur d'écran distingue. */
export const loanStartAriaLabel = (title: string): string => `Commencer la lecture de « ${title} »`;
export const loanReturnAriaLabel = (title: string): string => `« ${title} » rendu sans le lire`;
