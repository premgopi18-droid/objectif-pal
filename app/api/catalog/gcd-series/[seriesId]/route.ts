import { unstable_rethrow } from "next/navigation";
import { CATALOG_COPY } from "@/lib/catalog/copy";
import { isActionAllowed, LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { resolveGcdSeries } from "@/lib/resolution/resolve";
import { getClaimsSession } from "@/lib/supabase/server";

/**
 * GET /api/catalog/gcd-series/[seriesId] — une série GCD choisie dans la
 * recherche catalogue (#383) → « quel numéro ? », la MÊME réponse `pick-issue`
 * que le scan d'un préfixe : l'écran réutilise sa liste, et le numéro choisi
 * passe ensuite par /api/lookup/gcd/[gcdId] (Metron, quota du scan).
 * Lecture chez nous seulement, sous le quota de la recherche.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ seriesId: string }> }) {
  const session = await getClaimsSession();
  if (!session) return Response.json({ error: "authentification requise" }, { status: 401 });

  const { seriesId } = await params;
  const numericId = Number(seriesId);
  if (!/^\d+$/.test(seriesId) || !Number.isSafeInteger(numericId) || numericId <= 0) {
    return Response.json({ kind: "invalid" }, { status: 400 });
  }
  if (!(await isActionAllowed(session.supabase, "catalog_search"))) {
    return Response.json({ error: LOOKUP_RATE_LIMIT_MESSAGE }, { status: 429 });
  }

  try {
    return Response.json(await resolveGcdSeries(numericId));
  } catch (error) {
    unstable_rethrow(error);
    console.error(`[catalogue] série GCD ${numericId} illisible :`, error instanceof Error ? error.message : String(error));
    return Response.json({ error: CATALOG_COPY.seriesUnavailable }, { status: 503 });
  }
}
