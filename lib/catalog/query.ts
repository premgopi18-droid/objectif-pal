/**
 * La requête de la recherche catalogue (#383) — ce qui part vers les sources.
 * Client-safe : l'écran applique les MÊMES bornes avant d'appeler (une frappe
 * trop courte ne coûte pas un tick de quota).
 */

/**
 * 3 à 100 caractères. Sous 3, toutes les sources rendent du bruit ; au-delà
 * de 100, ce n'est plus un titre. Les RPC SQL bornent de leur côté (elles ne
 * font confiance à personne), à 200 APRÈS normalisation : unaccent dilate
 * certains caractères (œ → oe), une requête acceptée ici ne doit pas y échouer.
 */
export const CATALOG_QUERY_LENGTH = { minimum: 3, maximum: 100 } as const;

/**
 * Le minimum de lettres ou de chiffres (review #391, I1) : « ... » ou « 📚📚📚 »
 * passent la borne de longueur mais ne cherchent rien — côté SQL, sans
 * trigramme, l'index était parcouru en entier. Les RPC ont le même garde-fou.
 */
export const CATALOG_QUERY_MINIMUM_ALPHANUMERICS = 3;

/** Les caractères de contrôle (C0, DEL, C1) : jamais utiles, parfois piégeux dans une URL ou un log. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * Normalise une frappe : NFC, contrôles retirés, espaces réduits. `null` hors
 * bornes ou sans trois lettres ou chiffres — l'appelant ne lance alors rien.
 * La casse et les accents sont conservés : chaque source a sa propre
 * insensibilité (unaccent en SQL, la BnF et OpenLibrary nativement).
 */
export function normalizeCatalogQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const query = raw.normalize("NFC").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
  const length = [...query].length;
  if (length < CATALOG_QUERY_LENGTH.minimum || length > CATALOG_QUERY_LENGTH.maximum) return null;
  const alphanumerics = query.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return alphanumerics >= CATALOG_QUERY_MINIMUM_ALPHANUMERICS ? query : null;
}
