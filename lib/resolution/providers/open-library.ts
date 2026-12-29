/**
 * Le provider OpenLibrary — couvertures par ISBN, gratuit et SANS clé, hotlink
 * accepté (specs §5.4, décision du 19/07/2026). Couverture réelle mesurée :
 * bonne sur les romans, correcte sur le manga VF, variable sur la BD.
 *
 * Depuis #277 (lot E), aussi la recherche des **autres éditions** d'une œuvre
 * par titre + auteur : OpenLibrary modélise l'œuvre (`/works/…`) et ses
 * éditions, chacune avec ses couvertures (`covers[]`, ids), son éditeur et sa
 * date. C'est la seule réponse gratuite au livre dont l'ISBN n'a d'image nulle
 * part — réédition, intégrale, collector — et au livre sans code-barres.
 */

import { normalizeFreeTextDate, withoutFillerFirstDay } from "@/lib/books/published-date";
import { APP_LANG } from "@/lib/locale";
import { normalizeIsbn } from "@/lib/resolution/barcode-router";
import {
  OUTBOUND_USER_AGENT,
  PROVIDER_REQUEST_TIMEOUT_MILLISECONDS,
  HTTP_TOO_MANY_REQUESTS,
  ProviderUnavailableError,
  formatAuthorList,
  unavailableFromResponse,
} from "@/lib/resolution/types";
import { compareIsoDates } from "@/lib/dates";

const OPEN_LIBRARY_COVER_ENDPOINT = "https://covers.openlibrary.org/b/isbn";
const OPEN_LIBRARY_COVER_BY_ID_ENDPOINT = "https://covers.openlibrary.org/b/id";
const OPEN_LIBRARY_API = "https://openlibrary.org";

/** Bornes de la recherche d'éditions : œuvres consultées, éditions lues par œuvre. */
export const EDITION_SEARCH_LIMITS = { works: 3, editionsPerWork: 20 } as const;

/** Une édition sœur, avec de quoi l'étiqueter honnêtement (« Autre édition · Gallimard 2015 »). */
export type EditionCover = {
  coverUrl: string;
  workTitle: string | null;
  publisher: string | null;
  year: string | null;
  isbn13: string | null;
};

type SearchDoc = { key?: string; title?: string; cover_i?: number; edition_count?: number };
type EditionEntry = {
  covers?: number[];
  publishers?: string[];
  publish_date?: string;
  isbn_13?: string[];
};

/** L'année dans une date OpenLibrary en forme libre (« Feb 04, 2021 », « 22/12/2007 », « 2015 »). */
const yearOf = (publishDate: string | undefined): string | null => publishDate?.match(/\b(1[5-9]\d{2}|20\d{2})\b/)?.[1] ?? null;

const coverUrlForId = (coverId: number) => `${OPEN_LIBRARY_COVER_BY_ID_ENDPOINT}/${coverId}-L.jpg`;

/** Les œuvres demandées par recherche catalogue (#383) — mesuré 1,1-2,5 s. */
export const OPEN_LIBRARY_CATALOG_SEARCH_LIMIT = 10;

/**
 * Les champs de la recherche catalogue : l'œuvre, et sous `editions` la
 * MEILLEURE édition pour la langue demandée — OpenLibrary la choisit lui-même
 * avec `lang=fr` (mesuré : « Seul sur Mars », Bragelonne, pour « The Martian »).
 */
const CATALOG_SEARCH_FIELDS = [
  "key",
  "title",
  "author_name",
  "editions",
  "editions.key",
  "editions.title",
  "editions.isbn",
  "editions.publisher",
  "editions.publish_date",
  "editions.cover_i",
].join(",");

/** Un livre trouvé par la recherche catalogue — l'ÉDITION, jamais l'œuvre seule. */
export type OpenLibrarySearchBook = {
  isbn: string;
  title: string;
  authors: string | null;
  publisher: string | null;
  publishedDate: string | null;
  coverUrl: string | null;
};

type CatalogEditionDoc = {
  title?: string;
  isbn?: string[];
  publisher?: string[];
  publish_date?: string[];
  cover_i?: number;
};
type CatalogWorkDoc = { title?: string; author_name?: string[]; editions?: { docs?: CatalogEditionDoc[] } };

