/**
 * Le rafraîchissement du dump GCD en UNE commande (#360, specs §5).
 *
 * Le téléchargement reste MANUEL : comics.org est un site bénévole derrière
 * Cloudflare, on ne le contourne pas — un clic sur « Download » coûte 30 s.
 * Tout le reste est ici, dans cet ordre, et rien n'est chargé si un contrôle
 * échoue :
 *
 *  1. le dump dans l'archive (`tar -tf`, sans rien décompresser) et sa date ;
 *  2. la FRAÎCHEUR : strictement postérieur au dernier chargé (`gcd_imports`),
 *     sauf `--force` ;
 *  3. la décompression du seul dump, sous `os.tmpdir()` (7,4 Go : jamais dans
 *     le dépôt), puis l'export (`gcd-export.mjs` → `data/`, là où
 *     `gcd-load.mjs` le lit) ;
 *  4. RIEN NE SE PERD : chaque fascicule inséré en direct par l'API depuis le
 *     dernier dump (#308, `gcd_id` au-delà de son `max_gcd_id`) doit figurer
 *     dans le nouveau CSV — sinon la bascule le supprimerait ;
 *  5. le chargement (`npm run gcd:load` : staging, garde à 90 %, bascule, puis
 *     les faits de série) et sa trace dans `gcd_imports` ;
 *  6. le dossier décompressé est supprimé, même en cas d'échec.
 *
 * Usage :
 *   npm run gcd:refresh                          → ~/Downloads/current.zip
 *   npm run gcd:refresh -- --zip D:/gcd/current.zip
 *   npm run gcd:refresh -- --force               → recharger un dump pas plus récent
 * Env : NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (et SUPABASE_DB_URL
 * pour gcd:load), lus dans .env.local.
 */

import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { dumpEntryOf, freshnessRefusal, csvRowIdOf, missingLiveIds, refreshOptionsOf } from "./gcd-refresh-plan.mjs";
import { createAdminClientFromEnv } from "./lib/env.mjs";

/**
 * bsdtar, livré avec Windows 10 et plus, lit les zip — sans dépendance. Par son
 * chemin complet : sous Git Bash, le `tar` du PATH est GNU tar, qui ne les lit pas.
 */
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

const ISSUES_CSV = new URL("../data/gcd_issues.csv", import.meta.url);
const SERIES_CSV = new URL("../data/gcd_series.csv", import.meta.url);

