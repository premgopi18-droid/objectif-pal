import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Contrat anti-troncature (#377), dans l'esprit de ceux du scanner (#60) et des
 * garde-fous plateforme (#167) : ce bug se casse en SILENCE. PostgREST plafonne
 * toute réponse à `max_rows` (1 000) sans erreur — une lecture de liste non
 * bornée rend les 1 000 premières lignes, le build passe, les tests passent, et
 * seul un compte au-delà du seuil voit des chiffres faux. D'où une assertion
 * sur la forme du code lui-même.
 *
 * La règle : toute LECTURE (`.select(`) d'une table est bornée — paginée
 * (`.range(`, via `fetchAllRows` / `fetchAllRowsOrError`), plafonnée
 * (`.limit(`), unitaire (`.single(`, `.maybeSingle(`, `.eq("id"`, `.in("id"`),
 * ou un simple compte (`head: true`). Les écritures (`.insert(`, `.update(`,
 * `.upsert(`, `.delete(`) ne rendent que ce qu'elles écrivent : hors champ.
 * Une lecture qui ne peut PAS dépasser le seuil par construction s'inscrit dans
 * `BOUNDED_BY_DESIGN`, avec sa raison — et une entrée devenue inutile fait
 * échouer le test, pour que la liste ne pourrisse pas.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const SCANNED_DIRECTORIES = ["app", "lib", "components", "scripts"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts"]);

/** `fichier::table` → pourquoi la lecture ne peut pas franchir 1 000 lignes. */
const BOUNDED_BY_DESIGN: Record<string, string> = {
  "app/(app)/bilan/annee/[an]/page.tsx::monthly_objectives": "bornée à l'année : 12 mois au plus",
  "app/(app)/bilan/annee/[an]/page.tsx::monthly_picks": "bornée à l'année : quelques coups de cœur par mois",
  "app/(app)/bilan/page.tsx::monthly_objectives": "une ligne par mois : 12 par an",
  "app/(app)/bilan/page.tsx::monthly_picks": "quelques coups de cœur par mois",
  "app/(app)/bilan/page.tsx::monthly_reveals": "un reveal par mois",
  "app/(app)/journal/page.tsx::journal_entries": "paginée plus bas (`.range` sur la requête construite)",
  "app/(app)/profil/page.tsx::monthly_reports": "un agrégat par mois",
  "app/(app)/profil/page.tsx::monthly_picks": "quelques coups de cœur par mois",
  "lib/bilan/report-sync.ts::monthly_reports": "un agrégat par mois",
  "lib/books/actions.ts::purchases": "les faits d'UN livre (`.eq(\"book_id\")`)",
  "lib/books/actions.ts::readings": "les faits d'un livre, ou d'une sélection bornée par la validation du lot",
  "lib/books/actions.ts::ownerships": "les faits d'UN livre (`.eq(\"book_id\")`)",
  "lib/books/library-lookup.ts::books": "plafonnée plus bas (`.limit(2)` sur la requête construite)",
  "lib/circle/actions.ts::friendships": "le cercle est plafonné bien sous 1 000 (ouverture à ~100 comptes)",
  "lib/circle/queries.ts::friendships": "le cercle est plafonné bien sous 1 000 (ouverture à ~100 comptes)",
  "lib/circle/report-queries.ts::friendships": "le cercle est plafonné bien sous 1 000 (ouverture à ~100 comptes)",
  "lib/circle/report-queries.ts::monthly_reports": "un agrégat par mois",
  "lib/circle/report-queries.ts::monthly_picks": "quelques coups de cœur par mois",
  "lib/circle/report-queries.ts::monthly_reveals": "un reveal par mois",
  "lib/resolution/providers/gcd.ts::gcd_issues": "`.in()` sur les codes d'UN scan : quelques lignes",
  "lib/series/known-max.ts::series_external_ids": "`.in()` sur les séries de l'utilisateur, ~1 lien par série",
  "lib/series/queries.ts::friendships": "le cercle est plafonné bien sous 1 000 (ouverture à ~100 comptes)",
  // Les scripts (clé service : TOUS les comptes) — bornés par lot de clés uniques ou par compte.
  "scripts/books-published-date-backfill.mts::barcode_cache": "lot de codes uniques, et `assertNotTruncated` sur la réponse",
  "scripts/covers-internalize.mts::books": "plafonnée plus bas (`.limit(MAX_PER_RUN)` sur la requête construite)",
  "scripts/materialize-monthly-reports.mts::monthly_objectives": "un compte (`.eq(\"user_id\")`), une ligne par mois",
  "scripts/materialize-monthly-reports.mts::profiles": "un profil par compte : ouverture plafonnée à ~100 comptes",
  "scripts/materialize-monthly-reports.mts::monthly_reports": "un compte (`.eq(\"user_id\")`), un agrégat par mois",
  "scripts/series-anilist-facts.mts::series_external_ids": "lot de 200 séries, au plus un lien AniList par série",
  "scripts/series-bnf-refs.mts::series_external_ids": "lot de 200 séries, quelques éditions BnF par série",
  "scripts/series-gcd-live.mts::gcd_issues": "lot de 200 `gcd_id` uniques",
  "scripts/series-link-backfill.mts::gcd_issues": "lot de `gcd_id` uniques",
  "scripts/series-link-backfill.mts::barcode_cache": "lot de codes uniques (clé primaire)",
};

const BOUNDED_MARKERS = [/\.range\(/, /\.limit\(/, /\.single\(/, /\.maybeSingle\(/, /\.eq\("id",/, /\.in\("id",/, /head:\s*true/];
const WRITE_MARKERS = [/\.insert\(/, /\.update\(/, /\.upsert\(/, /\.delete\(/];

function listSourceFiles(directory: string): string[] {
  return readdirSync(path.join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(relative);
    const isTest = /\.test\.(ts|tsx|mts)$/.test(entry.name);
    return SOURCE_EXTENSIONS.has(path.extname(entry.name)) && !isTest ? [relative] : [];
  });
}

/** Retire les commentaires : ils CITENT `.range(` et `.from("…")` en prose. */
// Les sauts de ligne des blocs sont conservés : les numéros de ligne rapportés restent justes.
const stripComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ""))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/**
 * La chaîne d'appels qui part de `.from(` : on avance parenthèse par
 * parenthèse tant que le maillon suivant commence par `.` — la fin de la
 * chaîne est la première parenthèse fermante (au niveau 0) qui n'est pas
 * suivie d'un appel chaîné.
 */
function chainFrom(source: string, start: number): string {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const character = source[index];
    if (character === "(") depth += 1;
    if (character === ")") {
      depth -= 1;
      if (depth === 0) {
        const rest = source.slice(index + 1);
        if (!/^\s*\./.test(rest)) return source.slice(start, index + 1);
      }
    }
    index += 1;
  }
  return source.slice(start);
}

/** Une chaîne `.from(…)…` est-elle une lecture de liste non bornée ? */
const isUnboundedRead = (chain: string) =>
  /\.select\(/.test(chain) &&
  !WRITE_MARKERS.some((marker) => marker.test(chain)) &&
  !BOUNDED_MARKERS.some((marker) => marker.test(chain));

/** Les lectures non bornées d'un source : `[table, ligne]`. */
function unboundedReadsIn(rawSource: string): { table: string; line: number }[] {
  const source = stripComments(rawSource.replace(/\r\n/g, "\n"));
  return [...source.matchAll(/\.from\("([a-z_]+)"\)/g)].flatMap((match) =>
    isUnboundedRead(chainFrom(source, match.index))
      ? [{ table: match[1], line: source.slice(0, match.index).split("\n").length }]
      : [],
  );
}

type UnboundedRead = { key: string; line: number };

function findUnboundedReads(): UnboundedRead[] {
  return SCANNED_DIRECTORIES.flatMap(listSourceFiles).flatMap((file) =>
    unboundedReadsIn(readFileSync(path.join(ROOT, file), "utf8")).map(({ table, line }) => ({ key: `${file}::${table}`, line })),
  );
}

describe("aucune lecture de liste non bornée (#377 — PostgREST tronque en silence à 1 000)", () => {
  const unbounded = findUnboundedReads();

  it("toute lecture non bornée est paginée, ou justifiée dans BOUNDED_BY_DESIGN", () => {
    const unjustified = unbounded.filter((read) => !(read.key in BOUNDED_BY_DESIGN)).map((read) => `${read.key} (ligne ${read.line})`);
    expect(unjustified).toEqual([]);
  });

  it("aucune justification périmée : chaque entrée correspond encore à une lecture", () => {
    const stillPresent = new Set(unbounded.map((read) => read.key));
    expect(Object.keys(BOUNDED_BY_DESIGN).filter((key) => !stillPresent.has(key))).toEqual([]);
  });

  it("le détecteur distingue les cas (témoins)", () => {
    const bare = `// la PAL\nconst { data } = await supabase\n  .from("books")\n  .select("id")\n  .is("deleted_at", null);`;
    expect(unboundedReadsIn(bare)).toEqual([{ table: "books", line: 3 }]);
    // Paginée : la chaîne se poursuit après les parenthèses imbriquées.
    expect(unboundedReadsIn(`supabase.from("books").select("id, readings (status)").order("id").range(from, to)`)).toEqual([]);
    // Écriture qui rend ce qu'elle écrit.
    expect(unboundedReadsIn(`supabase.from("readings").update({ status: "finished" }).in("book_id", ids).select("id")`)).toEqual([]);
    // Une lecture qui ne vit que dans un commentaire n'est pas une lecture.
    expect(unboundedReadsIn(`/* supabase.from("books").select("id") */ const x = 1;`)).toEqual([]);
    // La chaîne s'arrête à la fin de l'expression : un `.range` d'une AUTRE requête ne la borne pas.
    expect(unboundedReadsIn(`const a = supabase.from("books").select("id");\nconst b = other.range(0, 9);`)).toHaveLength(1);
  });
});
