import { appDateOfTimestamp, compareIsoDates } from "@/lib/dates";
import { compareText } from "@/lib/locale";
import type { LoanLender } from "@/lib/loans/lender";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Les emprunts en cours (#164, specs §4.13) — pur, testé. La page lit les
 * emprunts ouverts avec leur fiche ; ce module en fait les lignes du segment
 * « Emprunts » : par échéance d'abord (#439), le plus récent ensuite.
 */

type Tables = Database["public"]["Tables"];

/** Exactement la forme de la requête du segment « Emprunts ». */
export type LoanRow = Pick<
  Tables["loans"]["Row"],
  "id" | "borrowed_at" | "created_at" | "ended_at" | "deleted_at" | "lender_kind" | "lender_name" | "due_at"
> & {
  books: Pick<
    Tables["books"]["Row"],
    "id" | "title" | "series_name" | "issue_number" | "category" | "cover_url" | "authors" | "publisher" | "deleted_at"
  > & { readings: Pick<Tables["readings"]["Row"], "status" | "deleted_at">[] | null } | null;
};

export type LoanEntry = {
  loanId: string;
  bookId: string;
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  category: Tables["books"]["Row"]["category"];
  coverUrl: string | null;
  authors: string | null;
  publisher: string | null;
  /** Facultative (§4.13) : `null` = date inconnue, jamais inventée. */
  borrowedAt: string | null;
  /** Déjà lu une fois (on le réemprunte pour le relire, §4.13) : « Je commence » est une relecture. */
  wasFinished: boolean;
  /** À qui (#439) : `kind` null = non précisé. */
  lender: LoanLender;
  /** La date de retour prévue (#439), facultative. */
  dueAt: string | null;
};

/**
 * Les emprunts ouverts, d'une fiche vivante (#439) :
 *  - ceux qui ont une échéance d'abord, la plus proche en tête — un retard a
 *    l'échéance la plus ancienne, il passe donc devant ;
 *  - puis ceux sans échéance, le plus récent en tête. Un emprunt sans date se
 *    range à son jour d'enregistrement — c'est le seul jour qu'on connaisse ;
 *  - le titre départage.
 */
export function deriveLoans(rows: readonly LoanRow[]): LoanEntry[] {
  const sortDayOf = (row: LoanRow) => row.borrowed_at ?? appDateOfTimestamp(row.created_at) ?? "";
  const byDueDate = (left: LoanRow, right: LoanRow): number => {
    if (left.due_at !== null && right.due_at !== null) return compareIsoDates(left.due_at, right.due_at);
    if (left.due_at !== null) return -1;
    if (right.due_at !== null) return 1;
    // Le plus récent d'abord : on compare dans l'ordre inverse.
    return compareIsoDates(sortDayOf(right), sortDayOf(left));
  };
  return rows
    .filter((row) => row.ended_at === null && row.deleted_at === null && row.books !== null && row.books.deleted_at === null)
    .sort((left, right) => byDueDate(left, right) || compareText(left.books?.title ?? "", right.books?.title ?? ""))
    .flatMap((row): LoanEntry[] => {
      const book = row.books;
      if (book === null) return [];
      return [
        {
          loanId: row.id,
          bookId: book.id,
          title: book.title,
          seriesName: book.series_name,
          issueNumber: book.issue_number,
          category: book.category,
          coverUrl: book.cover_url,
          authors: book.authors,
          publisher: book.publisher,
          borrowedAt: row.borrowed_at,
          lender: { kind: row.lender_kind, name: row.lender_name },
          dueAt: row.due_at,
          wasFinished: (book.readings ?? []).some((reading) => reading.status === "finished" && reading.deleted_at === null),
        },
      ];
    });
}
