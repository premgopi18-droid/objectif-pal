import { isInInventory, type InventoryFacts } from "@/lib/library/derive-library";
import { inProgressReadingsOf, readingFactOf } from "@/lib/pal/derive-pal";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";

/**
 * Peut-on noter ce livre « Emprunté — à lire » (#164, specs §4.13) ? Pur,
 * testé ; `recordLoan` et `restoreLoan` posent la MÊME question.
 *  - à soi (LA règle d'inventaire partagée, #162) : pas besoin d'emprunt ;
 *  - lecture en cours : l'app suit déjà la lecture, l'emprunt n'apprend rien.
 * Un livre déjà LU s'emprunte de nouveau (relecture) : « tu le relis ? » se
 * pose au moment de commencer, pas à l'emprunt.
 */
export function loanRefusalOf(facts: InventoryFacts): string | null {
  if (isInInventory(facts)) return LOAN_SERVER_COPY.alreadyOwned;
  const readings = (facts.readings ?? []).filter((reading) => reading.deleted_at === null).map(readingFactOf);
  if (inProgressReadingsOf(readings).length > 0) return LOAN_SERVER_COPY.alreadyReading;
  return null;
}
