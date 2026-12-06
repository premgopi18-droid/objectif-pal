import {
  extendsPublishedDate,
  normalizePartialDate,
  pickPublishedDate,
  strictPrefixesOf,
  truncateToMonth,
  withoutFillerFirstDay,
} from "@/lib/books/published-date";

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
  /** Inventaire.io — `wdt:P577` de l'édition (#361), souvent au jour sur la VF récente. */
  inventaireDate?: string | null;
  /** OpenLibrary — `publish_date` de l'édition (#361), lu sans jamais fabriquer de mois. */
  openLibraryDate?: string | null;
  /** Metron `store_date` — la mise en vente d'un fascicule résolu chez eux (#361). */
  metronStoreDate?: string | null;
  /** Metron `cover_date` — la date de couverture, repli comme la `key_date` GCD (#361). */
  metronCoverDate?: string | null;
  /** BnF — le dépôt légal, l'autorité VF (l'année le plus souvent). */
  bnfDate?: string | null;
};

/**
 * La date retenue — même préférence que la cascade du scan (`resolve.ts`) :
 * mise en vente (GCD, puis Metron) → Google Books → Inventaire → OpenLibrary
 * → date de couverture (GCD, puis Metron) → BnF, la plus précise gagnant ;
 * l'autorité (la mise en vente, sinon la couverture, sinon le dépôt légal
 * BnF) borne l'année. Une date de couverture n'entre JAMAIS en concurrence
 * avec une mise en vente (review #358) : même au jour, elle n'est pas la
 * sortie — 26 % des `key_date` du dump sont au jour.
 */
export function pickBackfillDate(rawSources: PublishedDateSources): string | null {
  const sources = withSourceRules(rawSources);
  const onSaleDate = normalizePartialDate(sources.gcdOnSaleDate);
  const metronStoreDate = normalizePartialDate(sources.metronStoreDate);
  const saleDate = onSaleDate ?? metronStoreDate;
  const keyDate = saleDate === null ? normalizePartialDate(sources.gcdKeyDate) : null;
  const metronCoverDate = saleDate === null ? normalizePartialDate(sources.metronCoverDate) : null;
  const authority = saleDate ?? keyDate ?? metronCoverDate ?? normalizePartialDate(sources.bnfDate);
  // Une mise en vente connue ne cède qu'à une date qui la PROLONGE (review
  // #362) : un jour d'un autre mois, venu d'une autre source, est une autre
  // édition ou un remplissage — pas une précision.
  const extendingSale = (date: string | null | undefined) => {
    const normalized = normalizePartialDate(date);
    return saleDate === null || (normalized !== null && extendsPublishedDate(normalized, saleDate)) ? normalized : null;
  };
  return pickPublishedDate(
    [
      onSaleDate,
      metronStoreDate,
      extendingSale(sources.googleBooksDate),
      extendingSale(sources.inventaireDate),
      extendingSale(sources.openLibraryDate),
      keyDate,
      metronCoverDate,
      sources.bnfDate,
    ],
    authority,
  );
}

/** Les valeurs qu'une MACHINE a pu écrire pour ce livre : tout ce que ses sources donnent, normalisé. */
export function machineValuesOf(rawSources: PublishedDateSources): string[] {
  // Les formes BRUTES comptent aussi : une écriture faite avant une règle de
  // source (un « 1er » de remplissage) reste reconnue, donc remplaçable.
  const sources = withSourceRules(rawSources);
  const values = [
    rawSources.openLibraryDate,
    rawSources.metronCoverDate,
    sources.gcdOnSaleDate,
    sources.gcdKeyDate,
    sources.metronStoreDate,
    sources.metronCoverDate,
    sources.googleBooksDate,
    sources.inventaireDate,
    sources.openLibraryDate,
    sources.bnfDate,
  ].map(normalizePartialDate);
  return [...new Set(values.filter((value): value is string => value !== null))];
}

/**
 * Les règles propres à chaque source (review #362), appliquées AUSSI aux
 * réponses déjà mémorisées : la `cover_date` Metron est toujours au 1er
 * (son jour n'existe pas) ; un 1er OpenLibrary est un remplissage (31 % de
 * ses jours mesurés), et l'epoch Unix une valeur bidon.
 */
function withSourceRules(sources: PublishedDateSources): PublishedDateSources {
  return {
    ...sources,
    openLibraryDate: withoutFillerFirstDay(sources.openLibraryDate ?? null),
    metronCoverDate: truncateToMonth(sources.metronCoverDate ?? null),
  };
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
