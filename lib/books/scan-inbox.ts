import { EAN13_LENGTH } from "@/lib/resolution/barcode-router";
import type { Database } from "@/lib/supabase/database.types";
import { isValidCategory } from "@/lib/books/book-edit";
import { normalizePartialDate } from "@/lib/books/published-date";
import type { BookCategory } from "@/lib/scoring/types";
import { compareIsoDates } from "@/lib/dates";
import { formatNumber, pluralNoun, pluralize } from "@/lib/locale";
import { defaultDueDateOf, isDueBeforeBorrowed, NO_LOAN_DETAILS, type LoanDetails, type LoanLender } from "@/lib/loans/lender";

/**
 * La boîte de finition — la partie PURE (#101 lot C). Les server actions
 * vivent dans `scan-inbox-actions.ts` ; ici, rien que des transformations
 * testables : un élément capté → le brouillon de saisie qui le finalisera.
 */

type Tables = Database["public"]["Tables"];
export type ScanIntent = Tables["scan_inbox"]["Row"]["intent"];

/** Un élément en attente, tel que la page de finition le charge. */
export type ScanInboxItem = Pick<
  Tables["scan_inbox"]["Row"],
  "id" | "barcode_raw" | "barcode_type" | "cover_url" | "resolved_metadata" | "intent" | "owned_since" | "finished_at" | "created_at"
>;

/** Les dates qu'une capture de la boîte porte — chacune dans SA colonne. */
export type CaptureDates = { ownedSince: string | null; finishedAt: string | null; borrowedAt: string | null };

/**
 * La date de la session de rafale, rangée selon l'intention (#164 — écrit une
 * fois pour le scan ET la photo) : une date d'ACQUISITION pour « je possède »
 * et « j'achète » (un achat en a TOUJOURS une, défaut `today` — on rentre de
 * la librairie, #120), une date de FIN pour les deux intentions de lecture,
 * une date d'EMPRUNT pour « Emprunté — à lire ». `sessionDate` nul = « je ne
 * connais pas la date ».
 */
export function captureDatesOf(intent: ScanIntent, sessionDate: string | null, today: string): CaptureDates {
  return datesReadBy(intent, {
    ownedSince: intent === "purchase" ? (sessionDate ?? today) : sessionDate,
    finishedAt: sessionDate,
    borrowedAt: sessionDate,
  });
}

/**
 * Les seules dates qu'une intention LIT — les autres sont nulles. Exhaustif par
 * construction. La capture serveur s'en sert aussi (review #427, N6) : une
 * capture forgée ne stocke pas une date qu'aucun geste ne rejouera.
 */
export function datesReadBy(intent: ScanIntent, dates: CaptureDates): CaptureDates {
  const none: CaptureDates = { ownedSince: null, finishedAt: null, borrowedAt: null };
  switch (intent) {
    case "own":
    case "purchase":
      return { ...none, ownedSince: dates.ownedSince };
    case "own_read":
    case "read":
      return { ...none, finishedAt: dates.finishedAt };
    case "loan":
      return { ...none, borrowedAt: dates.borrowedAt };
  }
}

/**
 * La source et l'échéance de session qu'une intention LIT (#439) : la source
 * pour les deux emprunts (« Lu — emprunt », « Emprunté — à lire »),
 * l'échéance pour l'emprunt en cours seul. Les autres intentions n'en gardent
 * rien : une capture ne stocke pas ce qu'aucun geste ne rejouera.
 */
export function loanDetailsReadBy(intent: ScanIntent, details: LoanDetails): LoanDetails {
  switch (intent) {
    case "loan":
      return details;
    case "read":
      return { lender: details.lender, dueAt: null };
    case "own":
    case "own_read":
    case "purchase":
      return NO_LOAN_DETAILS;
  }
}

/**
 * La source et l'échéance de la session de rafale (#439), choisies une fois.
 * `chosenDueAt` nul : l'échéance n'a pas été touchée, elle suit la source
 * (médiathèque = emprunt + 21 jours, `defaultDueDateOf`) — comme la feuille du
 * scan à l'unité.
 */
