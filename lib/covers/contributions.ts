import { isSharedCoverUrl } from "@/lib/books/cover-photo";
import { classifyScannedCode } from "@/lib/resolution/barcode-router";
import { createGcdProvider } from "@/lib/resolution/providers/gcd";
import { isShareableBarcode, type BarcodeIssueLookup } from "@/lib/resolution/shared-barcode";
import type { ScanLookupResult } from "@/lib/resolution/types";
import type { Database } from "@/lib/supabase/database.types";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;
export type PoolContribution = Database["public"]["Functions"]["get_cover_contributions"]["Returns"][number];

/**
 * Les contributions du pool servables pour un code (#278) — la seule porte de
 * LECTURE, partagée par la route de lookup, la seconde phase du scan différé
 * (fluidité #332, item 3) et le sélecteur. Deux gardes, ici et nulle part
 * ailleurs : un UPC nu que GCD ne rattache pas à UN fascicule ne lit rien
 * (#399 — la couverture d'un numéro servie à toute la série), et seule une URL
 * du dossier commun passe, quoi que la table contienne (audit #274).
 */
export async function loadPoolContributions(
  supabase: SessionSupabaseClient,
  raw: string,
  gcd: BarcodeIssueLookup = createGcdProvider(),
): Promise<PoolContribution[]> {
  const code = classifyScannedCode(raw);
  if (code.type === "invalid" || !(await isShareableBarcode(code.raw, gcd))) return [];
  const { data, error } = await supabase.rpc("get_cover_contributions", { target_barcode: code.raw });
  if (error) {
    console.error("[covers] get_cover_contributions:", error.message);
    return [];
  }
  return (data ?? []).filter((row) => isSharedCoverUrl(row.cover_url));
}

/** La contribution du pool qui peut devenir couverture par défaut d'un scan, ou null (#278). */
export async function findContributionCover(
  supabase: SessionSupabaseClient,
  raw: string,
  gcd: BarcodeIssueLookup = createGcdProvider(),
): Promise<string | null> {
  return (await loadPoolContributions(supabase, raw, gcd))[0]?.cover_url ?? null;
}

/**
 * Le pool partagé au SCAN (#278) : une contribution ne devient couverture par
 * défaut que pour un code qu'aucune source ne couvre — et seulement sur le
 * résultat rendu au client, jamais dans `barcode_cache` ni `barcode_misses`
 * (la route l'applique APRÈS la cascade, qui seule écrit le cache).
 */
export function withContributionCover(result: ScanLookupResult, contributionCoverUrl: string | null): ScanLookupResult {
  if (contributionCoverUrl === null) return result;
  if (result.kind === "resolved" && result.book.coverUrl === null) {
    return { ...result, book: { ...result.book, coverUrl: contributionCoverUrl } };
  }
  if (result.kind === "not-found" && result.coverUrl === null) {
    return { ...result, coverUrl: contributionCoverUrl };
  }
  return result;
}
