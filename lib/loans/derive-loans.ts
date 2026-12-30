import { appDateOfTimestamp, compareIsoDates } from "@/lib/dates";
import { compareText } from "@/lib/locale";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Les emprunts en cours (#164, specs §4.13) — pur, testé. La page lit les
 * emprunts ouverts avec leur fiche ; ce module en fait les lignes du segment
 * « Emprunts », le plus récent d'abord.
 */

type Tables = Database["public"]["Tables"];

/** Exactement la forme de la requête du segment « Emprunts ». */
export type LoanRow = Pick<Tables["loans"]["Row"], "id" | "borrowed_at" | "created_at" | "ended_at" | "deleted_at"> & {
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
};

/**
 * Les emprunts ouverts, d'une fiche vivante : le plus récent en tête. Un
 * emprunt sans date se range à son jour d'enregistrement — c'est le seul jour
 * qu'on connaisse —, puis le titre départage.
 */
export function deriveLoans(rows: readonly LoanRow[]): LoanEntry[] {
  const sortDayOf = (row: LoanRow) => row.borrowed_at ?? appDateOfTimestamp(row.created_at) ?? "";
  return rows
    .filter((row) => row.ended_at === null && row.deleted_at === null && row.books !== null && row.books.deleted_at === null)
    .sort((left, right) => {
      // Le plus récent d'abord : on compare dans l'ordre inverse.
      return compareIsoDates(sortDayOf(right), sortDayOf(left)) || compareText(left.books?.title ?? "", right.books?.title ?? "");
    })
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
          wasFinished: (book.readings ?? []).some((reading) => reading.status === "finished" && reading.deleted_at === null),
        },
      ];
    });
}
