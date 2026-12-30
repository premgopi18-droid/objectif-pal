import { formatNumber, pluralize } from "@/lib/locale";
import { LOAN_COPY } from "@/lib/loans/copy";
import type { OwnBookState, SeriesSummary } from "@/lib/search/library-search";

/**
 * Les textes de la recherche (#382, specs §12) — la partie PURE : libellés
 * d'état, compteurs, aides. Le composant pose, il ne formule pas ; les
 * pluriels et les nombres passent par `lib/locale.ts` (§4.18).
 */

/** Le champ de chaque liste de ses propres livres : ce qu'il fouille, dit dans l'aide. */
export const OWN_BOOKS_SEARCH_PLACEHOLDER = "Titre, série, auteur, éditeur ou code…";

export const SERIES_SEARCH_PLACEHOLDER = "Série ou éditeur…";

/** La phrase d'accueil de la loupe ouverte depuis ses listes : ses livres d'abord, puis les catalogues (#383). */
const OWN_BOOKS_FIRST_INTRO = "Tes livres d'abord, sur ton appareil — puis les catalogues, pour ceux que tu n'as pas encore.";

/**
 * D'où l'on ouvre la loupe (`?depuis=`) : le chemin du retour et la phrase
 * d'accueil. La PWA iOS n'a pas de bouton retour système (review #385, S3).
 * Toute autre valeur retombe sur la Biblio — l'URL est un identifiant opaque,
 * gelé (§4.18). Le Scanner y envoie le livre sans code-barres (#383).
 */
export const SEARCH_ORIGINS = {
  bibliotheque: { href: "/bibliotheque", label: "Bibliothèque", intro: OWN_BOOKS_FIRST_INTRO },
  journal: { href: "/journal", label: "Journal", intro: OWN_BOOKS_FIRST_INTRO },
  scanner: { href: "/", label: "Scanner", intro: "Pas de code-barres : trouve l'édition, l'app fait le reste." },
} as const;

export type SearchOrigin = keyof typeof SEARCH_ORIGINS;

export const parseSearchOrigin = (raw: unknown): SearchOrigin =>
  typeof raw === "string" && Object.hasOwn(SEARCH_ORIGINS, raw) ? (raw as SearchOrigin) : "bibliotheque";

/** « Retour à la bibliothèque » — le libellé accessible du lien de retour. */
export const backLinkLabel = (origin: SearchOrigin): string => `Retour : ${SEARCH_ORIGINS[origin].label}`;

export const LIBRARY_SEARCH_COPY = {
  title: "Recherche",
  entryLabel: "Rechercher dans tous mes livres",
  fieldLabel: "Rechercher dans tous mes livres",
  emptyQuery:
    "Cherche un titre, une série, un auteur (« guarnido »), un éditeur (« dargaud ») ou colle un ISBN, avec ou sans tirets.",
  /** Le titre de la première section : ses propres livres, avant le catalogue (#383). */
  ownBooksSection: "Ta bibliothèque",
  showMore: "Voir plus",
  loadError: "Impossible de charger tes livres — réessaie.",
  sessionExpired: "Session expirée — reconnecte-toi.",
} as const;

/** La pastille d'état, dans le vêtement de `Badge`. */
export const OWN_BOOK_STATE_BADGES: Record<
  OwnBookState,
  { label: string; badge: "reading" | "pile" | "done" | "abandoned" | "idle" | "wish" }
> = {
  reading: { label: "En cours", badge: "reading" },
  pile: { label: "Dans ta pile", badge: "pile" },
  read: { label: "Lu", badge: "done" },
  owned: { label: "Dans ta biblio", badge: "idle" },
  "on-loan": { label: LOAN_COPY.badge, badge: "idle" },
  wish: { label: "♡ Envie", badge: "wish" },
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

/**
 * Les listes de ses livres rendues par fenêtres (#333, item 5 — Biblio, Pile) :
 * « Voir plus », comme la loupe, puisque les lignes sont déjà sur l'appareil
 * (« Charger plus » reste au Journal, qui va réellement les chercher).
 */
export const OWN_BOOKS_LIST_COPY = {
  showMore: (hiddenCount: number) => `Voir plus (${pluralize(hiddenCount, "livre restant", "livres restants")})`,
  /** Annoncé aux lecteurs d'écran après « Voir plus » : la liste a grandi sous le bouton. */
  shown: (shownCount: number, totalCount: number) =>
    `${pluralize(shownCount, "livre affiché", "livres affichés")} sur ${formatNumber(totalCount)}`,
};
