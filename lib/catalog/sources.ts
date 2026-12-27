import "server-only";
import {
  catalogBookFromBnf,
  catalogBookFromGoogle,
  catalogBookFromKnown,
  catalogBookFromOpenLibrary,
  catalogSeriesFromGcd,
  presentOnly,
} from "@/lib/catalog/adapters";
import type { CatalogGoogleDeps, CatalogSearchDeps } from "@/lib/catalog/search";
import { consumeGlobalQuota } from "@/lib/resolution/global-quota";
import { isActionAllowed } from "@/lib/resolution/lookup-rate-limit";
import { createBnfProvider } from "@/lib/resolution/providers/bnf";
import { GCD_LANGUAGE_FRENCH } from "@/lib/resolution/providers/gcd";
import { createGoogleBooksProvider } from "@/lib/resolution/providers/google-books";
import { createOpenLibraryProvider } from "@/lib/resolution/providers/open-library";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Le câblage serveur de la recherche catalogue (#383) : qui interroge quoi,
 * avec quel client.
 *  - Les séries GCD : le client de SESSION — `gcd_series` est lisible de tout
 *    authentifié (données publiques CC BY-SA), la RPC est `security invoker`.
 *  - « Connu dans l'app » : le client service-role — le cache partagé n'est
 *    plus lisible des comptes (sa policy de lecture est tombée avec cette
 *    migration : elle exposait les saisies manuelles), la RPC n'est servie
 *    qu'au serveur, après session et quota.
 */

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/** Les RPC rendent déjà au plus 10 lignes ; la borne est redite côté client (contrat anti-troncature #377). */
const CATALOG_RPC_ROW_LIMIT = 10;

export function createCatalogSearchDeps(session: SessionSupabaseClient): CatalogSearchDeps {
  const bnf = createBnfProvider();
  const openLibrary = createOpenLibraryProvider();
  return {
    allowAccount: () => isActionAllowed(session, "catalog_search"),
    allowExternal: () => consumeGlobalQuota("catalog_search_minute"),
    async searchKnown(query) {
      const { data, error } = await createAdminClient().rpc("search_barcode_cache", { p_query: query }).limit(CATALOG_RPC_ROW_LIMIT);
      if (error) throw new Error(`search_barcode_cache : ${error.message}`);
      return presentOnly(data.map(catalogBookFromKnown));
    },
    async searchGcdSeries(query) {
      const { data, error } = await session.rpc("search_gcd_series", { p_query: query }).limit(CATALOG_RPC_ROW_LIMIT);
      if (error) throw new Error(`search_gcd_series : ${error.message}`);
      return presentOnly(data.map((row) => catalogSeriesFromGcd(row, GCD_LANGUAGE_FRENCH)));
    },
    searchBnf: async (query) => presentOnly((await bnf.searchBooksByTitle(query)).map(catalogBookFromBnf)),
    searchOpenLibrary: async (query) => (await openLibrary.searchBooks(query)).map(catalogBookFromOpenLibrary),
  };
}

export function createCatalogGoogleDeps(session: SessionSupabaseClient): CatalogGoogleDeps {
  const googleBooks = createGoogleBooksProvider();
  return {
    isConfigured: () => googleBooks.isEnabled(),
    allowAccount: () => isActionAllowed(session, "catalog_search"),
    allowSearchBudget: () => consumeGlobalQuota("google_books_search_daily"),
    searchGoogle: async (query) => (await googleBooks.searchBooks(query)).map(catalogBookFromGoogle),
  };
}