export type SessionLoanSettings = { lender: LoanLender; chosenDueAt: { value: string | null } | null };

/** L'échéance affichée dans les réglages de session : celle choisie, sinon celle qui suit la source. */
export function sessionDueOf(session: SessionLoanSettings, borrowedAt: string | null, today: string): string | null {
  return session.chosenDueAt === null ? defaultDueDateOf(session.lender.kind, borrowedAt, today) : session.chosenDueAt.value;
}

/**
 * Ce qu'une capture emporte de la session, au moment du scan — la même règle pour le geste et la boîte.
 *
 * Une échéance choisie qui précède la date d'emprunt n'est JAMAIS emportée
 * (review #441) : le serveur la refuserait, et la rafale ne s'arrête pas —
 * chaque livre identifié serait perdu sans bruit. On retombe sur l'échéance par
 * défaut (médiathèque = emprunt + 21 jours, rien pour une personne).
 */
export function captureLoanDetailsOf(
  intent: ScanIntent,
  session: SessionLoanSettings,
  borrowedAt: string | null,
  today: string,
): LoanDetails {
  const chosen = sessionDueOf(session, borrowedAt, today);
  const dueAt = isDueBeforeBorrowed(chosen, borrowedAt) ? defaultDueDateOf(session.lender.kind, borrowedAt, today) : chosen;
  return loanDetailsReadBy(intent, { lender: session.lender, dueAt });
}

/**
 * La date d'emprunt de la session change : une échéance choisie qu'elle
 * dépasse est oubliée, l'échéance suit de nouveau la source (review #441).
 */
export function withSessionBorrowedAt(session: SessionLoanSettings, borrowedAt: string | null): SessionLoanSettings {
  if (session.chosenDueAt === null || !isDueBeforeBorrowed(session.chosenDueAt.value, borrowedAt)) return session;
  return { ...session, chosenDueAt: null };
}

/** Un achat a TOUJOURS une date (#120) — refusé sans, à la capture comme au geste. */
export const PURCHASE_NEEDS_DATE_MESSAGE = "Un achat a besoin d'une date.";

/** Ce que la finition pré-remplit — la forme du formulaire de saisie manuelle. */
export type ScanInboxDraft = {
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  /**
   * La date de parution (#357), SI la capture la porte — aucune ne l'écrit
   * aujourd'hui (la rafale ne stocke que série et éditeur d'un pick-issue) :
   * lecture défensive, prête pour le jour où elle le fera.
   */
  publishedDate: string | null;
  coverUrl: string | null;
  category: BookCategory | null;
  barcodeRaw: string | null;
  barcodeType: "isbn" | "upc" | null;
  isbn: string | null;
};


/** Une valeur jsonb → une string exploitable, ou `null`. Jamais `"undefined"`. */
const text = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** Une valeur jsonb → un entier positif, ou `null` (un 0 ou un texte ne vaut rien ici). */
const positiveInteger = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Une valeur jsonb → une catégorie du barème, ou `null` si ce n'en est pas
 * une. Le prédicat est PARTAGÉ (`isValidCategory`) et la liste vient de
 * `ALL_CATEGORIES`, **jamais recopiée** (CLAUDE.md : pas de valeur magique) —
 * une copie locale rejetterait silencieusement une septième catégorie le jour
 * où elle existera, sans rien lever.
 */
const category = (value: unknown): BookCategory | null => (isValidCategory(value) ? value : null);

/**
 * Le brouillon de finition : ce que la cascade avait trouvé de partiel, remis
 * dans la forme du formulaire.
 *
 * `resolved_metadata` est du **jsonb non typé** — c'est un brouillon d'une
 * source qui n'a répondu qu'à moitié, pas un contrat. On lit donc chaque champ
 * défensivement : une forme inattendue doit donner un formulaire vide à
 * remplir, jamais une erreur ni un `"undefined"` affiché à l'écran.
 */
