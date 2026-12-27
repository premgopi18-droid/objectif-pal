import { mergeCatalogBooks } from "@/lib/catalog/merge";
import type { CatalogBook, CatalogSearchResponse, CatalogSeries, CatalogSourceName, CatalogSourceStatus } from "@/lib/catalog/types";
import { ProviderUnavailableError } from "@/lib/resolution/types";

/**
 * Les deux temps de la recherche catalogue (#383, specs §4.20) :
 *  - À LA FRAPPE (`searchCatalog`) : ce qui est chez nous (le cache partagé,
 *    les séries GCD) et les deux sources gratuites et sans clé (BnF,
 *    OpenLibrary), en parallèle, chacune sous délai ;
 *  - AU TAP « Chercher plus loin » (`searchCatalogGoogle`) : Google Books
 *    seul, jamais à la frappe — ses 900 appels par jour sont PARTAGÉS avec le
 *    scan de tout le monde (décision de Prem, specs §4.20).
 * Les dépendances sont injectées : l'orchestration se teste sans réseau.
 */

/**
 * Le délai d'UNE source, au-delà duquel elle est déclarée indisponible et la
 * réponse part sans elle. Mesuré le 28/12/2026 : BnF 1,2-2,6 s, OpenLibrary
 * 1,1-2,5 s ; les appels HTTP ont en plus leur propre délai de 4 s
 * (`PROVIDER_REQUEST_TIMEOUT_MILLISECONDS`) — ce filet-ci couvre aussi les RPC.
 */
export const CATALOG_SOURCE_BUDGET_MILLISECONDS = 4500;

export type CatalogSearchDeps = {
  /** Le quota par compte (`catalog_search`) — consommé avant tout appel EXTERNE. */
  allowAccount: () => Promise<boolean>;
  searchKnown: (query: string) => Promise<CatalogBook[]>;
  searchGcdSeries: (query: string) => Promise<CatalogSeries[]>;
  searchBnf: (query: string) => Promise<CatalogBook[]>;
  searchOpenLibrary: (query: string) => Promise<CatalogBook[]>;
  /** Injectable pour les tests ; le délai de production sinon. */
  budgetMilliseconds?: number;
};

export type CatalogSearchOutcome = { kind: "ok"; response: CatalogSearchResponse } | { kind: "rate-limited" };

type Settled<T> = { status: CatalogSourceStatus; value: T };

/**
 * Une source qui ne fait jamais tomber la recherche : erreur ou délai = la
 * source est `unavailable`, la réponse part avec les autres. Jamais l'erreur
 * brute dans le log — la cause d'une TypeError de fetch peut porter l'URL,
 * clé Google Books comprise (le patron de `attempt`, resolve.ts).
 */
async function settle<T>(source: CatalogSourceName, run: () => Promise<T>, empty: T, budgetMilliseconds: number): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderUnavailableError(source, "délai de la recherche dépassé")), budgetMilliseconds);
  });
  try {
    return { status: "ok", value: await Promise.race([run(), deadline]) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[catalogue] source « ${source} » indisponible : ${message}`);
    return { status: "unavailable", value: empty };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * La recherche à la frappe. Ce qui est CHEZ NOUS part tout de suite, en même
 * temps que le quota (gratuit, quelques millisecondes) ; les sources
 * EXTERNES attendent son verdict — le patron de `/api/lookup` (#332).
 */
export async function searchCatalog(query: string, deps: CatalogSearchDeps): Promise<CatalogSearchOutcome> {
  const budget = deps.budgetMilliseconds ?? CATALOG_SOURCE_BUDGET_MILLISECONDS;
  const knownPromise = settle("known", () => deps.searchKnown(query), [], budget);
  const gcdPromise = settle("gcd", () => deps.searchGcdSeries(query), [], budget);
  if (!(await deps.allowAccount())) return { kind: "rate-limited" };

  const [known, gcd, bnf, openLibrary] = await Promise.all([
    knownPromise,
    gcdPromise,
    settle("bnf", () => deps.searchBnf(query), [], budget),
    settle("open_library", () => deps.searchOpenLibrary(query), [], budget),
  ]);
  return {
    kind: "ok",
    response: {
      query,
      books: mergeCatalogBooks([known.value, bnf.value, openLibrary.value], query),
      series: gcd.value,
      sources: { known: known.status, gcd: gcd.status, bnf: bnf.status, open_library: openLibrary.status },
    },
  };
}

export type CatalogGoogleDeps = {
  /** Le quota par compte (`catalog_search`), le même qu'à la frappe : un tap = un tick. */
  allowAccount: () => Promise<boolean>;
  /** Le sous-plafond GLOBAL de la recherche (`google_books_search_daily`) : elle ne mange jamais tout le quota du scan. */
  allowSearchBudget: () => Promise<boolean>;
  /** La recherche Google Books — qui consomme, elle, le quota de la clé (`google_books_daily`). */
  searchGoogle: (query: string) => Promise<CatalogBook[]>;
  budgetMilliseconds?: number;
};

export type CatalogGoogleOutcome =
  | { kind: "ok"; response: CatalogSearchResponse }
  | { kind: "rate-limited" }
  /** Le sous-plafond du jour est atteint : l'écran le dit, sans réessayer. */
  | { kind: "exhausted" };

/**
 * « Chercher plus loin · Google Books », au tap. Les quotas dans l'ordre, du
 * plus local au plus partagé : le compte (une boucle d'un membre ne touche
 * pas le budget commun), puis le sous-plafond de la recherche, puis — dans le
 * provider — celui de la clé. Un quota refusé n'en consomme aucun autre.
 */
export async function searchCatalogGoogle(query: string, deps: CatalogGoogleDeps): Promise<CatalogGoogleOutcome> {
  if (!(await deps.allowAccount())) return { kind: "rate-limited" };
  if (!(await deps.allowSearchBudget())) return { kind: "exhausted" };
  const google = await settle("google_books", () => deps.searchGoogle(query), [], deps.budgetMilliseconds ?? CATALOG_SOURCE_BUDGET_MILLISECONDS);
  return {
    kind: "ok",
    response: { query, books: mergeCatalogBooks([google.value], query), series: [], sources: { google_books: google.status } },
  };
}
