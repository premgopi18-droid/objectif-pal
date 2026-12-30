import { appDateOfTimestamp, compareIsoDates } from "@/lib/dates";

/**
 * Un emprunt OUVERT parmi les emprunts embarqués d'un livre (#164) — ni fermé,
 * ni supprimé. LE prédicat des embeds `loans (ended_at, deleted_at)`, écrit
 * une fois : le scan et la loupe posent la même question.
 */
export type LoanEmbedRow = { ended_at: string | null; deleted_at: string | null };

export const isLoanOpen = (loans: readonly LoanEmbedRow[] | null | undefined): boolean =>
  (loans ?? []).some((loan) => loan.ended_at === null && loan.deleted_at === null);

/**
 * Une lecture PASSÉE déclarée (« Lu — emprunt ») ferme-t-elle l'emprunt en
 * cours (#164) ? Oui, sauf si elle finit AVANT l'emprunt : c'est alors une
 * lecture d'avant — celle de l'enfance, quand on réemprunte pour relire
 * (§4.13, réemprunter un livre lu est permis), et l'emprunt reste à lire
 * (review #425, S2). Sans date de fin, on ne sait pas : le livre qu'on tient
 * est l'emprunt, il est lu — l'emprunt se ferme. Un emprunt sans date se juge
 * à son jour d'enregistrement, le seul qu'on connaisse.
 */
export const pastReadingEndsLoan = (
  loan: { borrowedAt: string | null; createdAt: string },
  finishedAt: string | null,
): boolean => {
  if (finishedAt === null) return true;
  const borrowedOn = loan.borrowedAt ?? appDateOfTimestamp(loan.createdAt);
  return borrowedOn === null || compareIsoDates(finishedAt, borrowedOn) >= 0;
};
