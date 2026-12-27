/**
 * La requête de la recherche catalogue (#383) — ce qui part vers les sources.
 * Client-safe : l'écran applique les MÊMES bornes avant d'appeler (une frappe
 * trop courte ne coûte pas un tick de quota).
 */

/**
 * 3 à 100 caractères. Sous 3, toutes les sources rendent du bruit ; au-delà
 * de 100, ce n'est plus un titre. Les RPC SQL appliquent les mêmes bornes de
 * leur côté (elles ne font confiance à personne).
 */
export const CATALOG_QUERY_LENGTH = { minimum: 3, maximum: 100 } as const;

/** Les caractères de contrôle (C0, DEL, C1) : jamais utiles, parfois piégeux dans une URL ou un log. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * Normalise une frappe : NFC, contrôles retirés, espaces réduits. `null` hors
 * bornes — l'appelant ne lance alors rien. La casse et les accents sont
 * conservés : chaque source a sa propre insensibilité (unaccent en SQL, la
 * BnF et OpenLibrary nativement).
 */
export function normalizeCatalogQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const query = raw.normalize("NFC").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
  const length = [...query].length;
  return length >= CATALOG_QUERY_LENGTH.minimum && length <= CATALOG_QUERY_LENGTH.maximum ? query : null;
}