/** Une étape en processus enfant : son code de sortie fait foi, sa sortie s'affiche telle quelle. */
function runStep(label: string, command: string, args: string[], { capture = false } = {}): string {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, {
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    // npm est un .cmd sous Windows : il lui faut un shell. Les autres commandes n'en ont pas besoin.
    shell: command === "npm" && process.platform === "win32",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${label} : ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} : échec (code ${result.status})`);
  return capture ? result.stdout : "";
}

/** Les comptes du CSV, et les identifiants cherchés qu'il contient — en flux (584 k lignes). */
async function scanCsv(csv: URL, wantedIds: ReadonlySet<number>): Promise<{ count: number; maxId: number; foundIds: Set<number> }> {
  let count = 0;
  let maxId = 0;
  const foundIds = new Set<number>();
  for await (const line of createInterface({ input: createReadStream(csv), crlfDelay: Infinity })) {
    const id = csvRowIdOf(line);
    if (id === null) continue;
    count += 1;
    if (id > maxId) maxId = id;
    if (wantedIds.has(id)) foundIds.add(id);
  }
  return { count, maxId, foundIds };
}

/**
 * Les étapes, dans l'ordre. Rend le code de sortie : un `process.exit` dans le
 * `try` sauterait le `finally` — et laisserait 7,4 Go dans le dossier temporaire.
 */
async function main(): Promise<number> {
  const { zipPath, force } = refreshOptionsOf(process.argv.slice(2), join(homedir(), "Downloads", "current.zip"));
  if (!existsSync(zipPath)) {
    console.error(`Archive introuvable : ${zipPath}\nTélécharge current.zip depuis https://www.comics.org/download/ (ou passe --zip <chemin>).`);
    return 1;
  }

  const { admin } = createAdminClientFromEnv();

  // 1-2. Le dernier chargement, le dump de l'archive, la fraîcheur — avant de décompresser 7,4 Go.
  const { data: lastImport, error: lastImportError } = await admin
    .from("gcd_imports")
    .select("dump_date, max_gcd_id")
    .order("dump_date", { ascending: false })
    .order("loaded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastImportError) throw new Error(`gcd_imports : ${lastImportError.message}`);

  const entries = runStep("Lecture de l'archive", TAR, ["-tf", zipPath], { capture: true }).split(/\r?\n/).filter(Boolean);
  const { entry, dumpDate } = dumpEntryOf(entries);
  console.log(`Dump du ${dumpDate} (${entry}) — dernier chargé : ${lastImport?.dump_date ?? "aucun"}`);
  const refusal = freshnessRefusal(dumpDate, lastImport?.dump_date ?? null, force);
  if (refusal) {
    console.error(refusal);
    return 1;
  }

  // Les fascicules insérés en direct depuis le dernier dump (#308) : ceux que le nouveau doit contenir.
  const liveIds = lastImport
    ? (
        await fetchAllRows(async (from, to) => {
          const { data, error } = await admin
            .from("gcd_issues")
            .select("gcd_id")
            .gt("gcd_id", lastImport.max_gcd_id)
            .order("gcd_id", { ascending: true })
            .range(from, to);
          if (error) throw new Error(`gcd_issues : ${error.message}`);
          return data;
        })
      ).map((row) => row.gcd_id)
    : [];
  console.log(`Fascicules insérés en direct depuis le dernier dump : ${liveIds.length}.`);

  const extractDirectory = mkdtempSync(join(tmpdir(), "gcd-refresh-"));
  try {
    // 3. Décompression du seul dump, puis l'export vers data/.
    runStep(`Décompression dans ${extractDirectory}`, TAR, ["-xf", zipPath, "-C", extractDirectory, entry]);
    runStep("Export des CSV", process.execPath, [fileURLToPath(new URL("./gcd-export.mjs", import.meta.url)), join(extractDirectory, entry)]);

    // 4. Rien ne se perd.
    const issues = await scanCsv(ISSUES_CSV, new Set(liveIds));
    const series = await scanCsv(SERIES_CSV, new Set());
    const missing = missingLiveIds(liveIds, issues.foundIds);
    if (missing.length > 0) {
      console.error(`\nFascicules insérés en direct ABSENTS du dump (${missing.length}) — rien n'est chargé :\n${missing.join(", ")}`);
      return 1;
    }
    console.log(`Contrôles passés — fascicules : ${issues.count} (max gcd_id ${issues.maxId}), séries : ${series.count}.`);

    // 5. Le chargement, puis sa trace.
    runStep("Chargement (staging, bascule, faits de série)", "npm", ["run", "gcd:load"]);
    const { error: insertError } = await admin.from("gcd_imports").insert({
      dump_date: dumpDate,
      issue_count: issues.count,
      series_count: series.count,
      max_gcd_id: issues.maxId,
    });
    if (insertError) {
      // Le chargement A eu lieu : sans sa trace, le prochain contrôle de fraîcheur se tromperait.
      console.error(`⚠️ Chargement fait, mais gcd_imports n'a pas été écrite (${insertError.message}).`);
      console.error(`   À insérer à la main : dump_date ${dumpDate}, issue_count ${issues.count}, series_count ${series.count}, max_gcd_id ${issues.maxId}.`);
      return 1;
    }
    console.log(`\n✓ Dump du ${dumpDate} chargé et tracé.`);
    return 0;
  } finally {
    // 6. Les 7,4 Go ne traînent jamais, même après un échec.
    rmSync(extractDirectory, { recursive: true, force: true });
  }
}

process.exitCode = await main();
