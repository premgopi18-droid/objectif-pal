import { addDays, compareIsoDates, daysBetween } from "@/lib/dates";
import { compareNames } from "@/lib/locale";

/**
 * À qui j'emprunte, et jusqu'à quand (#439, specs §4.13) — pur, testé.
 *
 * La source est facultative : « non précisé » est le défaut, et ne coûte aucun
 * tap. Le cercle attend le lot C de l'epic #438 (le consentement) : ici, un
 * nom libre.
 */

export const LOAN_LENDER_KINDS = ["library", "person"] as const;
export type LoanLenderKind = (typeof LOAN_LENDER_KINDS)[number];

/** La durée d'un prêt de médiathèque, et de sa prolongation. */
export const LIBRARY_LOAN_DAYS = 21;

/** La borne du nom libre, la même que la contrainte SQL `loans_lender_name_coherent`. */
export const LENDER_NAME_MAX_LENGTH = 80;

/** Combien de noms passés la feuille propose, par source. */
export const LENDER_SUGGESTION_LIMIT = 20;

/** Une échéance se dit « bientôt » à 3 jours ou moins. */
export const LOAN_DUE_SOON_DAYS = 3;

export type LoanLender = { kind: LoanLenderKind | null; name: string | null };

export const NO_LENDER: LoanLender = { kind: null, name: null };

export const isLoanLenderKind = (value: unknown): value is LoanLenderKind =>
  typeof value === "string" && (LOAN_LENDER_KINDS as readonly string[]).includes(value);

/**
 * La source telle que le serveur l'écrit : le nom nettoyé (espaces de bord
 * retirés, espaces multiples réduits), un nom vide devient « pas de nom ».
 * Rend null si la source est invalide : une source inconnue, un nom sans
 * source, ou un nom trop long.
 */
export function normalizeLender(kind: unknown, name: unknown): LoanLender | null {
  if (kind !== null && !isLoanLenderKind(kind)) return null;
  if (name !== null && typeof name !== "string") return null;
  const cleaned = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (cleaned === "") return { kind, name: null };
  if (kind === null || cleaned.length > LENDER_NAME_MAX_LENGTH) return null;
  return { kind, name: cleaned };
}

/**
 * L'échéance proposée : 21 jours après l'emprunt pour une médiathèque (ou
 * après aujourd'hui, si le jour de l'emprunt est inconnu), rien sinon. Une
 * personne ne fixe pas de date.
 */
export function defaultDueDateOf(kind: LoanLenderKind | null, borrowedAt: string | null, today: string): string | null {
  return kind === "library" ? addDays(borrowedAt ?? today, LIBRARY_LOAN_DAYS) : null;
}

/** « Prolonger » : 21 jours de plus, comptés depuis la date prévue. */
export const extendedDueDateOf = (dueAt: string): string => addDays(dueAt, LIBRARY_LOAN_DAYS);

export type LoanDueStatus =
  | { kind: "overdue"; days: number }
  | { kind: "today" }
  | { kind: "soon"; days: number }
  | { kind: "later"; days: number };

/** Où en est l'échéance, vue d'aujourd'hui (date locale de l'appareil). */
export function dueStatusOf(dueAt: string | null, today: string): LoanDueStatus | null {
  if (dueAt === null) return null;
  const days = daysBetween(today, dueAt);
  if (days < 0) return { kind: "overdue", days: -days };
  if (days === 0) return { kind: "today" };
  return days <= LOAN_DUE_SOON_DAYS ? { kind: "soon", days } : { kind: "later", days };
}

/** La source et l'échéance d'un emprunt (#439), facultatives — la feuille, la rafale, la boîte. */
export type LoanDetails = { lender: LoanLender; dueAt: string | null };

export const NO_LOAN_DETAILS: LoanDetails = { lender: NO_LENDER, dueAt: null };

/** Ce qu'un emprunt ouvert sait déjà, tel que la base le rend. */
export type StoredLoanDetails = {
  borrowed_at: string | null;
  lender_kind: LoanLenderKind | null;
  lender_name: string | null;
  due_at: string | null;
};

export type LoanDetailsPatch = Partial<Pick<StoredLoanDetails, "lender_kind" | "lender_name" | "due_at">>;

/**
 * Re-noter le même emprunt avec plus de détails (#439, review #440) : ce que
 * l'emprunt sait déjà ne s'efface JAMAIS.
 *  - La source se complète si l'emprunt n'en avait pas. Le nom se complète si
 *    la source est la même et qu'il n'avait pas de nom ; une autre source ne
 *    remplace pas la sienne.
 *  - L'échéance se complète si l'emprunt n'en avait pas, et seulement si elle
 *    ne précède pas SA date d'emprunt, celle de la base : la médiathèque
 *    pré-remplit J+21 à chaque scan, et une échéance prolongée ne doit pas
 *    reculer.
 */
export function loanCompletionOf(stored: StoredLoanDetails, lender: LoanLender, dueAt: string | null): LoanDetailsPatch {
  const patch: LoanDetailsPatch = {};
  if (stored.lender_kind === null && lender.kind !== null) {
    patch.lender_kind = lender.kind;
    patch.lender_name = lender.name;
  } else if (stored.lender_kind !== null && stored.lender_kind === lender.kind && stored.lender_name === null && lender.name !== null) {
    patch.lender_name = lender.name;
  }
  if (stored.due_at === null && dueAt !== null && (stored.borrowed_at === null || compareIsoDates(dueAt, stored.borrowed_at) >= 0)) {
    patch.due_at = dueAt;
  }
  return patch;
}

/** Vrai si l'échéance précède la date d'emprunt — les deux connues. */
export const isDueBeforeBorrowed = (dueAt: string | null, borrowedAt: string | null): boolean =>
  dueAt !== null && borrowedAt !== null && compareIsoDates(dueAt, borrowedAt) < 0;

export type LenderHistoryRow = {
  lender_kind: LoanLenderKind | null;
  lender_name: string | null;
  created_at: string;
};

/**
 * Les noms déjà donnés à une source, le plus récent d'abord, sans doublon
 * (« médiathèque de Roubaix » = « Médiathèque de Roubaix » : casse et accents
 * ignorés, la forme la plus récente l'emporte), bornés à LENDER_SUGGESTION_LIMIT.
 */
export function lenderSuggestionsOf(rows: readonly LenderHistoryRow[], kind: LoanLenderKind): string[] {
  const suggestions: string[] = [];
  const recentFirst = rows
    .filter((row) => row.lender_kind === kind && row.lender_name !== null)
    .sort((left, right) => compareIsoDates(right.created_at, left.created_at));
  for (const row of recentFirst) {
    const name = row.lender_name as string;
    if (suggestions.some((known) => compareNames(known, name) === 0)) continue;
    suggestions.push(name);
    if (suggestions.length === LENDER_SUGGESTION_LIMIT) break;
  }
  return suggestions;
}

/**
 * L'emprunt rattaché à une lecture (#439), tel que l'embed `readings → loans`
 * le rend : sa source, ou `null` si la lecture n'en a pas (un ancien « Lu —
 * emprunt », une lecture d'un livre à soi). Un emprunt supprimé ne compte pas.
 */
export type AttachedLoanRow = { lender_kind: LoanLenderKind | null; lender_name: string | null; deleted_at: string | null };

export function attachedLenderOf(loans: readonly AttachedLoanRow[] | null | undefined): LoanLender | null {
  const loan = (loans ?? []).find((row) => row.deleted_at === null);
  return loan === undefined ? null : { kind: loan.lender_kind, name: loan.lender_name };
}
