import { normalizeCatalogQuery } from "@/lib/catalog/query";
import { searchCatalog } from "@/lib/catalog/search";
import { createCatalogSearchDeps } from "@/lib/catalog/sources";
import { LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { getClaimsSession } from "@/lib/supabase/server";

/**
 * GET /api/catalog/search?q=… — la recherche catalogue À LA FRAPPE (#383,
 * specs §4.21) : le cache partagé, les séries GCD, la BnF et OpenLibrary en
 * parallèle. Jamais Google Books ici (au tap seulement : /api/catalog/google).
 *
 * Session obligatoire avant tout travail (les sources sont des services
 * tiers), quota par compte avant tout appel externe. Une source en rade ne
 * fait jamais tomber la réponse : elle y est marquée `unavailable`.
 */

// Chaque source a un délai de 4,5 s (CATALOG_SOURCE_BUDGET_MILLISECONDS) : le
// timeout de la plateforme doit toujours être plus long que le nôtre (#191).
export const maxDuration = 15;

export async function GET(request: Request) {
  const session = await getClaimsSession();
  if (!session) return Response.json({ error: "authentification requise" }, { status: 401 });

  const query = normalizeCatalogQuery(new URL(request.url).searchParams.get("q"));
  if (!query) return Response.json({ error: "requête invalide" }, { status: 400 });

  const outcome = await searchCatalog(query, createCatalogSearchDeps(session.supabase));
  if (outcome.kind === "rate-limited") return Response.json({ error: LOOKUP_RATE_LIMIT_MESSAGE }, { status: 429 });
  return Response.json(outcome.response);
}
