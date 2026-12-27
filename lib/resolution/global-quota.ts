import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Les quotas GLOBAUX (issue #175) — par application, pas par utilisateur : la
 * clé Google Books (1 000 req/jour) et le compte Metron (20 req/min) sont
 * partagés par tous. Les seuils vivent dans la fonction SQL
 * `consume_global_quota` (migration 20260814200000) : 900/jour Google Books,
 * 15/min Metron — un appel HTTP consommé = un tick.
 *
 * FAIL-OPEN comme le quota par utilisateur (specs §8) : une panne du compteur
 * ne coupe pas le scan — elle est loggée pour rester visible (#181).
 */

/**
 * `google_books_search_daily` (#383) : le SOUS-plafond de la recherche catalogue
 * Google Books, 100/jour, pris sur les mêmes 900 que le scan (chaque appel
 * consomme AUSSI `google_books_daily`) — la recherche ne mange jamais le scan.
 */
/**
 * `catalog_search_minute` (#383, review #391) : 120 recherches externes par
 * minute pour toute l'app — la politesse envers la BnF et OpenLibrary.
 */
export type GlobalQuotaKind = "google_books_daily" | "google_books_search_daily" | "catalog_search_minute" | "metron" | "comic_vine_hourly";

type AdminClient = ReturnType<typeof createAdminClient>;

export async function consumeGlobalQuota(kind: GlobalQuotaKind, client?: AdminClient): Promise<boolean> {
  const admin = client ?? createAdminClient();
  const { data: allowed, error } = await admin.rpc("consume_global_quota", { action_kind: kind });
  if (error) {
    console.error(`[quota] compteur global "${kind}" en échec, on laisse passer :`, error.message);
    return true;
  }
  return allowed === true;
}
