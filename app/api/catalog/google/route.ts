import { CATALOG_COPY } from "@/lib/catalog/copy";
import { normalizeCatalogQuery } from "@/lib/catalog/query";
import { searchCatalogGoogle } from "@/lib/catalog/search";
import { createCatalogGoogleDeps } from "@/lib/catalog/sources";
import { LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { getClaimsSession } from "@/lib/supabase/server";

/**
 * GET /api/catalog/google?q=… — « Chercher plus loin · Google Books » (#383),
 * au TAP seulement : la clé est partagée avec le scan de tout le monde. Trois
 * quotas dans l'ordre (compte → sous-plafond de la recherche → clé), voir
 * `searchCatalogGoogle`. Le sous-plafond atteint répond 429 avec un message
 * qui ne pousse pas à réessayer.
 */

export const maxDuration = 15;

export async function GET(request: Request) {
  const session = await getClaimsSession();
  if (!session) return Response.json({ error: "authentification requise" }, { status: 401 });

  const query = normalizeCatalogQuery(new URL(request.url).searchParams.get("q"));
  if (!query) return Response.json({ error: "requête invalide" }, { status: 400 });

  const outcome = await searchCatalogGoogle(query, createCatalogGoogleDeps(session.supabase));
  if (outcome.kind === "rate-limited") return Response.json({ error: LOOKUP_RATE_LIMIT_MESSAGE }, { status: 429 });
  if (outcome.kind === "exhausted") return Response.json({ error: CATALOG_COPY.googleExhausted }, { status: 429 });
  return Response.json(outcome.response);
}