/** L'ISBN d'une édition : un ISBN-13 valide d'abord, sinon un ISBN-10 converti. */
const editionIsbn = (isbns: readonly string[] | undefined): string | null => {
  const valid = (isbns ?? []).map((isbn) => ({ raw: isbn.replace(/[\s-]/g, ""), ean13: normalizeIsbn(isbn) }));
  return valid.find((isbn) => isbn.ean13 && isbn.raw.length === 13)?.ean13 ?? valid.find((isbn) => isbn.ean13)?.ean13 ?? null;
};

/**
 * Parse la recherche catalogue (#383) — exporté pour être testé sur une
 * réponse réelle. Une œuvre sans édition à ISBN valide est écartée (mesuré :
 * les vieilles notices numérisées n'en ont pas) ; la couverture est celle de
 * l'ÉDITION seulement — celle de l'œuvre est souvent l'édition originale
 * (« The Martian »), elle mentirait sur le livre qu'on ajoute.
 */
export function parseOpenLibraryBookSearch(payload: unknown): OpenLibrarySearchBook[] {
  const docs = (payload as { docs?: CatalogWorkDoc[] } | null)?.docs;
  if (!Array.isArray(docs)) return [];
  const books: OpenLibrarySearchBook[] = [];
  for (const work of docs) {
    const edition = work.editions?.docs?.[0];
    const isbn = editionIsbn(edition?.isbn);
    const title = (edition?.title ?? work.title)?.trim();
    if (!edition || !isbn || !title) continue;
    const authors = (work.author_name ?? []).map((name) => name.trim()).filter(Boolean);
    books.push({
      isbn,
      title,
      authors: authors.length > 0 ? formatAuthorList(authors) : null,
      publisher: edition.publisher?.[0]?.trim() || null,
      // Un 1er y est le plus souvent un remplissage (review #362) : il ne vaut que le mois.
      publishedDate: withoutFillerFirstDay(normalizeFreeTextDate(edition.publish_date?.[0])),
      coverUrl: edition.cover_i && edition.cover_i > 0 ? coverUrlForId(edition.cover_i) : null,
    });
  }
  return books;
}

export type OpenLibraryProvider = ReturnType<typeof createOpenLibraryProvider>;

