import { compareText } from "@/lib/locale";

/**
 * Le tri des listes (issue #217) — un vocabulaire d'options commun aux trois
 * pages (PAL, Biblio, Journal) et UN comparateur pur, paramétré par des
 * accesseurs : chaque liste branche ses propres champs, la sémantique du tri
 * ne vit qu'ici.
 *
 * Décisions du 15/08/2026 :
 *  - « ajout » = `created_at` de la FICHE (le moment du scan) — jamais une
 *    date métier nullable qui enverrait le dernier scan en bas de liste ;
 *  - alphabétique tel qu'écrit (article compté, collation de l'app) — le
 *    classement « à la bibliothécaire » (articles ignorés) reste une évolution
 *    possible, notée dans le ticket ;
 *  - les égalités se départagent par titre puis stabilité d'entrée : deux
 *    livres d'une même rafale (created_at quasi identiques) sortent en ordre
 *    lisible, pas en ordre d'insertion SQL.
 *
 * La date de parution (#357, décisions du 06/12/2026) :
 *  - « parution » = la date de l'ÉDITION, ISO partiel (`2023`, `2023-10`,
 *    `2023-10-18`) : le tri lexical est le bon ; dans une même année, une date
 *    précise passe avant l'année seule en tri récent (assumé) ;
 *  - un livre SANS date va en bas dans les DEUX sens — il n'appartient à
 *    aucun moment (précédent : le tri « lecture » du Journal, `nullsFirst: false`).
 */

export type EntrySortOption =
  | "ajout"
  | "ajout-ancien"
  | "activite"
  | "titre"
  | "titre-inverse"
  | "parution"
  | "parution-ancienne";

/** Les libellés du sélecteur — partagés pour que les trois pages parlent pareil. */
export const ENTRY_SORT_LABELS: Record<EntrySortOption, string> = {
  ajout: "Ajout récent",
  "ajout-ancien": "Ajout ancien",
  activite: "Activité récente",
  titre: "A → Z",
  "titre-inverse": "Z → A",
  parution: "Parution récente",
  "parution-ancienne": "Parution ancienne",
};

/** Vrai si l'option trie par date de parution — la ligne affiche alors la date (#357, décision 5). */
export const isPublicationSort = (option: string): boolean => option === "parution" || option === "parution-ancienne";

// Les titres : la collation de l'app (§4.18 — aucune locale en dur ici).
const byTitle = compareText;
// Les dates ISO et les horodatages : l'ordre des caractères EST l'ordre
// chronologique — pas de collation à payer (#333, item 6 : `localeCompare`
// sur 788 dates coûtait 5 ms par tri sur un PC). PRÉCONDITION : un seul format
// et un seul fuseau par colonne, ce que la base garantit — les dates de
// parution sont contraintes (`^\d{4}(-\d{2}(-\d{2})?)?$`, partiel ≤ précis),
// les horodatages sortent de PostgREST en `+00:00`, où le `+` passe avant le
// `.` des fractions : `…12:00:00+00:00` avant `…12:00:00.5+00:00`, comme le
// temps (la collation, qui classe le `.` avant le `+`, les inversait). Faux
// pour `…00Z` contre `…00.5Z` ou entre deux fuseaux : jamais servis au tri.
const byIsoDate = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** Les champs qu'une liste branche sur le tri — chacune les déclare UNE fois. */
export type EntrySortFields<T> = {
  createdAt: (entry: T) => string;
  title: (entry: T) => string;
  /** La dernière activité (#146 Biblio) — absente, « activite » retombe sur l'ajout. */
  activityAt?: (entry: T) => string;
  /** La date de parution (#357) — absente de la liste, tout le monde est « sans date ». */
  publishedDate?: (entry: T) => string | null;
};

export function sortEntriesBy<T>(entries: readonly T[], option: EntrySortOption, get: EntrySortFields<T>): T[] {
  const sorted = [...entries];
  const dateOf = option === "activite" && get.activityAt ? get.activityAt : get.createdAt;
  const publishedDateOf = get.publishedDate ?? (() => null);
  sorted.sort((left, right) => {
    switch (option) {
      case "titre":
        return byTitle(get.title(left), get.title(right));
      case "titre-inverse":
        return byTitle(get.title(right), get.title(left));
      case "parution":
      case "parution-ancienne": {
        const leftDate = publishedDateOf(left);
        const rightDate = publishedDateOf(right);
        // Sans date : en bas, quel que soit le sens.
        if (leftDate === null || rightDate === null) {
          if (leftDate !== rightDate) return leftDate === null ? 1 : -1;
          return byTitle(get.title(left), get.title(right));
        }
        const byDate = option === "parution" ? byIsoDate(rightDate, leftDate) : byIsoDate(leftDate, rightDate);
        return byDate || byTitle(get.title(left), get.title(right));
      }
      case "ajout-ancien":
        return byIsoDate(dateOf(left), dateOf(right)) || byTitle(get.title(left), get.title(right));
      default: // « ajout » et « activite » : la plus récente d'abord
        return byIsoDate(dateOf(right), dateOf(left)) || byTitle(get.title(left), get.title(right));
    }
  });
  return sorted;
}

/**
 * Le même tri sur des enveloppes `{ entry }` — l'index de recherche (#333,
 * item 6) : normalisé UNE fois par liste, il se retrie sans renormaliser
 * quand l'ordre change, avec les champs de l'entrée enveloppée.
 */
export function sortWrappedEntriesBy<T, Wrapped extends { entry: T }>(
  items: readonly Wrapped[],
  option: EntrySortOption,
  get: EntrySortFields<T>,
): Wrapped[] {
  const { activityAt, publishedDate } = get;
  return sortEntriesBy(items, option, {
    createdAt: (item) => get.createdAt(item.entry),
    title: (item) => get.title(item.entry),
    activityAt: activityAt && ((item) => activityAt(item.entry)),
    publishedDate: publishedDate && ((item) => publishedDate(item.entry)),
  });
}
