/**
 * Les décisions PURES du rafraîchissement du dump GCD (#360) — testées sans
 * disque ni base : le nom du dump, la fraîcheur, le contrôle « rien ne se
 * perd », le rappel trimestriel. `gcd-refresh.mts` et `gcd-dump-age.mts` ne
 * font que les exécuter.
 */

import { compareIsoDates, daysBetween, isValidIsoDate } from "@/lib/dates";

/** Au-delà, le dump est à rafraîchir : trimestriel suffit (specs §5). */
export const GCD_DUMP_REMINDER_DAYS = 90;

/** Le titre de l'issue de rappel — c'est aussi par lui qu'on reconnaît une issue déjà ouverte. */
export const GCD_DUMP_REMINDER_TITLE = "Dump GCD à rafraîchir";

/** Le dump dans l'archive de comics.org : `AAAA-MM-JJ.db` (SQLite) ou `.sql` (MySQL, l'ancien format). */
const DUMP_FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})\.(db|sql)$/;

/**
 * Le fichier de dump parmi les entrées de l'archive (`tar -tf`) — EXACTEMENT
 * un, sinon une erreur qui dit ce qu'on a trouvé : on ne devine pas lequel
 * charger. Les dossiers de l'archive sont ignorés (le nom de base fait foi).
 */
export function dumpEntryOf(entries: readonly string[]): { entry: string; dumpDate: string } {
  const dumps = entries
    .map((entry) => ({ entry, match: DUMP_FILE_PATTERN.exec(entry.split("/").at(-1) ?? "") }))
    .filter((candidate) => candidate.match !== null && isValidIsoDate(candidate.match[1]));
  if (dumps.length !== 1) {
    const found = entries.length === 0 ? "une archive vide" : entries.join(", ");
    throw new Error(`L'archive doit contenir exactement un dump AAAA-MM-JJ.db (ou .sql) — trouvé : ${found}`);
  }
  const [{ entry, match }] = dumps;
  return { entry, dumpDate: match![1] };
}

/**
 * La fraîcheur : un dump doit être STRICTEMENT postérieur au dernier chargé —
 * recharger le même, ou un plus vieux, écraserait les fascicules ajoutés en
 * direct depuis (#308) pour rien. `--force` passe outre (rejouer un chargement
 * raté). Rend le refus à afficher, ou null.
 */
export function freshnessRefusal(dumpDate: string, lastDumpDate: string | null, force: boolean): string | null {
  if (force || lastDumpDate === null || compareIsoDates(dumpDate, lastDumpDate) > 0) return null;
  return `Le dump du ${dumpDate} n'est pas plus récent que le dernier chargé (${lastDumpDate}) — rien n'est chargé (--force pour passer outre).`;
}

/**
 * « Rien ne se perd » : chaque fascicule que l'API a inséré en direct depuis
 * le dernier dump (#308) doit figurer dans le nouveau — sinon la bascule le
 * supprimerait. Rend les manquants, triés.
 */
export function missingLiveIds(liveIds: Iterable<number>, dumpIds: ReadonlySet<number>): number[] {
  return [...new Set(liveIds)].filter((id) => !dumpIds.has(id)).sort((left, right) => left - right);
}

/**
 * Le rappel du job mensuel : faut-il ouvrir l'issue ? Au-delà de
 * `GCD_DUMP_REMINDER_DAYS` jours — 90 jours pile ne suffit pas encore. Aucun
 * chargement tracé : on ne sait pas, on rappelle.
 */
export function reminderDecision(lastDumpDate: string | null, today: string): { isDue: boolean; ageDays: number | null } {
  if (lastDumpDate === null) return { isDue: true, ageDays: null };
  const ageDays = daysBetween(lastDumpDate, today);
  return { isDue: ageDays > GCD_DUMP_REMINDER_DAYS, ageDays };
}

/** Les options de la ligne de commande : `--zip <chemin>` (sinon le défaut) et `--force`. */
export function refreshOptionsOf(argv: readonly string[], defaultZip: string): { zipPath: string; force: boolean } {
  const zipIndex = argv.indexOf("--zip");
  if (zipIndex !== -1 && (argv[zipIndex + 1] === undefined || argv[zipIndex + 1].startsWith("--"))) {
    throw new Error("--zip attend un chemin : npm run gcd:refresh -- --zip C:/chemin/current.zip");
  }
  return { zipPath: zipIndex === -1 ? defaultZip : argv[zipIndex + 1], force: argv.includes("--force") };
}

/** L'identifiant GCD d'une ligne de CSV (première colonne : `gcd_id` des fascicules, `id` des séries), ou null pour l'en-tête. */
export function csvRowIdOf(line: string): number | null {
  const match = /^(\d+),/.exec(line);
  return match ? Number(match[1]) : null;
}
