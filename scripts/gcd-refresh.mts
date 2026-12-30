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
 *  4. RIEN NE SE PERD : chaque fascicule nouveau inséré en direct par l'API
 *     (#308, `gcd_id` au-delà du `max_gcd_id` du dernier dump) doit figurer
 *     dans le nouveau CSV — sinon la bascule le supprimerait. Relu APRÈS
 *     l'export, au plus près de la bascule (review #434, 2) ;
 *  5. le chargement (`gcd-load.mjs` : staging, garde à 90 %, bascule), PUIS sa
 *     trace dans `gcd_imports` — la base porte le nouveau dump, la trace le dit,
 *     quoi qu'il arrive ensuite (review #434, 1) —, puis les faits de série ;
 *  6. le dossier décompressé est supprimé, même après un échec ou un Ctrl+C.
 *
 * `gcd:load` lancé seul (sans cette commande) charge sans laisser de trace :
 * le rappel et la prochaine fraîcheur se fieraient alors au dump d'avant.
 *
 * Usage :
 *   npm run gcd:refresh                          → ~/Downloads/current.zip
 *   npm run gcd:refresh -- --zip D:/gcd/current.zip
 *   npm run gcd:refresh -- --force               → recharger un dump pas plus récent
 *   npm run gcd:refresh -- --accept-missing      → charger malgré des fascicules en direct
 *                                                  absents (vérifiés disparus chez GCD)
 * Env : NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + SUPABASE_DB_URL
 * (pour gcd-load.mjs), lus dans .env.local.
 */

import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { formatNumber } from "@/lib/locale";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { csvRowIdOf, dumpEntryOf, freshnessRefusal, missingLiveIds, refreshOptionsOf } from "./gcd-refresh-plan.mjs";
import { createAdminClientFromEnv } from "./lib/env.mjs";

/**
 * bsdtar, livré avec Windows 10 et plus, lit les zip — sans dépendance. Par son
 * chemin complet : sous Git Bash, le `tar` du PATH est GNU tar, qui ne les lit pas.
 */
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

/** Le préfixe des dossiers de décompression — celui qui permet de purger un orphelin. */
const EXTRACT_DIRECTORY_PREFIX = "gcd-refresh-";

const ISSUES_CSV = new URL("../data/gcd_issues.csv", import.meta.url);
const SERIES_CSV = new URL("../data/gcd_series.csv", import.meta.url);
const scriptPath = (name: string): string => fileURLToPath(new URL(`./${name}`, import.meta.url));

type AdminClient = ReturnType<typeof createAdminClientFromEnv>["admin"];

/** Une étape en processus enfant, SANS shell : son code de sortie fait foi, sa sortie s'affiche telle quelle. */
function runStep(label: string, command: string, args: string[], { capture = false } = {}): string {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(command, args, {
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${label} : ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} : échec (${result.signal ?? `code ${result.status}`})`);
  return capture ? result.stdout : "";
}

/**
 * Un script npm, par le CLI de npm lancé avec ce Node (`npm_execpath`, posé
 * par `npm run`) : pas de shell, donc ni `.cmd` à résoudre ni DEP0190 (review
 * #434, 7). La commande vit dans package.json, jamais recopiée ici.
 */
function runNpmScript(label: string, npmCli: string, script: string): void {
  runStep(label, process.execPath, [npmCli, "run", script]);
}

/** Les comptes du CSV, et les identifiants cherchés qu'il contient — en flux (584 k lignes). */
async function scanCsv(csv: URL, wantedIds: ReadonlySet<number>): Promise<{ rowCount: number; maxId: number; foundIds: Set<number> }> {
  let rowCount = 0;
  let maxId = 0;
  const foundIds = new Set<number>();
  for await (const line of createInterface({ input: createReadStream(csv), crlfDelay: Infinity })) {
    const id = csvRowIdOf(line);
    if (id === null) continue;
    rowCount += 1;
    if (id > maxId) maxId = id;
    if (wantedIds.has(id)) foundIds.add(id);
  }
  return { rowCount, maxId, foundIds };
}

/** Les fascicules au-delà du seuil — les insertions en direct depuis le dernier dump (#308). */
async function loadLiveIds(admin: AdminClient, threshold: number): Promise<number[]> {
  const rows = await fetchAllRows(async (from, to) => {
    const { data, error } = await admin
      .from("gcd_issues")
      .select("gcd_id")
      .gt("gcd_id", threshold)
      .order("gcd_id", { ascending: true })
      .range(from, to);
    if (error) throw new Error(`gcd_issues : ${error.message}`);
    return data;
  });
  return rows.map((row) => row.gcd_id);
}

/** Un dossier d'un run interrompu sans nettoyage (coupure, crash) : 7,4 Go à rendre. */
function purgeOrphanDirectories(): void {
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith(EXTRACT_DIRECTORY_PREFIX)) continue;
    console.log(`Dossier orphelin d'un run interrompu supprimé : ${name}`);
    rmSync(join(tmpdir(), name), { recursive: true, force: true });
  }
}

/**
 * Les étapes, dans l'ordre. Rend le code de sortie : un `process.exit` dans le
 * `try` sauterait le `finally` — et laisserait 7,4 Go dans le dossier temporaire.
 */
async function main(): Promise<number> {
  const { zipPath, force, acceptMissing } = refreshOptionsOf(process.argv.slice(2), join(homedir(), "Downloads", "current.zip"));
  if (!existsSync(zipPath)) {
    console.error(`Archive introuvable : ${zipPath}\nTélécharge current.zip depuis https://www.comics.org/download/ (ou passe --zip <chemin>).`);
    return 1;
  }

  const { admin } = createAdminClientFromEnv();
  // Vérifiés MAINTENANT, pas après dix minutes de décompression (review #434, 8) —
  // `createAdminClientFromEnv` a versé .env.local dans l'environnement.
  if (!process.env.SUPABASE_DB_URL) {
    console.error("SUPABASE_DB_URL manquant dans .env.local (le chargement en a besoin).");
    return 1;
  }
  const npmCli = process.env.npm_execpath;
  if (!npmCli) {
    console.error("Lance la commande par npm : npm run gcd:refresh");
    return 1;
  }

  // 1-2. Le dernier chargement — par date de CHARGEMENT : après un --force sur
  // un dump plus ancien, c'est lui que la base porte (review #434, 6) —, le
  // dump de l'archive, la fraîcheur : avant de décompresser 7,4 Go.
  const { data: lastImport, error: lastImportError } = await admin
    .from("gcd_imports")
    .select("dump_date, max_gcd_id")
    .order("loaded_at", { ascending: false })
    .order("id", { ascending: false })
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

  purgeOrphanDirectories();
  const extractDirectory = mkdtempSync(join(tmpdir(), EXTRACT_DIRECTORY_PREFIX));
  const cleanUp = () => rmSync(extractDirectory, { recursive: true, force: true });
  // Ctrl+C (review #434, 4) : sans écouteur, Node s'arrête net et saute le
  // `finally`. Pendant une étape enfant, l'enfant meurt, l'étape échoue et le
  // `finally` nettoie ; pendant une attente, l'écouteur le fait lui-même.
  const onInterrupt = () => {
    cleanUp();
    process.exit(130);
  };
  process.once("SIGINT", onInterrupt);
  try {
    // 3. Décompression du seul dump, puis l'export vers data/.
    runStep(`Décompression dans ${extractDirectory}`, TAR, ["-xf", zipPath, "-C", extractDirectory, entry]);
    runStep("Export des CSV", process.execPath, [scriptPath("gcd-export.mjs"), join(extractDirectory, entry)]);

    // 4. Rien ne se perd — la liste relue maintenant, juste avant la bascule.
    const liveIds = lastImport ? await loadLiveIds(admin, lastImport.max_gcd_id) : [];
    const issues = await scanCsv(ISSUES_CSV, new Set(liveIds));
    const series = await scanCsv(SERIES_CSV, new Set());
    const missing = missingLiveIds(liveIds, issues.foundIds);
    console.log(`Fascicules insérés en direct depuis le dernier dump : ${formatNumber(liveIds.length)}, absents du nouveau : ${formatNumber(missing.length)}.`);
    if (missing.length > 0 && !acceptMissing) {
      console.error(`\nInsérés en direct mais ABSENTS du dump — rien n'est chargé : ${missing.join(", ")}`);
      console.error("Vérifie-les sur https://www.comics.org/issue/<gcd_id>/ : disparus ou sans code-barres ni ISBN, le dump fait foi —");
      console.error("relance alors avec --accept-missing (la bascule les retirera).");
      return 1;
    }
    console.log(`Contrôles passés — lignes de fascicules : ${formatNumber(issues.rowCount)} (max gcd_id ${issues.maxId}), séries : ${formatNumber(series.rowCount)}.`);

    // 5. Le chargement, sa trace aussitôt, puis les faits de série.
    runStep("Chargement (staging, garde à 90 %, bascule)", process.execPath, [scriptPath("gcd-load.mjs")]);
    const { error: insertError } = await admin.from("gcd_imports").insert({
      dump_date: dumpDate,
      issue_count: issues.rowCount,
      series_count: series.rowCount,
      max_gcd_id: issues.maxId,
    });
    if (insertError) {
      // La bascule A eu lieu : sans sa trace, la prochaine fraîcheur et le rappel se tromperaient.
      console.error(`⚠️ Chargement fait, mais gcd_imports n'a pas été écrite (${insertError.message}).`);
      console.error(`   À insérer à la main : dump_date ${dumpDate}, issue_count ${issues.rowCount}, series_count ${series.rowCount}, max_gcd_id ${issues.maxId}.`);
      return 1;
    }
    console.log(`Dump du ${dumpDate} chargé et tracé.`);
    try {
      runNpmScript("Faits de série", npmCli, "series:gcd-facts");
    } catch (error) {
      // Le dump est chargé et tracé : les faits se rejouent seuls (le job horaire), ou à la main.
      console.error(`⚠️ ${(error as Error).message} — relance : npm run series:gcd-facts`);
      return 1;
    }
    console.log("\n✓ Terminé.");
    return 0;
  } finally {
    process.removeListener("SIGINT", onInterrupt);
    // 6. Les 7,4 Go ne traînent jamais, même après un échec.
    cleanUp();
  }
}

process.exitCode = await main();
