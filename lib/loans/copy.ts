import { formatDate, pluralize } from "@/lib/locale";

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

/** « 3 emprunts » — le compte du segment. */
export const loanCountLabel = (count: number): string => pluralize(count, "emprunt");

/** Les noms accessibles des gestes d'une ligne — N emprunts, N boutons qu'un lecteur d'écran distingue. */
export const loanStartAriaLabel = (title: string): string => `Commencer la lecture de « ${title} »`;
export const loanReturnAriaLabel = (title: string): string => `« ${title} » rendu sans le lire`;