export function toScanInboxDraft(item: ScanInboxItem): ScanInboxDraft {
  const metadata: Record<string, unknown> =
    item.resolved_metadata !== null && typeof item.resolved_metadata === "object" && !Array.isArray(item.resolved_metadata)
      ? (item.resolved_metadata as Record<string, unknown>)
      : {};

  return {
    title: text(metadata.title) ?? "",
    seriesName: text(metadata.seriesName),
    issueNumber: text(metadata.issueNumber),
    authors: text(metadata.authors),
    publisher: text(metadata.publisher),
    pageCount: positiveInteger(metadata.pageCount),
    publishedDate: normalizePartialDate(text(metadata.publishedDate)),
    // La couverture de la ligne fait foi : c'est elle qu'on a montrée à
    // l'utilisateur au moment du scan (« image oui, infos non », ou sa photo).
    coverUrl: item.cover_url,
    category: category(metadata.suggestedCategory),
    barcodeRaw: item.barcode_raw,
    barcodeType: item.barcode_type === "isbn" || item.barcode_type === "upc" ? item.barcode_type : null,
    // À défaut d'ISBN fourni par la source, on le reconstitue du code — tronqué
    // à l'EAN-13 : un code scanné peut porter un supplément prix de 5 chiffres,
    // qui n'appartient pas à l'ISBN (même règle que la saisie manuelle).
    isbn: text(metadata.isbn) ?? (item.barcode_type === "isbn" && item.barcode_raw !== null ? item.barcode_raw.slice(0, EAN13_LENGTH) : null),
  };
}

/** Ce que la carte d'un élément annonce — l'intention est déjà décidée, jamais redemandée. */
export const INTENT_LABELS: Record<ScanIntent, string> = {
  own: "À ajouter à ma bibliothèque",
  own_read: "À marquer comme déjà lu",
  // L'emprunt (#113) : lu, jamais possédé — médiathèque, prêt d'un ami.
  read: "À marquer comme lu — emprunt",
  // Le retour de librairie (#120) : un achat, avec son malus.
  purchase: "À enregistrer comme achat (−1)",
  // Le retour de médiathèque (#164) : emprunté, pas encore commencé — hors pile, hors barème.
  loan: "À noter dans mes emprunts — à lire",
};

/**
 * De quoi l'élément a-t-il l'air identifiable ? Sert au tri d'affichage : les
 * éléments qui ont déjà un titre se finalisent en un tap, les autres demandent
 * une vraie saisie — on montre les rapides d'abord pour que la boîte se vide.
 */
export function sortByCompletionEffort(items: ScanInboxItem[]): ScanInboxItem[] {
  return [...items].sort((left, right) => {
    const leftHasTitle = toScanInboxDraft(left).title !== "";
    const rightHasTitle = toScanInboxDraft(right).title !== "";
    if (leftHasTitle !== rightHasTitle) return leftHasTitle ? -1 : 1;
    // À effort égal, le plus ancien d'abord : on finit ce qu'on a commencé.
    return compareIsoDates(left.created_at, right.created_at);
  });
}

/**
 * Le compte-rendu de l'« Écarter la sélection » (#258) — pur, testé. L'UPDATE
 * du lot est unique (un seul `in(ids)`), le serveur ne sait donc pas QUELS
 * éléments ont manqué, seulement combien : on le dit tel quel, sans inventer.
 * `dismissed < requested` = des lignes déjà traitées entre-temps (autre
 * onglet, double tap) — pas une erreur, un fait à annoncer.
 */
export function formatDismissOutcome(
  requested: number,
  dismissed: number,
): { kind: "all" | "partial" | "none"; message: string } {
  if (dismissed === 0) {
    return { kind: "none", message: "Rien à écarter — ces éléments étaient déjà traités." };
  }
  if (dismissed < requested) {
    return {
      kind: "partial",
      message: `${formatNumber(dismissed)} sur ${formatNumber(requested)} ${pluralNoun(dismissed, "écarté")} — les autres étaient déjà traités.`,
    };
  }
  return { kind: "all", message: pluralize(dismissed, "scan écarté", "scans écartés") };
}
