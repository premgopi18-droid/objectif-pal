/**
 * Un emprunt OUVERT parmi les emprunts embarqués d'un livre (#164) — ni fermé,
 * ni supprimé. LE prédicat des embeds `loans (ended_at, deleted_at)`, écrit
 * une fois : le scan et la loupe posent la même question.
 */
export type LoanEmbedRow = { ended_at: string | null; deleted_at: string | null };

export const isLoanOpen = (loans: readonly LoanEmbedRow[] | null | undefined): boolean =>
  (loans ?? []).some((loan) => loan.ended_at === null && loan.deleted_at === null);
