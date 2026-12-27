import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import { POSTGREST_MAX_ROWS } from "@/lib/supabase/pagination";

/**
 * Le plafond RÉEL de la prod (#377, review #379). `fetchAllRows` tient la fin
 * d'une liste pour acquise dès qu'une page rend moins de `POSTGREST_MAX_ROWS`
 * lignes : si la prod descendait sous cette constante, chaque page paraîtrait
 * la dernière et TOUTES les listes seraient tronquées en silence. Et
 * `supabase/config.toml` ne règle que le local — seule une mesure contre la
 * prod le prouve.
 *
 * On demande UNE ligne de plus que le plafond sur `gcd_issues` (559 516 lignes,
 * lisible par tout compte connecté) : la prod doit en rendre EXACTEMENT
 * `POSTGREST_MAX_ROWS`. Moins = plafond abaissé (troncature) ; plus = plafond
 * relevé (la constante ment, à réaligner).
 *
 * Mêmes comptes de TEST que le cloisonnement RLS, même job quotidien.
 */

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "ISOLATION_TEST_USER_A_EMAIL",
  "ISOLATION_TEST_USER_A_PASSWORD",
] as const;
const isRequested = process.env.INTEGRATION_ISOLATION === "1";
const missingEnv = REQUIRED_ENV.filter((name) => !process.env[name]);
const shouldRun = isRequested && missingEnv.length === 0;

// Demandé mais un secret manque (renommé, expiré côté Actions) : on ÉCHOUE au
// lieu de sauter — un contrat qui se tait en vert ne prouve rien (review 2 de #379).
describe.runIf(isRequested && missingEnv.length > 0)("le plafond PostgREST de la prod (max_rows)", () => {
  it("a tous ses secrets", () => {
    expect(missingEnv).toEqual([]);
  });
});

// 30 s comme les autres contrats prod (runner aux US ↔ base en Europe).
const INTEGRATION_TIMEOUT_MS = 30000;

describe.runIf(shouldRun)("le plafond PostgREST de la prod (max_rows)", () => {
  it(
    `rend exactement ${POSTGREST_MAX_ROWS} lignes quand on en demande une de plus`,
    async () => {
      const client = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL as string,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
        { auth: { persistSession: false } },
      );
      const { error: signInError } = await client.auth.signInWithPassword({
        email: process.env.ISOLATION_TEST_USER_A_EMAIL as string,
        password: process.env.ISOLATION_TEST_USER_A_PASSWORD as string,
      });
      expect(signInError).toBeNull();

      const { data, error } = await client
        .from("gcd_issues")
        .select("gcd_id")
        .order("gcd_id", { ascending: true })
        .range(0, POSTGREST_MAX_ROWS);
      expect(error).toBeNull();
      expect(data).toHaveLength(POSTGREST_MAX_ROWS);
    },
    INTEGRATION_TIMEOUT_MS,
  );
});
