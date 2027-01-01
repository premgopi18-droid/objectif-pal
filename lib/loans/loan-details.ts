import "server-only";

import { isValidIsoDate } from "@/lib/dates";
import { LOAN_COPY } from "@/lib/loans/copy";
import { isDueBeforeBorrowed, normalizeLender, type LoanDetails } from "@/lib/loans/lender";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";

/**
 * La source et l'échéance d'un emprunt telles que le serveur les écrit, ou le
 * message du refus (#439) — UNE règle pour la feuille, la rafale et la boîte de
 * finition. L'échéance ne précède pas l'emprunt (contraintes
 * `loans_due_after_borrowed` et `scan_inbox_due_after_borrowed`) ; elle peut
 * être passée : on note parfois un emprunt déjà en retard.
 */
export function validateLoanDetails(details: LoanDetails, borrowedAt: string | null): LoanDetails | { error: string } {
  const lender = normalizeLender(details.lender.kind, details.lender.name);
  if (lender === null) return { error: LOAN_SERVER_COPY.invalidLender };
  // Une date valide, future comprise : une échéance est dans l'avenir.
  if (details.dueAt !== null && !isValidIsoDate(details.dueAt)) return { error: LOAN_SERVER_COPY.invalidDueDate };
  if (isDueBeforeBorrowed(details.dueAt, borrowedAt)) return { error: LOAN_COPY.dueBeforeBorrowed };
  return { lender, dueAt: details.dueAt };
}
