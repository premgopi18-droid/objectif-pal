/**
 * Le provider Inventaire.io — couvertures par ISBN (specs §5.4, décision du
 * 19/07/2026). Projet ouvert (données CC0), images communautaires hébergées
 * chez eux, API sans clé. Point fort mesuré : le fonds FRANCOPHONE (BD, manga
 * VF) — c'est une communauté française. Association à petite infra : le
 * timeout partagé et la dégradation douce de la cascade s'appliquent comme
 * partout.
 */

import { INTERNALIZED_COVER_MAX_DIMENSION } from "@/lib/books/cover-photo";
import { normalizePartialDate } from "@/lib/books/published-date";
import { OUTBOUND_USER_AGENT, PROVIDER_REQUEST_TIMEOUT_MILLISECONDS, HTTP_TOO_MANY_REQUESTS, unavailableFromResponse } from "@/lib/resolution/types";

const INVENTAIRE_ORIGIN = "https://inventaire.io";

/**
 * Largeur demandée à leur redimensionneur — LA constante du rapatriement
 * (`INTERNALIZED_COVER_MAX_DIMENSION`, importée) : l'affichage plafonne à
 * 96×144 CSS (192-288 px retina), on ne stocke jamais plus grand.
 */
const INVENTAIRE_RESIZED_SIZE = INTERNALIZED_COVER_MAX_DIMENSION;

/** Le chemin nu d'une image d'entité (`/img/entities/<hash>`), tel que rendu par leur API. */
const BARE_ENTITY_IMAGE_PATH = /^\/img\/entities\/([0-9a-f]+)$/;

/**
 * La variante redimensionnée d'une URL d'entité nue, ou null si l'URL n'a pas
 * cette forme. Mesuré le 12/09/2026 : leur cache de fichiers pleine taille
 * sert des 200 image/webp de 0 octet (empoisonnés depuis le 20/08, immutables
 * un an), alors que le redimensionneur régénère depuis la source — la variante
 * est donc le chemin FIABLE, l'URL nue le repli.
 * Une seule règle : scripts/covers-internalize.mts l'importe (audit #274).
 */
export function resizedInventaireVariant(absoluteUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(absoluteUrl);
  } catch {
    return null;
  }
  if (parsed.origin !== INVENTAIRE_ORIGIN) return null;
  const match = parsed.pathname.match(BARE_ENTITY_IMAGE_PATH);
  if (!match) return null;
  return `${INVENTAIRE_ORIGIN}/img/entities/${INVENTAIRE_RESIZED_SIZE}x${INVENTAIRE_RESIZED_SIZE}/${match[1]}`;
}

export type InventaireProvider = ReturnType<typeof createInventaireProvider>;

/** L'entité ÉDITION d'un ISBN, telle que `by-uris` la rend — ce qu'on en lit. */
type EditionEntity = { image?: { url?: string }; claims?: Record<string, unknown[]> };

/** La propriété Wikidata « date de publication », que porte l'édition. */
const PUBLICATION_DATE_CLAIM = "wdt:P577";

export function createInventaireProvider(fetchImplementation: typeof fetch = fetch) {
  // Une requête par ISBN, partagée entre l'image et la date (#361) : au scan,
  // la date ne coûte pas d'appel de plus quand la chaîne couverture est déjà
  // passée par Inventaire. Une panne n'est pas retenue — la suivante retente.
  const editions = new Map<string, Promise<EditionEntity | null>>();

  async function fetchEdition(isbn: string): Promise<EditionEntity | null> {
    const response = await fetchImplementation(
      `${INVENTAIRE_ORIGIN}/api/entities/by-uris?uris=isbn:${isbn}`,
      { headers: { "User-Agent": OUTBOUND_USER_AGENT }, signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS) },
    );
    // 400 = ISBN que l'API juge invalide (clé de contrôle) : « introuvable »,
    // pas une panne — la cascade continue sans bruit.
    if (response.status === 400 || response.status === 404) return null;
    // Panne ≠ absence (#175) : un 429 se rattrape en attendant (#361).
    if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) throw unavailableFromResponse("Inventaire", response);
    if (!response.ok) throw new Error(`Inventaire : HTTP ${response.status}`);
    const payload = (await response.json()) as { entities?: Record<string, EditionEntity> };
    return Object.values(payload.entities ?? {})[0] ?? null;
  }

  function edition(isbn: string): Promise<EditionEntity | null> {
    const known = editions.get(isbn);
    if (known) return known;
    const pending = fetchEdition(isbn);
    editions.set(isbn, pending);
    pending.catch(() => editions.delete(isbn));
    return pending;
  }

  return {
    /**
     * La date de publication de l'édition (#361), ISO partiel, ou null. Mesuré
     * le 06/12/2026 : souvent au jour sur le manga et la BD VF récents.
     */
    async findPublishedDateByIsbn(isbn: string): Promise<string | null> {
      const claim = (await edition(isbn))?.claims?.[PUBLICATION_DATE_CLAIM]?.[0];
      return normalizePartialDate(claim);
    },

    /** L'URL de couverture pour un ISBN, ou null. */
    async findCoverByIsbn(isbn: string): Promise<string | null> {
      const imageUrl = (await edition(isbn))?.image?.url;
      if (!imageUrl) return null;
      // L'API rend un chemin relatif (`/img/entities/<hash>`) — mesuré le 19/07/2026.
      const absoluteUrl = imageUrl.startsWith("http") ? imageUrl : `${INVENTAIRE_ORIGIN}${imageUrl}`;

      // Vérifier L'IMAGE, pas la métadonnée (#158, vu en prod) : Inventaire
      // liste parfois une image qui répond 200 image/webp… de 0 octet. Sans ce
      // HEAD, la cascade — réparation #157 comprise — re-choisissait la même
      // URL fantôme pour toujours. Vide ou morte → null, le cran suivant joue.
      // La variante redimensionnée passe en premier (12/09/2026) : elle
      // régénère depuis la source, là où le fichier pleine taille peut être
      // un vide caché immutable.
      const resizedUrl = resizedInventaireVariant(absoluteUrl);
      for (const candidateUrl of resizedUrl ? [resizedUrl, absoluteUrl] : [absoluteUrl]) {
        try {
          const image = await fetchImplementation(candidateUrl, {
            method: "HEAD",
            headers: { "User-Agent": OUTBOUND_USER_AGENT },
            signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
          });
          if (image.ok && image.headers.get("content-length") !== "0") return candidateUrl;
        } catch {
          // Candidat injoignable : le suivant joue.
        }
      }
      return null;
    },
  };
}
