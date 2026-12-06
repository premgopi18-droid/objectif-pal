import { normalizePartialDate, pickPublishedDate, strictPrefixesOf } from "@/lib/books/published-date";

export { strictPrefixesOf };

/**
 * Le rattrapage des dates de parution (#357) — la partie PURE : quelle date
 * retenir pour un livre déjà en base, et a-t-on le droit de l'écrire.
 *
 * La règle d'écriture : on COMBLE une date absente, on PRÉCISE une date dont
 * la nouvelle est le prolongement exact (`2023` → `2023-10-18`) — jamais on
 * ne contredit une date déjà là, qui a peut-être été corrigée à la main.
 * Préciser ne contredit rien : la saisie « 2023 » d'un humain reste vraie.
 * C'est aussi ce qui rend l'ordre des runs indifférent (rattrapage avant ou
 * après un rechargement GCD qui apporte `on_sale_date`).
 */

/** Les dates que les sources donnent pour un livre — brutes, normalisées ici. */
export type PublishedDateSources = {
  /** GCD `on_sale_date` — la mise en vente, l'autorité VO (souvent vide avant le rechargement du dump). */
  gcdOnSaleDate?: string | null;
  /** GCD `key_date` — la date de couverture, moins fidèle à la sortie réelle. */
  gcdKeyDate?: string | null;
  /** Google Books `publishedDate` — souvent au jour près. */
  googleBooksDate?: string | null;
  /** BnF — le dépôt légal, l'autorité VF (l'année le plus souvent). */
  bnfDate?: string | null;
};

/**
 * La date retenue — même préférence que la cascade du scan (`resolve.ts`) :
 * la plus précise gagne, à précision égale GCD mise en vente → Google Books →
 * GCD date de couverture → BnF ; l'autorité (GCD pour la VO, la BnF pour la
 * VF) borne l'année à ±1 an.
 */
export function pickBackfillDate(sources: PublishedDateSources): string | null {
  const authority =
    normalizePartialDate(sources.gcdOnSaleDate) ?? normalizePartialDate(sources.gcdKeyDate) ?? normalizePartialDate(sources.bnfDate);
  return pickPublishedDate([sources.gcdOnSaleDate, sources.googleBooksDate, sources.gcdKeyDate, sources.bnfDate], authority);
}

export type PublishedDateBackfillPlan =
  | { outcome: "fill" | "refine"; date: string }
  | { outcome: "no-date" | "already-precise" | "conflict" };

/**
 * Le plan pour UN livre : `fill` (aucune date), `refine` (la nouvelle prolonge
 * l'ancienne), `already-precise` (rien de mieux à offrir), `conflict` (les
 * sources disent autre chose que la date en base — on la garde, on compte),
 * `no-date` (aucune source ne sait).
 */
export function planPublishedDateBackfill(existing: string | null, candidate: string | null): PublishedDateBackfillPlan {
  if (candidate === null) return { outcome: "no-date" };
  if (existing === null) return { outcome: "fill", date: candidate };
  if (existing === candidate || existing.startsWith(`${candidate}-`)) return { outcome: "already-precise" };
  if (strictPrefixesOf(candidate).includes(existing)) return { outcome: "refine", date: candidate };
  return { outcome: "conflict" };
}
