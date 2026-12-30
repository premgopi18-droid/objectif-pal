import type { BurstItem } from "./burst-mode";

/**
 * Ce que défait le « × » d'une ligne de rafale — « je me suis trompé de
 * livre » (#101 lot C, #164). Pur, testé : la règle qui protège le passé d'un
 * livre réemprunté ne doit pas dépendre de l'ordre d'un ternaire.
 *
 *  - un livre AJOUTÉ par le scan : « Retirer de la bibliothèque » (§4.12) — la
 *    fiche et ses traces disparaissent de toutes les vues, rescanner la
 *    ressuscite avec tout son historique (rien n'est effacé, §7) ;
 *  - un EMPRUNT noté sur une fiche qui existait déjà (un livre réemprunté pour
 *    être relu) : l'emprunt SEUL — jamais la fiche, ses lectures et ses points
 *    n'ont rien à voir avec l'erreur de tap. Sur une fiche que le scan vient de
 *    créer, c'est un livre-erreur comme un autre : la fiche part ;
 *  - une capture de la boîte de finition : l'élément est écarté ;
 *  - rien côté serveur (ligne en erreur, capture jamais aboutie) : la ligne seule.
 */
export type BurstUndo =
  | { kind: "remove-book"; bookId: string }
  | { kind: "cancel-loan"; loanId: string }
  | { kind: "dismiss-inbox"; inboxId: string }
  | { kind: "line-only" };

export function burstUndoOf(
  item: Pick<BurstItem, "status" | "intent" | "bookId" | "inboxId" | "loanId" | "bookCreated">,
): BurstUndo {
  if (item.status === "added") {
    if (item.intent === "loan" && item.bookCreated !== true) {
      // Fiche d'avant le scan, ou inconnue (session d'avant le champ) : on ne parie pas son passé.
      return item.loanId ? { kind: "cancel-loan", loanId: item.loanId } : { kind: "line-only" };
    }
    if (item.bookId !== null) return { kind: "remove-book", bookId: item.bookId };
  }
  if (item.inboxId !== null) return { kind: "dismiss-inbox", inboxId: item.inboxId };
  return { kind: "line-only" };
}