export function createOpenLibraryProvider(fetchImplementation: typeof fetch = fetch) {
  async function getJson<T>(url: string): Promise<T> {
    const response = await fetchImplementation(url, {
      headers: { "User-Agent": OUTBOUND_USER_AGENT },
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
    });
    // Panne ≠ absence (#175) : throttle/5xx = source indisponible, pas un verdict.
    if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) {
      throw unavailableFromResponse("OpenLibrary", response);
    }
    if (!response.ok) throw new Error(`OpenLibrary : HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  return {
    /**
     * La recherche catalogue (#383) : titre OU auteur en texte libre — la
     * pertinence d'OpenLibrary est bonne là où la BnF n'en a pas (l'auteur),
     * et la langue de l'app (`lang`) y choisit l'édition française quand elle existe.
     */
    async searchBooks(query: string): Promise<OpenLibrarySearchBook[]> {
      const params = new URLSearchParams({
        q: query,
        lang: APP_LANG,
        fields: CATALOG_SEARCH_FIELDS,
        limit: String(OPEN_LIBRARY_CATALOG_SEARCH_LIMIT),
      });
      return parseOpenLibraryBookSearch(await getJson<unknown>(`${OPEN_LIBRARY_API}/search.json?${params.toString()}`));
    },

    /**
     * La date de publication d'une édition par ISBN (#361), ISO partiel, ou
     * null. `publish_date` est en forme libre (« Sep 23, 2015 ») : lue par
     * `normalizeFreeTextDate`, qui ne fabrique jamais de mois. Un ISBN
     * inconnu = 404 franc (la redirection vers `/books/…` est suivie).
     */
    async findPublishedDateByIsbn(isbn: string): Promise<string | null> {
      const response = await fetchImplementation(`${OPEN_LIBRARY_API}/isbn/${isbn}.json`, {
        headers: { "User-Agent": OUTBOUND_USER_AGENT },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      if (response.status === 404) return null;
      if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) throw unavailableFromResponse("OpenLibrary", response);
      if (!response.ok) throw new Error(`OpenLibrary : HTTP ${response.status}`);
      const edition = (await response.json()) as { publish_date?: unknown };
      // Un 1er y est le plus souvent un remplissage (review #362) : il ne vaut que le mois.
      return withoutFillerFirstDay(normalizeFreeTextDate(edition.publish_date));
    },

    /**
     * L'URL de couverture pour un ISBN, ou null. `?default=false` transforme
     * l'absence en 404 franc (sinon OpenLibrary rend un GIF 1×1 « blank » —
     * qu'on stockerait comme une vraie couverture).
     */
    async findCoverByIsbn(isbn: string): Promise<string | null> {
      const url = `${OPEN_LIBRARY_COVER_ENDPOINT}/${isbn}-L.jpg`;
      const response = await fetchImplementation(`${url}?default=false`, {
        method: "HEAD",
        headers: { "User-Agent": OUTBOUND_USER_AGENT },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`OpenLibrary : HTTP ${response.status}`);
      // L'URL stockée est SANS `default=false` : vérifiée existante ici, et si
      // l'image disparaissait un jour, un blank vaut mieux qu'un 404 dans <img>.
      return url;
    },

    /**
     * Les couvertures des éditions sœurs d'une œuvre (#277) : une recherche
     * par titre (+ auteur), puis les éditions des premières œuvres trouvées,
     * lues en parallèle. Seules les éditions AVEC image remontent, dédoublonnées
     * par image, ordonnées : œuvre la mieux classée d'abord, puis année
     * décroissante. La couverture de l'œuvre elle-même ferme la liste si
     * aucune édition ne la portait.
     */
    async searchEditionCovers(
      query: { title: string; author: string | null },
      limits: { works?: number; editionsPerWork?: number } = {},
    ): Promise<EditionCover[]> {
      const worksLimit = limits.works ?? EDITION_SEARCH_LIMITS.works;
      const editionsLimit = limits.editionsPerWork ?? EDITION_SEARCH_LIMITS.editionsPerWork;
      const params = new URLSearchParams({
        title: query.title,
        fields: "key,title,cover_i,edition_count",
        limit: String(worksLimit),
      });
      if (query.author) params.set("author", query.author);
      const search = await getJson<{ docs?: SearchDoc[] }>(`${OPEN_LIBRARY_API}/search.json?${params.toString()}`);
      // Borné localement aussi : la limite est envoyée à l'API, mais c'est ici
      // que le nombre d'appels d'éditions se décide.
      const works = (search.docs ?? []).filter((doc): doc is SearchDoc & { key: string } => typeof doc.key === "string").slice(0, worksLimit);
      if (works.length === 0) return [];

      // `allSettled` (review #282) : une œuvre fusionnée/supprimée (404) ou en
      // timeout ne fait pas tomber les autres — on rend le partiel, et on ne
      // jette que si TOUTES ont échoué (la source est alors vraiment en rade).
      const settled = await Promise.allSettled(
        works.map(async (work) => {
          const editions = await getJson<{ entries?: EditionEntry[] }>(`${OPEN_LIBRARY_API}${work.key}/editions.json?limit=${editionsLimit}`);
          const covers: (EditionCover & { coverId: number })[] = [];
          for (const edition of editions.entries ?? []) {
            const coverId = (edition.covers ?? []).find((id) => id > 0);
            if (coverId === undefined) continue;
            covers.push({
              coverId,
              coverUrl: coverUrlForId(coverId),
              workTitle: work.title ?? null,
              publisher: edition.publishers?.[0]?.trim() || null,
              year: yearOf(edition.publish_date),
              isbn13: edition.isbn_13?.[0] ?? null,
            });
          }
          // Année décroissante, les sans-date en dernier — stable sinon.
          covers.sort((a, b) => compareIsoDates(b.year ?? "0", a.year ?? "0"));
          if (work.cover_i && work.cover_i > 0 && !covers.some((cover) => cover.coverId === work.cover_i)) {
            covers.push({ coverId: work.cover_i, coverUrl: coverUrlForId(work.cover_i), workTitle: work.title ?? null, publisher: null, year: null, isbn13: null });
          }
          return covers;
        }),
      );

      const fulfilled = settled.filter((outcome): outcome is PromiseFulfilledResult<(EditionCover & { coverId: number })[]> => outcome.status === "fulfilled");
      if (fulfilled.length === 0) {
        const first = settled.find((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");
        throw first?.reason instanceof Error ? first.reason : new ProviderUnavailableError("OpenLibrary", "éditions injoignables");
      }
      const perWork = fulfilled.map((outcome) => outcome.value);

      const seen = new Set<number>();
      const result: EditionCover[] = [];
      for (const cover of perWork.flat()) {
        if (seen.has(cover.coverId)) continue;
        seen.add(cover.coverId);
        const { coverId: _coverId, ...edition } = cover;
        void _coverId;
        result.push(edition);
      }
      return result;
    },
  };
}
