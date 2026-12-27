/**
 * L'anti-troncature PostgREST (issue #178, epic #182).
 *
 * PostgREST plafonne toute réponse à `max_rows = 1000` (config.toml) et
 * tronque SANS ERREUR : une requête de liste sans `.range()` rend
 * silencieusement les 1 000 premières lignes. En solo on est loin du seuil ;
 * à l'ouverture, `reading_events` (2-3 lignes par lecture) le franchit en
 * premier — et un export « toutes mes données » amputé sans le dire trahit la
 * promesse du §4.10.
 *
 * `fetchAllRows` boucle par pages de `POSTGREST_MAX_ROWS` jusqu'à une page
 * incomplète — le seul signal fiable de fin (le patron de fetchSeriesCatalog).
 *
 * Limite assumée : c'est une pagination par OFFSET — des écritures concurrentes
 * peuvent décaler une ligne d'une page à l'autre. Les consommateurs (export,
 * stats) lisent des données de l'utilisateur courant, triées sur des clés
 * stables, pendant qu'il regarde son écran : le risque réel est nul, et un
 * doublon vaut toujours mieux qu'une amputation silencieuse.
 */

/**
 * En phase avec `max_rows` — jamais recopié ailleurs. `supabase/config.toml`
 * ne règle que le LOCAL : la valeur de prod (1 000, lue par l'API de gestion le
 * 27/12/2026) est vérifiée chaque jour par `max-rows.integration.test.ts`
 * (#377). Si la prod descendait sous cette constante, chaque page « pleine »
 * paraîtrait incomplète et TOUTES les listes seraient tronquées en silence.
 */
export const POSTGREST_MAX_ROWS = 1000;

/** `maxRows` : s'arrêter dès ce nombre de lignes (une fenêtre, pas tout). */
export type FetchAllRowsOptions = { maxRows?: number };

/**
 * Plafond de sécurité (review #186) : 200 000 lignes, très au-delà de tout
 * compte réel — un fetcher qui rendrait indéfiniment des pages pleines doit
 * échouer bruyamment, pas tourner jusqu'au timeout facturé de la fonction.
 */
const MAX_PAGES = 200;

export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  { maxRows = Number.POSITIVE_INFINITY }: FetchAllRowsOptions = {},
): Promise<T[]> {
  // Un plafond invalide (NaN, négatif, fractionnaire) est un bug d'appelant :
  // le laisser passer rendrait une liste vide ou une boucle de pages vides.
  if (maxRows !== Number.POSITIVE_INFINITY && !(Number.isInteger(maxRows) && maxRows >= 0)) {
    throw new Error(`fetchAllRows : maxRows invalide (${maxRows})`);
  }
  const rows: T[] = [];
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    const from = rows.length;
    // Une page ne demande jamais plus que le plafond serveur, ni plus que le
    // reste de la fenêtre : c'est ce qui rend « page incomplète = fin » fiable.
    const size = Math.min(POSTGREST_MAX_ROWS, maxRows - from);
    if (size <= 0) return rows;
    const page = await fetchPage(from, from + size - 1);
    rows.push(...page);
    if (page.length < size) return rows;
  }
  throw new Error(`fetchAllRows : plus de ${MAX_PAGES} pages — fetcher suspect ou volume anormal`);
}

/** Une page telle que la rend le client Supabase : des lignes, ou une erreur. */
export type PageResponse<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** L'erreur d'une page, distinguée de toute autre exception (cf. fetchAllRowsOrError). */
class PageFetchError extends Error {}

/**
 * `fetchAllRows` pour une page serveur qui veut GARDER sa forme `{ data, error }`
 * (#377) : l'appelant passe la requête Supabase telle quelle, bornée par
 * `.range(from, to)` et triée sur une clé stable, et reçoit soit toutes les
 * lignes, soit la première erreur de page — jamais un résultat partiel.
 *
 * Seule l'erreur PostgREST d'une page est convertie : toute autre exception
 * (dont les signaux internes de Next, que le client de session peut lever en
 * lisant les cookies) remonte telle quelle.
 */
export async function fetchAllRowsOrError<T>(
  fetchPage: (from: number, to: number) => PageResponse<T>,
  options: FetchAllRowsOptions = {},
): Promise<{ data: T[]; error: null } | { data: null; error: { message: string } }> {
  try {
    const data = await fetchAllRows(async (from, to) => {
      const { data: page, error } = await fetchPage(from, to);
      if (error) throw new PageFetchError(error.message);
      return page ?? [];
    }, options);
    return { data, error: null };
  } catch (error) {
    if (error instanceof PageFetchError) return { data: null, error: { message: error.message } };
    throw error;
  }
}

/**
 * La pagination PAR CLÉ (review 2 de #379), pour les lectures où une ligne
 * manquée coûte cher — la purge, qui supprimerait une couverture vivante.
 * L'offset saute une ligne quand une autre sort de l'ensemble entre deux pages
 * (un compte supprimé en cascade, par exemple) ; ici chaque page reprend APRÈS
 * la dernière clé lue (`.gt(clé, dernière)`), triée sur cette clé UNIQUE —
 * rien ne se décale. L'appelant trie et filtre sur la même clé que `keyOf`.
 */
export async function fetchAllRowsByKey<T>(
  fetchPage: (afterKey: string | null, pageSize: number) => PageResponse<T>,
  keyOf: (row: T) => string,
): Promise<{ data: T[]; error: null } | { data: null; error: { message: string } }> {
  const rows: T[] = [];
  let afterKey: string | null = null;
  for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
    const { data: page, error } = await fetchPage(afterKey, POSTGREST_MAX_ROWS);
    if (error) return { data: null, error: { message: error.message } };
    const pageRows = page ?? [];
    rows.push(...pageRows);
    if (pageRows.length < POSTGREST_MAX_ROWS) return { data: rows, error: null };
    afterKey = keyOf(pageRows[pageRows.length - 1]);
  }
  throw new Error(`fetchAllRowsByKey : plus de ${MAX_PAGES} pages — fetcher suspect ou volume anormal`);
}
