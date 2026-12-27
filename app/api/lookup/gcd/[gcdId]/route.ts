import { isLookupAllowed, LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { resolveGcdIssue } from "@/lib/resolution/resolve";
import { getSessionOrError } from "@/lib/supabase/server";
import { loadCodelessWishes } from "@/lib/wishlist/codeless-wishes";
import { matchCodelessWish } from "@/lib/wishlist/match-wish";

/**
 * GET /api/lookup/gcd/[gcdId] — le second temps des parcours « pick » :
 * quand le préfixe a rendu une liste (série ou numéro à choisir), le tap de
 * l'utilisateur revient ici avec le gcd_id précis, et on renvoie le livre
 * complet, couverture Metron comprise. Session obligatoire, comme le premier
 * temps — et même quota (issue #32) : ce chemin déclenche aussi Metron.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ gcdId: string }> }) {
  const session = await getSessionOrError();
  if (!session) {
    return Response.json({ error: "authentification requise" }, { status: 401 });
  }
  if (!(await isLookupAllowed(session.supabase))) {
    return Response.json({ error: LOOKUP_RATE_LIMIT_MESSAGE }, { status: 429 });
  }
  const { gcdId } = await params;
  const numericId = Number(gcdId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return Response.json({ kind: "invalid" }, { status: 400 });
  }
  const [result, codelessWishes] = await Promise.all([
    resolveGcdIssue(numericId),
    loadCodelessWishes(session.supabase, session.user.id),
  ]);
  // « Quel numéro ? » est le chemin des fascicules scannés sans supplément : le
  // rapprochement d'une envie sans code y vaut autant qu'au scan (#393, review
  // #396 N2) — pourvu que le numéro ait un code-barres à lui donner. Sans code
  // mais avec ISBN, le client repasse par la cascade, qui propose à son tour.
  const wishMatch =
    result.kind === "resolved" && result.book.barcode !== null ? matchCodelessWish(result.book, codelessWishes) : null;
  return Response.json(wishMatch ? { ...result, wishMatch } : result, { status: 200 });
}
