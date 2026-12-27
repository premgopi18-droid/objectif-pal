/**
 * Le provider Google Books — les couvertures (la BnF n'en fournit pas) et les
 * romans étrangers. ⚠️ La clé est OBLIGATOIRE : 429 systématique sans clé,
 * même depuis une IP résidentielle (mesuré, specs §5.2). Sans clé configurée,
 * le provider se déclare simplement muet et la cascade continue.
 */

import { normalizeIsbn } from "@/lib/resolution/barcode-router";
import { consumeGlobalQuota } from "@/lib/resolution/global-quota";
import {
  PROVIDER_REQUEST_TIMEOUT_MILLISECONDS,
  HTTP_TOO_MANY_REQUESTS,
  ProviderUnavailableError,
  formatAuthorList,
  unavailableFromResponse,
} from "@/lib/resolution/types";

const GOOGLE_BOOKS_ENDPOINT = "https://www.googleapis.com/books/v1/volumes";

export type GoogleBooksRecord = {
  title: string | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  categories: string[] | null;
  volumeId: string;
  /** `publishedDate` brut (#357) : `2021`, `2021-02`, `2021-02-04` ou même avec heure et fuseau (Gallimard). */
  publishedDate: string | null;
};

/** Les volumes demandés par recherche catalogue (#383) : un tap, une page. */
export const GOOGLE_BOOKS_CATALOG_SEARCH_LIMIT = 10;

/** Un livre trouvé par la recherche catalogue — toujours avec un ISBN valide. */
export type GoogleBooksSearchBook = Omit<GoogleBooksRecord, "categories" | "volumeId"> & { isbn: string; title: string };

type VolumeInfo = {
  industryIdentifiers?: { type?: string; identifier?: string }[];
  title?: string;
  authors?: string[];
  publisher?: string;
  pageCount?: number;
  categories?: string[];
  publishedDate?: string;
  imageLinks?: { thumbnail?: string; smallThumbnail?: string };
};

const thumbnailOf = (info: VolumeInfo): string | null => {
  const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null;
  return thumbnail ? thumbnail.replace(/^http:/, "https:") : null;
};

/**
 * Parse la recherche catalogue (#383) — exporté pour être testé sans réseau.
 * L'ISBN-13 d'abord, l'ISBN-10 converti sinon ; un volume sans ISBN valide
 * (numérisations, périodiques) est écarté, comme ailleurs.
 */
export function parseGoogleBooksSearch(payload: unknown): GoogleBooksSearchBook[] {
  const items = (payload as { items?: { volumeInfo?: VolumeInfo }[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  const books: GoogleBooksSearchBook[] = [];
  for (const item of items) {
    const info = item.volumeInfo ?? {};
    const identifiers = info.industryIdentifiers ?? [];
    const isbn =
      normalizeIsbn(identifiers.find((entry) => entry.type === "ISBN_13")?.identifier) ??
      normalizeIsbn(identifiers.find((entry) => entry.type === "ISBN_10")?.identifier);
    const title = info.title?.trim();
    if (!isbn || !title) continue;
    books.push({
      isbn,
      title,
      authors: info.authors && info.authors.length > 0 ? formatAuthorList(info.authors) : null,
      publisher: info.publisher ?? null,
      pageCount: info.pageCount ?? null,
      coverUrl: thumbnailOf(info),
      publishedDate: info.publishedDate ?? null,
    });
  }
  return books;
}

export type GoogleBooksProvider = ReturnType<typeof createGoogleBooksProvider>;

export function createGoogleBooksProvider(
  apiKey: string | undefined = process.env.GOOGLE_BOOKS_API_KEY,
  fetchImplementation: typeof fetch = fetch,
  // Le quota GLOBAL (#175) — 1 000 req/jour pour LA clé, partagée par tous :
  // consommé avant chaque appel HTTP, injectable pour les tests.
  consumeQuota: () => Promise<boolean> = () => consumeGlobalQuota("google_books_daily"),
) {
  return {
    /** Une clé est configurée — sans elle, le provider est muet. */
    isEnabled: (): boolean => Boolean(apiKey),

    /** Fiche par ISBN. `null` = introuvable OU pas de clé configurée. */
    async resolveIsbn(isbn: string): Promise<GoogleBooksRecord | null> {
      if (!apiKey) return null;
      if (!(await consumeQuota())) {
        throw new ProviderUnavailableError("Google Books", "quota global quotidien épuisé");
      }

      const url = `${GOOGLE_BOOKS_ENDPOINT}?q=isbn:${isbn}&key=${apiKey}`;
      const response = await fetchImplementation(url, {
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      // Panne ≠ absence (#175) : throttle ou erreur serveur = source
      // indisponible, pas un verdict sur le livre.
      if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) {
        throw unavailableFromResponse("Google Books", response);
      }
      if (!response.ok) throw new Error(`Google Books : HTTP ${response.status}`);

      const payload = (await response.json()) as {
        totalItems?: number;
        items?: { id: string; volumeInfo?: VolumeInfo }[];
      };
      const item = payload.items?.[0];
      if (!payload.totalItems || !item) return null;

      const info = item.volumeInfo ?? {};
      return {
        title: info.title ?? null,
        authors: info.authors?.join(", ") ?? null,
        publisher: info.publisher ?? null,
        pageCount: info.pageCount ?? null,
        // Mesuré (specs §5.4) : la couverture manque souvent sur la VF — nullable assumé.
        coverUrl: thumbnailOf(info),
        categories: info.categories ?? null,
        volumeId: item.id,
        publishedDate: info.publishedDate ?? null,
      };
    },

    /**
     * La recherche catalogue « Chercher plus loin » (#383) — au TAP seulement,
     * jamais à la frappe (décision de Prem, specs §4.21) : chaque appel coûte
     * une unité des 900 quotidiens PARTAGÉS avec le scan. La route a déjà
     * consommé le sous-plafond de la recherche ; ici, le quota de la clé, comme
     * `resolveIsbn`. `[]` sans clé configurée.
     */
    async searchBooks(query: string): Promise<GoogleBooksSearchBook[]> {
      if (!apiKey) return [];
      if (!(await consumeQuota())) {
        throw new ProviderUnavailableError("Google Books", "quota global quotidien épuisé");
      }
      const params = new URLSearchParams({
        q: query,
        printType: "books",
        maxResults: String(GOOGLE_BOOKS_CATALOG_SEARCH_LIMIT),
        key: apiKey,
      });
      const response = await fetchImplementation(`${GOOGLE_BOOKS_ENDPOINT}?${params.toString()}`, {
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) {
        throw unavailableFromResponse("Google Books", response);
      }
      if (!response.ok) throw new Error(`Google Books (catalogue) : HTTP ${response.status}`);
      return parseGoogleBooksSearch(await response.json());
    },
  };
}
