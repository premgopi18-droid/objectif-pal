import { compareIsoDates } from "@/lib/dates";
import { compareNames } from "@/lib/locale";
import type { LoanLender, LoanLenderKind } from "@/lib/loans/lender";

/**
 * Les emprunts dans les chiffres (#439) — pur, testé : la ventilation des
 * lectures d'emprunt par source (Stats, rétrospective) et le prêteur de
 * l'année. À part de `lender.ts`, qui sert la SAISIE : les écrans de saisie
 * (Biblio, scan) n'embarquent pas ces calculs.
 */

/** La ventilation des lectures d'emprunt par source — « non précisé » n'est pas nommé (#439). */
export type LenderTally = Record<LoanLenderKind, number>;

export const emptyLenderTally = (): LenderTally => ({ library: 0, person: 0 });

/** Compte une lecture d'emprunt dans la ventilation ; sans source connue, rien. */
export function countLender(tally: LenderTally, lender: LoanLender | null | undefined): void {
  if (lender?.kind) tally[lender.kind] += 1;
}

/** À partir de combien de livres prêtés une personne devient « le prêteur de l'année » (#439). */
export const TOP_LENDER_MIN_BOOKS = 2;

export type LentBook = { bookId: string; lender: LoanLender | null; finishedAt: string };
export type TopLender = { name: string; bookCount: number };

/**
 * Le prêteur de l'année (#439, §4.19) : la PERSONNE nommée qui m'a prêté le
 * plus de livres différents (une relecture ne compte pas deux fois), à partir
 * de TOP_LENDER_MIN_BOOKS. Les noms se comparent sans casse ni accents ; on
 * affiche la graphie la plus récente. À égalité, celle dont la lecture est la
 * plus récente : le souvenir le plus frais. Une médiathèque n'est jamais « le
 * prêteur » : l'écran la compte à part.
 *
 * Le nom ne quitte jamais l'app (§4.19) : ni texte d'antenne, ni carte, ni cercle.
 */
export function topLenderOf(books: readonly LentBook[]): TopLender | null {
  const groups: { name: string; latest: string; bookIds: Set<string> }[] = [];
  const recentFirst = [...books].sort((left, right) => compareIsoDates(right.finishedAt, left.finishedAt));
  for (const book of recentFirst) {
    if (book.lender?.kind !== "person" || book.lender.name === null) continue;
    const name = book.lender.name;
    const group = groups.find((known) => compareNames(known.name, name) === 0);
    if (group) group.bookIds.add(book.bookId);
    else groups.push({ name, latest: book.finishedAt, bookIds: new Set([book.bookId]) });
  }
  // Les groupes naissent du plus récent au plus ancien : un tri stable garde cet ordre à égalité.
  const best = groups.sort((left, right) => right.bookIds.size - left.bookIds.size)[0];
  return best === undefined || best.bookIds.size < TOP_LENDER_MIN_BOOKS ? null : { name: best.name, bookCount: best.bookIds.size };
}
