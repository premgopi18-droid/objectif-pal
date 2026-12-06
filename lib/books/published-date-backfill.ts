import { normalizePartialDate, pickPublishedDate, strictPrefixesOf } from "@/lib/books/published-date";

export { strictPrefixesOf };

/**
 * Le rattrapage des dates de parution (#357) — la partie PURE : quelle date
 * retenir pour un livre déjà en base, et a-t-on le droit de l'écrire.
 *
 * La règle d'écriture :
 *  - on COMBLE une date absente ;
 *  - on PRÉCISE une date dont la nouvelle est le prolongement exact
 *    (`2023` → `2023-10-18`) — préciser ne contredit rien ;
 *  - on REMPLACE une date qu'une MACHINE a posée — reconnue parce qu'elle
 *    vaut exactement ce qu'une des sources consultées donne (review #358 :
 *    sans ça, une date de couverture GCD écrite avant le rechargement du
 *    dump, ou l'année BnF d'un run plafonné, se figeait pour toujours) ;
 *  - on ne CONTREDIT jamais une date qu'aucune source ne donne : elle a été
 *    saisie à la main.
 * C'est ce qui rend l'ordre des runs indifférent : chaque run converge vers
 * le choix de `pickBackfillDate` sur les sources qu'il voit.
 */

/** Les dates que les sources donnent pour un livre — brutes, normalisées ici. */
export type PublishedDateSources = {
  /** GCD `on_sale_date` — la mise en vente, l'autorité VO (vide avant le rechargement du dump). */
  gcdOnSaleDate?: string | null;
  /** GCD `key_date` — la date de couverture : en retard sur la sortie, même au jour. */
  gcdKeyDate?: string | null;
  /** Google Books `publishedDate` — souvent au jour près. */
  googleBooksDate?: string | null;
  /** BnF — le dépôt légal, l'autorité VF (l'année le plus souvent). */
  bnfDate?: string | null;
};

/**
 * La date retenue — même préférence que la cascade du scan (`resolve.ts`) :
 * GCD mise en vente → Google Books → GCD date de couverture → BnF, la plus
 * précise gagnant ; l'autorité (GCD pour la VO, la BnF pour la VF) borne
 * l'année. La date de couverture n'entre JAMAIS en concurrence avec la mise
 * en vente (review #358) : même au jour, elle n'est pas la sortie — 26 % des
 * `key_date` du dump sont au jour.
 */
export function pickBackfillDate(sources: PublishedDateSources): string | null {
  const onSaleDate = normalizePartialDate(sources.gcdOnSaleDate);
  const keyDate = onSaleDate === null ? normalizePartialDate(sources.gcdKeyDate) : null;
  const authority = onSaleDate ?? keyDate ?? normalizePartialDate(sources.bnfDate);
  return pickPublishedDate([onSaleDate, sources.googleBooksDate, keyDate, sources.bnfDate], authority);
}

/** Les valeurs qu'une MACHINE a pu écrire pour ce livre : tout ce que ses sources donnent, normalisé. */
export function machineValuesOf(sources: PublishedDateSources): string[] {
  const values = [sources.gcdOnSaleDate, sources.gcdKeyDate, sources.googleBooksDate, sources.bnfDate].map(normalizePartialDate);
  return [...new Set(values.filter((value): value is string => value !== null))];
}

export type PublishedDateBackfillPlan =
  | { outcome: "fill" | "refine" | "replace"; date: string }
  | { outcome: "no-date" | "already-precise" | "conflict" };

/**
 * Le plan pour UNE date en base (un livre, ou une ligne du cache) :
 * `fill` (aucune date), `refine` (la nouvelle prolonge l'ancienne),
 * `replace` (l'ancienne est une écriture machine, la nouvelle est meilleure),
 * `already-precise` (rien de mieux à offrir), `conflict` (une date qu'aucune
 * source ne donne — saisie à la main, gardée, comptée), `no-date` (aucune
 * source ne sait).
 */
export function planPublishedDateBackfill(
  existing: string | null,
  candidate: string | null,
  machineValues: readonly string[] = [],
): PublishedDateBackfillPlan {
  if (candidate === null) return { outcome: "no-date" };
  if (existing === null) return { outcome: "fill", date: candidate };
  if (existing === candidate) return { outcome: "already-precise" };
  if (strictPrefixesOf(candidate).includes(existing)) return { outcome: "refine", date: candidate };
  if (machineValues.includes(existing)) return { outcome: "replace", date: candidate };
  if (existing.startsWith(`${candidate}-`)) return { outcome: "already-precise" };
  return { outcome: "conflict" };
}
