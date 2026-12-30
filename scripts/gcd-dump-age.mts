/**
 * L'âge du dernier dump GCD chargé (#360) — le rappel trimestriel de
 * gcd-dump-reminder.yml. Lit le dernier `gcd_imports`, décide
 * (`reminderDecision`) et rend la décision au workflow par `GITHUB_OUTPUT`
 * (`due`, `dump_date`, `age_days`, `title` — le titre ne s'écrit qu'ici) ; c'est le
 * workflow qui ouvre l'issue.
 *
 * Usage :
 *   npm run gcd:dump-age
 * Env : NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (secrets en CI,
 * .env.local en local). Une erreur de lecture rend le run rouge : panne ≠
 * « jamais chargé ».
 */

import { appendFileSync } from "node:fs";
import { appToday } from "@/lib/dates";
import { GCD_DUMP_REMINDER_TITLE, reminderDecision } from "./gcd-refresh-plan.mjs";
import { createAdminClientFromEnv } from "./lib/env.mjs";

const { admin } = createAdminClientFromEnv();
const { data, error } = await admin
  .from("gcd_imports")
  .select("dump_date")
  // Le dernier CHARGÉ — après un --force sur un dump plus ancien, c'est lui que la base porte.
  .order("loaded_at", { ascending: false })
  .order("id", { ascending: false })
  .limit(1)
  .maybeSingle();
if (error) throw new Error(`gcd_imports : ${error.message}`);

const dumpDate = data?.dump_date ?? null;
const { isDue, ageDays } = reminderDecision(dumpDate, appToday());
console.log(`Dernier dump chargé : ${dumpDate ?? "aucun"} — âge : ${ageDays ?? "inconnu"} j — rappel : ${isDue ? "oui" : "non"}`);

const output = process.env.GITHUB_OUTPUT;
if (output) appendFileSync(output, `due=${isDue}\ndump_date=${dumpDate ?? ""}\nage_days=${ageDays ?? ""}\ntitle=${GCD_DUMP_REMINDER_TITLE}\n`);
