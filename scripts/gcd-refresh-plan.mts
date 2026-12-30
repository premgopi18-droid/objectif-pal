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
 * « Rien ne se perd » : chaque fascicule NOUVEAU que l'API a inséré en direct
 * depuis le dernier dump (#308, `gcd_id` au-delà de son `max_gcd_id`) doit
 * figurer dans le nouveau — sinon la bascule le supprimerait. Un fascicule
 * ancien qui a reçu un code entre deux dumps (id sous le seuil) n'est pas
 * contrôlé : le dump suivant le porte, ou l'API le réinsère (review #434, 5).
 * Rend les manquants, triés.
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

export type RefreshOptions = {
  zipPath: string;
  /** Recharger un dump pas plus récent que le dernier (un chargement raté à rejouer). */
  force: boolean;
  /**
   * Charger malgré des fascicules insérés en direct absents du dump — après
   * avoir vérifié sur comics.org qu'ils ont disparu ou perdu leurs codes : le
   * dump est la référence (review #434, 3). Jamais par défaut.
   */
  acceptMissing: boolean;
};

const FLAG_OPTIONS = ["--force", "--accept-missing"] as const;

/**
 * La ligne de commande : `--zip <chemin>` (sinon le défaut), `--force`,
 * `--accept-missing`. Une option inconnue ou mal formée (`--zip=…`) est une
 * ERREUR, jamais ignorée : le zip par défaut partirait à sa place (review #434, 9).
 */
export function refreshOptionsOf(argv: readonly string[], defaultZip: string): RefreshOptions {
  let zipPath = defaultZip;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--zip") {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error("--zip attend un chemin : npm run gcd:refresh -- --zip C:/chemin/current.zip");
      }
      zipPath = value;
      index += 1;
    } else if (!(FLAG_OPTIONS as readonly string[]).includes(argument)) {
      throw new Error(`Option inconnue : ${argument} — attendu : --zip <chemin>, ${FLAG_OPTIONS.join(", ")}`);
    }
  }
  return { zipPath, force: argv.includes("--force"), acceptMissing: argv.includes("--accept-missing") };
}

/** L'identifiant GCD d'une ligne de CSV (première colonne : `gcd_id` des fascicules, `id` des séries), ou null pour l'en-tête. */
export function csvRowIdOf(line: string): number | null {
  const match = /^(\d+),/.exec(line);
  return match ? Number(match[1]) : null;
}
