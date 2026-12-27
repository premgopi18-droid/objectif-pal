import { pluralize } from "@/lib/locale";
import type { OwnBookState, SeriesSummary } from "@/lib/search/library-search";

/**
 * Les textes de la recherche (#382, specs §12) — la partie PURE : libellés
 * d'état, compteurs, aides. Le composant pose, il ne formule pas ; les
 * pluriels et les nombres passent par `lib/locale.ts` (§4.18).
 */

/** Le champ de chaque liste de ses propres livres : ce qu'il fouille, dit dans l'aide. */
export const OWN_BOOKS_SEARCH_PLACEHOLDER = "Titre, série, auteur, éditeur ou code…";

export const SERIES_SEARCH_PLACEHOLDER = "Série ou éditeur…";

/**
 * D'où l'on ouvre la loupe (`?depuis=`) : le chemin du retour. La PWA iOS
 * n'a pas de bouton retour système (review #385, S3). Toute autre valeur
 * retombe sur la Biblio — l'URL est un identifiant opaque, gelé (§4.18).
 */
export const SEARCH_ORIGINS = {
  bibliotheque: { href: "/bibliotheque", label: "Bibliothèque" },
  journal: { href: "/journal", label: "Journal" },
} as const;

export type SearchOrigin = keyof typeof SEARCH_ORIGINS;

export const parseSearchOrigin = (raw: unknown): SearchOrigin => (raw === "journal" ? "journal" : "bibliotheque");

/** « Retour à la bibliothèque » — le libellé accessible du lien de retour. */
export const backLinkLabel = (origin: SearchOrigin): string => `Retour : ${SEARCH_ORIGINS[origin].label}`;

export const LIBRARY_SEARCH_COPY = {
  title: "Recherche",
  entryLabel: "Rechercher dans tous mes livres",
  fieldLabel: "Rechercher dans tous mes livres",
  intro: "Tous tes livres d'un coup : la pile, les lus, les emprunts — sur ton appareil, instantané.",
  emptyQuery:
    "Cherche un titre, une série, un auteur (« guarnido »), un éditeur (« dargaud ») ou colle un ISBN, avec ou sans tirets.",
  showMore: "Voir plus",
  loadError: "Impossible de charger tes livres — réessaie.",
  sessionExpired: "Session expirée — reconnecte-toi.",
} as const;

/** La pastille d'état, dans le vêtement de `Badge`. */
export const OWN_BOOK_STATE_BADGES: Record<
  OwnBookState,
  { label: string; badge: "reading" | "pile" | "done" | "abandoned" | "idle" }
> = {
  reading: { label: "En cours", badge: "reading" },
  pile: { label: "Dans ta pile", badge: "pile" },
  read: { label: "Lu", badge: "done" },
  owned: { label: "Dans ta biblio", badge: "idle" },
  "borrowed-read": { label: "Lu · emprunt", badge: "abandoned" },
  borrowed: { label: "Emprunt", badge: "abandoned" },
  disposed: { label: "Cédé", badge: "abandoned" },
};

/** « 12 résultats » — l'annonce polie des lecteurs d'écran, au-dessus de la liste. */
export const resultCountLabel = (count: number): string => pluralize(count, "résultat");

/** « Rien pour « zelda » dans tes livres. » */
export const noResultMessage = (query: string): string => `Rien pour « ${query.trim()} » dans tes livres.`;

/** La ligne d'une série trouvée : « 3 lus · 2 dans ta pile ». */
export function seriesSummaryLine(summary: SeriesSummary): string {
  const parts = [pluralize(summary.read, "lu")];
  if (summary.pile > 0) parts.push(`${pluralize(summary.pile, "tome", "tomes")} dans ta pile`);
  return parts.join(" · ");
}

/** « 2 tomes correspondent ». */
export const matchingVolumesLabel = (count: number): string =>
  pluralize(count, "tome correspond", "tomes correspondent");

/** Le libellé accessible d'une ligne de série. */
export const seriesRowLabel = (name: string): string => `Série · ${name}`;
