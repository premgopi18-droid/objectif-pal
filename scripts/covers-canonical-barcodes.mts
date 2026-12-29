/**
 * Les contributions au pool de couvertures sous la forme stockée du code (#397).
 *
 * La migration `20261228140000_canonical_upc_barcodes` réécrit les codes des
 * fiches, de la boîte et du cache. Elle ne peut pas toucher `cover_contributions` :
 * une contrainte lie le code au chemin du fichier (`…/covers/shared/{barcode}/…`,
 * migration 20260913130000). Ce script fait les deux ensemble, contribution par
 * contribution :
 *
 *  1. COPIE le fichier partagé sous `shared/{code canonique}/{même id}.webp` ;
 *  2. réécrit la ligne (code + URL), par son `id`.
 *
 * L'ancien fichier RESTE : les fiches d'autres lecteurs qui ont adopté cette
 * couverture pointent dessus, et la purge (#205) ne ramasse que ce que plus
 * aucune fiche ne référence. Seules les contributions VIVANTES sont réécrites :
 * une contribution retirée n'est plus jamais lue.
 *
 * Idempotent : une contribution déjà canonique est ignorée, une copie déjà
 * faite (relance après un échec) est acceptée.
 *
 * ⚠️ Service role : la RLS ne protège pas ce script — chaque UPDATE cible un
 * `id` précis (la règle maison des scripts de prod).
 *
 * Usage (APRÈS la migration) :
 *   npm run covers:canonical-barcodes -- --dry-run → liste sans écrire
 *   npm run covers:canonical-barcodes             → réécriture réelle
 *
 * Env : NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY — .env.local en local.
 */

import { COVERS_BUCKET, coverStoragePathFromUrl, sharedCoverPath } from "@/lib/books/cover-photo";
import { canonicalBarcode } from "@/lib/resolution/barcode-router";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { createAdminClientFromEnv, isDryRun as readDryRun } from "./lib/env.mjs";
import { pluralize } from "@/lib/locale";

const isDryRun = readDryRun();
const { url, admin } = createAdminClientFromEnv();
/** Pause entre deux contributions : le script reste poli avec Storage, même sur une poignée de lignes. */
const POLITENESS_DELAY_MS = 300;

// Paginé (#377), trié sur l'id. Le préfiltre `0%` est large : `canonicalBarcode`
// décide, la règle du routeur n'est écrite qu'une fois.
const contributions = await fetchAllRows(async (from, to) => {
  const { data, error } = await admin
    .from("cover_contributions")
    .select("id, user_id, barcode, cover_url")
    .like("barcode", "0%")
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .range(from, to);
  if (error) throw new Error(`cover_contributions : ${error.message}`);
  return data;
});
const pending = contributions.filter((row) => canonicalBarcode(row.barcode) !== row.barcode);
console.log(`${pluralize(pending.length, "contribution")} à réécrire${isDryRun ? " (dry-run)" : ""}`);

let rewritten = 0;
let failed = 0;
for (const row of pending) {
  await new Promise((resolve) => setTimeout(resolve, POLITENESS_DELAY_MS));
  const barcode = canonicalBarcode(row.barcode);
  const sourcePath = coverStoragePathFromUrl(row.cover_url, url);
  const copyId = sourcePath?.split("/").pop()?.replace(/\.webp$/, "");
  if (!sourcePath || !copyId) {
    console.error(` ✗ ${row.id} : URL de contribution illisible`);
    failed += 1;
    continue;
  }
  const targetPath = sharedCoverPath(barcode, copyId);
  console.log(` - ${row.id} : ${sourcePath} → ${targetPath}`);
  if (isDryRun) continue;

  const { error: copyError } = await admin.storage.from(COVERS_BUCKET).copy(sourcePath, targetPath);
  // Une relance après un échec retrouve la copie déjà faite : elle est bonne.
  if (copyError && !/already exists|duplicate/i.test(copyError.message)) {
    console.error(` ✗ ${row.id} : copie — ${copyError.message}`);
    failed += 1;
    continue;
  }
  const { data: publicUrl } = admin.storage.from(COVERS_BUCKET).getPublicUrl(targetPath);
  const { error: updateError } = await admin
    .from("cover_contributions")
    .update({ barcode, cover_url: publicUrl.publicUrl })
    .eq("id", row.id);
  if (updateError) {
    // Le plus probable : une contribution du même compte existe déjà sous le
    // code canonique (unique (barcode, user_id)) — à trancher à la main.
    console.error(` ✗ ${row.id} : mise à jour — ${updateError.message}`);
    failed += 1;
    continue;
  }
  rewritten += 1;
}

console.log(isDryRun ? "Dry-run : rien d'écrit." : `${pluralize(rewritten, "réécrite")}, ${failed} en échec.`);
if (failed > 0) process.exitCode = 1;
