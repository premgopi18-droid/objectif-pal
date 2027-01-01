import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { POSTGREST_MAX_ROWS } from "./pagination";

/**
 * Contrat anti-troncature (#377), dans l'esprit de ceux du scanner (#60) et des
 * garde-fous plateforme (#167) : ce bug se casse en SILENCE. PostgREST plafonne
 * toute réponse à `max_rows` (1 000) sans erreur — une lecture de liste non
 * bornée rend les 1 000 premières lignes, le build passe, les tests passent, et
 * seul un compte au-delà du seuil voit des chiffres faux.
 *
 * Le code est lu par l'ANALYSEUR de TypeScript, pas par des expressions
 * régulières (review #379) : chaînes, gabarits et commentaires ne trompent
 * personne. Pour chaque requête Supabase, on reconstitue sa chaîne d'appels
 * (`.from("t").select(…).eq(…)…`) et on applique trois règles :
 *
 *  1. Toute LECTURE est bornée — `.select(` d'une table, ou `.rpc(` d'une
 *     fonction qui rend une TABLE (déduit des types générés : `Returns: …[]`).
 *     Bornée = `.range` / `.limit` / `.single` / `.maybeSingle`, un `id` précis
 *     (`.eq("id")`, `.in("id")` — la liste, elle, n'est pas mesurée : une
 *     liste qui grandit avec le compte lâche par l'URL bien avant 1 000
 *     lignes, à surveiller en review) ou un simple compte (`head: true`). Les
 *     écritures (`.insert` / `.update` / `.upsert` / `.delete`) rendent ce
 *     qu'elles écrivent : hors champ.
 *  2. Un `.range` ne prend que les bornes de SA page — les paramètres de la
 *     fonction qui l'entoure, celle que `fetchAllRows` appelle. Un
 *     `.range(0, depth)` demanderait au serveur plus que son plafond (le bug du
 *     Journal au-delà de 1 000 lectures, review #379).
 *  3. Un `.range` est TRIÉ (`.order`) : une pagination par offset sans ordre
 *     peut sauter une ligne entre deux pages. Que la clé soit UNIQUE, le
 *     contrat ne peut pas le savoir : ça se vérifie en review.
 *  4. Un `.limit` littéral ne dépasse pas le plafond : au-delà, PostgREST
 *     tronquerait quand même.
 *  5. Un `.from("t")` sans opération dans sa chaîne (le `.select` viendrait
 *     dans une autre instruction) est signalé comme une lecture non bornée :
 *     on ne justifie que ce qu'on voit.
 *
 * Ce qui ne peut PAS dépasser le seuil par construction s'inscrit dans
 * `BOUNDED_BY_DESIGN`, avec sa raison et son NOMBRE exact d'occurrences : une
 * nouvelle lecture du même fichier sur la même table fait échouer le test, une
 * justification devenue sans objet aussi.
 *
 * Limites assumées (review 2 de #379) : une requête construite en plusieurs
 * instructions (`let query = …; query = query.eq(…)`) n'est vue qu'à sa racine
 * — elle s'inscrit donc ici, et sa borne se vérifie à la review ; la règle 2 se
 * contourne avec une fonction `(a, b)` appelée à la main ; un compte par clé
 * laisse passer l'ÉCHANGE d'une lecture contre une autre dans le même fichier.
 * Le contrat attrape la dérive ordinaire, pas la malveillance.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const SCANNED_DIRECTORIES = ["app", "lib", "components", "scripts"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts"]);

/** `fichier::table` (ou `fichier::rpc:fonction`) → combien de lectures non bornées, et pourquoi c'est sans risque. */
const BOUNDED_BY_DESIGN: Record<string, { count: number; reason: string }> = {
  "app/(app)/bilan/annee/[an]/page.tsx::monthly_objectives": { count: 1, reason: "bornée à l'année : 12 mois au plus" },
  "app/(app)/bilan/annee/[an]/page.tsx::monthly_picks": { count: 1, reason: "bornée à l'année : 3 distinctions × 12 mois au plus" },
  "app/(app)/bilan/page.tsx::monthly_objectives": { count: 1, reason: "une ligne par mois : 12 par an" },
  "app/(app)/bilan/page.tsx::monthly_picks": { count: 1, reason: "3 distinctions par mois au plus (unique user_id, month, kind)" },
  "app/(app)/bilan/page.tsx::monthly_reveals": { count: 1, reason: "un reveal par mois" },
  "app/(app)/journal/page.tsx::journal_entries": {
    count: 1,
    reason: "requête construite en plusieurs instructions, bornée par `.range(from, to)` dans `fetchAllRowsOrError`",
  },
  "app/(app)/profil/page.tsx::monthly_reports": { count: 1, reason: "un agrégat par mois" },
  "app/(app)/profil/page.tsx::monthly_picks": { count: 1, reason: "3 distinctions par mois au plus" },
  "lib/bilan/report-sync.ts::monthly_reports": { count: 1, reason: "un agrégat par mois" },
  "lib/books/actions.ts::readings": {
    count: 1,
    reason: "les lectures d'un lot de `MAX_BULK_BOOKS` (100) livres au plus — quelques lectures chacun",
  },
  "lib/loans/journal-loans.ts::loans": {
    count: 1,
    reason: "par lots de 200 lectures du Journal (`in(reading_id)`) : ≈ un emprunt par lecture (pas d'unicité en base, mais une lecture n'en porte qu'un par le geste), loin du plafond de 1 000",
  },
  "lib/books/book-writes.ts::purchases": { count: 1, reason: "les faits d'UN livre (`.eq(\"book_id\")`, `loadPileFacts`)" },
  "lib/books/book-writes.ts::readings": { count: 1, reason: "les faits d'UN livre (`.eq(\"book_id\")`, `loadPileFacts`)" },
  "lib/books/book-writes.ts::ownerships": { count: 1, reason: "les faits d'UN livre (`.eq(\"book_id\")`, `loadPileFacts`)" },
  "lib/books/library-lookup.ts::books": { count: 1, reason: "requête construite, plafonnée par `.limit(2)` plus bas" },
  "lib/circle/actions.ts::friendships": { count: 1, reason: "le cercle d'un compte : ouverture plafonnée à ~100 comptes" },
  "lib/circle/actions.ts::rpc:search_circle_profiles": { count: 1, reason: "`limit 10` dans la fonction SQL" },
  "lib/circle/queries.ts::friendships": { count: 1, reason: "le cercle d'un compte : ouverture plafonnée à ~100 comptes" },
  "lib/circle/queries.ts::rpc:get_circle_profiles": { count: 1, reason: "les profils du cercle : ~100 comptes au plus" },
  "lib/circle/report-queries.ts::friendships": { count: 1, reason: "le cercle d'un compte : ouverture plafonnée à ~100 comptes" },
  "lib/circle/report-queries.ts::monthly_reports": { count: 1, reason: "les agrégats d'UN compte : un par mois" },
  "lib/circle/report-queries.ts::monthly_picks": { count: 1, reason: "3 distinctions par mois au plus, d'UN compte" },
  "lib/circle/report-queries.ts::monthly_reveals": { count: 1, reason: "un reveal par mois, d'UN compte" },
  "lib/circle/report-queries.ts::rpc:get_circle_profiles": { count: 1, reason: "les profils du cercle : ~100 comptes au plus" },
  "lib/covers/contributions.ts::rpc:get_cover_contributions": { count: 1, reason: "`limit 10` dans la fonction SQL" },
  "lib/resolution/providers/gcd.ts::gcd_issues": {
    count: 3,
    reason: "`.in()` sur les codes d'un scan, ou sur un lot de 200 `gcd_id` du rattrapage (≤ 2 lignes par `gcd_id` mesurées)",
  },
  "lib/series/known-max.ts::series_external_ids": {
    count: 1,
    reason: "`.in()` sur les séries d'UN compte ; la BnF donne un identifiant par édition (530 liens pour 545 séries au total)",
  },
  "lib/series/known-max.ts::rpc:gcd_series_max_issue_numbers": { count: 1, reason: "une ligne par série GCD demandée" },
  "lib/series/queries.ts::friendships": { count: 1, reason: "le cercle d'un compte : ouverture plafonnée à ~100 comptes" },
  "lib/series/queries.ts::rpc:get_circle_profiles": { count: 1, reason: "les profils du cercle : ~100 comptes au plus" },
  // Les scripts (clé service : TOUS les comptes) — bornés par lot de clés ou par compte.
  "scripts/books-published-date-backfill.mts::barcode_cache": {
    count: 1,
    reason: "lot de codes (clé primaire), et `assertNotTruncated` sur la réponse",
  },
  "scripts/covers-internalize.mts::books": { count: 1, reason: "requête construite, plafonnée par `.limit(MAX_PER_RUN)` plus bas" },
  "scripts/materialize-monthly-reports.mts::monthly_objectives": { count: 1, reason: "UN compte (`.eq(\"user_id\")`), une ligne par mois" },
  "scripts/materialize-monthly-reports.mts::profiles": { count: 1, reason: "un profil par compte : ouverture plafonnée à ~100 comptes" },
  "scripts/materialize-monthly-reports.mts::monthly_reports": { count: 1, reason: "UN compte (`.eq(\"user_id\")`), un agrégat par mois" },
  "scripts/series-anilist-facts.mts::series_external_ids": {
    count: 1,
    reason: "lot de 200 séries ; les liens AniList d'un manga se comptent sur les doigts",
  },
  "scripts/series-bnf-refs.mts::series_external_ids": { count: 1, reason: "lot de 200 séries, quelques éditions BnF par série" },
  "scripts/series-gcd-facts.mts::rpc:sync_series_facts_from_gcd": { count: 1, reason: "une ligne de totaux (agrégat SQL)" },
  "scripts/series-gcd-live.mts::gcd_issues": { count: 1, reason: "lot de 200 `gcd_id` (≤ 2 lignes par `gcd_id` mesurées)" },
  "scripts/series-link-backfill.mts::gcd_issues": { count: 1, reason: "lot de `gcd_id` (≤ 2 lignes par `gcd_id` mesurées)" },
  "scripts/series-link-backfill.mts::barcode_cache": { count: 1, reason: "lot de codes (clé primaire)" },
};

const BOUNDING_METHODS = new Set(["range", "limit", "single", "maybeSingle"]);
const WRITE_METHODS = new Set(["insert", "update", "upsert", "delete"]);
/** Les receveurs `.from(…)` qui ne sont pas Supabase (`Array.from`, `Buffer.from`…). */
const NON_SUPABASE_RECEIVERS = new Set(["Array", "Buffer", "Uint8Array", "Object", "Promise"]);

type ChainLink = { name: string; call: ts.CallExpression };
type Finding = {
  key: string;
  line: number;
  problem: "unbounded" | "range-outside-page" | "range-unordered" | "limit-over-cap";
};

/** `(x)`, `x!`, `x as T`, `x satisfies T` : des enveloppes qui ne changent pas la requête. */
const isTransparentWrapper = (node: ts.Node): node is ts.ParenthesizedExpression | ts.NonNullExpression | ts.AsExpression | ts.SatisfiesExpression =>
  ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node);

/** Remonte les enveloppes transparentes : `(supabase.from("t") as X).select` reste une chaîne. */
function unwrapUpward(node: ts.Expression): ts.Expression {
  let current = node;
  while (isTransparentWrapper(current.parent) && current.parent.expression === current) current = current.parent;
  return current;
}

const parse = (fileName: string, source: string) =>
  ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** Les fonctions SQL qui rendent une TABLE, lues dans les types générés (`Returns: { … }[]`). */
function setReturningFunctions(typesSource: string): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isPropertySignature(node) && node.name.getText() === "Functions" && node.type && ts.isTypeLiteralNode(node.type)) {
      for (const member of node.type.members) {
        if (!ts.isPropertySignature(member) || !member.type || !ts.isTypeLiteralNode(member.type)) continue;
        const returns = member.type.members.find((field) => ts.isPropertySignature(field) && field.name.getText() === "Returns");
        if (returns && ts.isPropertySignature(returns) && returns.type && ts.isArrayTypeNode(returns.type)) names.add(member.name.getText());
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parse("database.types.ts", typesSource));
  return names;
}

/** Les maillons chaînés APRÈS `.from(…)` / `.rpc(…)` — tant que l'appel suivant porte sur le résultat du précédent. */
function chainAfter(root: ts.CallExpression): ChainLink[] {
  const links: ChainLink[] = [];
  let current: ts.Expression = unwrapUpward(root);
  while (
    ts.isPropertyAccessExpression(current.parent) &&
    current.parent.expression === current &&
    ts.isCallExpression(current.parent.parent) &&
    current.parent.parent.expression === current.parent
  ) {
    links.push({ name: current.parent.name.text, call: current.parent.parent });
    current = unwrapUpward(current.parent.parent);
  }
  return links;
}

const isStringArgument = (call: ts.CallExpression, value: string) => {
  const first = call.arguments[0];
  return first !== undefined && ts.isStringLiteralLike(first) && first.text === value;
};

const isHeadOnlySelect = (call: ts.CallExpression) => {
  const options = call.arguments[1];
  return (
    options !== undefined &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) && property.name.getText() === "head" && property.initializer.kind === ts.SyntaxKind.TrueKeyword,
    )
  );
};

/** Vrai si `.range(a, b)` prend les deux premiers paramètres de la fonction qui l'entoure — les bornes d'une page. */
function rangeUsesPageBounds(call: ts.CallExpression): boolean {
  const [from, to] = call.arguments;
  if (!from || !to || !ts.isIdentifier(from) || !ts.isIdentifier(to)) return false;
  let node: ts.Node | undefined = call.parent;
  while (node && !ts.isArrowFunction(node) && !ts.isFunctionExpression(node) && !ts.isFunctionDeclaration(node)) node = node.parent;
  if (!node) return false;
  const parameters = node.parameters.map((parameter) => parameter.name.getText());
  return parameters[0] === from.text && parameters[1] === to.text;
}

/** Les manquements d'un source — `file` sert aux clés. */
function analyze(file: string, source: string, setReturning: Set<string>): Finding[] {
  const sourceFile = parse(file, source.replace(/\r\n/g, "\n"));
  const findings: Finding[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression.getText();
      const argument = node.arguments[0];
      let target: string | null = null;
      let isRead = false;
      const links = chainAfter(node);
      const names = new Set(links.map((link) => link.name));

      if (method === "from" && !NON_SUPABASE_RECEIVERS.has(receiver) && !receiver.endsWith(".storage")) {
        target = argument && ts.isStringLiteralLike(argument) ? argument.text : "<table dynamique>";
        const isWrite = [...names].some((name) => WRITE_METHODS.has(name));
        // Sans `.select` ni écriture dans sa chaîne, l'opération viendra plus
        // loin, hors de vue : traitée comme une lecture, à justifier (règle 5).
        isRead = !isWrite;
      } else if (method === "rpc" && argument !== undefined) {
        // Une fonction nommée par une variable : on ne sait pas ce qu'elle rend
        // — traitée comme une lecture, à justifier (review 2 de #379).
        target = ts.isStringLiteralLike(argument) ? `rpc:${argument.text}` : "rpc:<fonction dynamique>";
        isRead = ts.isStringLiteralLike(argument) ? setReturning.has(argument.text) : true;
      }

      if (target !== null && isRead) {
        const key = `${file}::${target}`;
        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const bounded =
          links.some((link) => BOUNDING_METHODS.has(link.name)) ||
          links.some((link) => (link.name === "eq" || link.name === "in") && isStringArgument(link.call, "id")) ||
          links.some((link) => link.name === "select" && isHeadOnlySelect(link.call));
        if (!bounded) findings.push({ key, line, problem: "unbounded" });
        for (const link of links.filter((candidate) => candidate.name === "range")) {
          if (!rangeUsesPageBounds(link.call)) findings.push({ key, line, problem: "range-outside-page" });
          if (!names.has("order")) findings.push({ key, line, problem: "range-unordered" });
        }
        for (const link of links.filter((candidate) => candidate.name === "limit")) {
          const size = link.call.arguments[0];
          if (size !== undefined && ts.isNumericLiteral(size) && Number(size.text) > POSTGREST_MAX_ROWS) {
            findings.push({ key, line, problem: "limit-over-cap" });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

function listSourceFiles(directory: string): string[] {
  return readdirSync(path.join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(relative);
    const isTest = /\.test\.(ts|tsx|mts)$/.test(entry.name);
    return SOURCE_EXTENSIONS.has(path.extname(entry.name)) && !isTest ? [relative] : [];
  });
}

const SET_RETURNING = setReturningFunctions(readFileSync(path.join(ROOT, "lib/supabase/database.types.ts"), "utf8"));

describe("aucune lecture de liste tronquée (#377 — PostgREST coupe en silence à 1 000)", () => {
  const findings = SCANNED_DIRECTORIES.flatMap(listSourceFiles).flatMap((file) =>
    analyze(file, readFileSync(path.join(ROOT, file), "utf8"), SET_RETURNING),
  );
  const describeFinding = (finding: Finding) => `${finding.key} (ligne ${finding.line})`;
  const unbounded = findings.filter((finding) => finding.problem === "unbounded");

  it("toute lecture de liste est bornée, ou justifiée — au nombre exact d'occurrences", () => {
    const counts = new Map<string, number>();
    for (const finding of unbounded) counts.set(finding.key, (counts.get(finding.key) ?? 0) + 1);
    const unjustified = unbounded
      .filter((finding) => counts.get(finding.key) !== BOUNDED_BY_DESIGN[finding.key]?.count)
      .map((finding) => `${describeFinding(finding)} — ${counts.get(finding.key)} trouvée(s), ${BOUNDED_BY_DESIGN[finding.key]?.count ?? 0} justifiée(s)`);
    expect(unjustified).toEqual([]);
  });

  it("aucune justification périmée : chaque entrée correspond encore à ses lectures", () => {
    const present = new Set(unbounded.map((finding) => finding.key));
    expect(Object.keys(BOUNDED_BY_DESIGN).filter((key) => !present.has(key))).toEqual([]);
  });

  // Règle structurelle, volontairement stricte : une méthode de classe, une
  // fermeture imbriquée ou une boucle `.range(from, from + 999)` échouent aussi.
  // La réponse est toujours la même : passer par fetchAllRows (review 2 de #379).
  it("chaque .range prend les bornes de sa page — passer par fetchAllRows, pas une boucle ni une taille à la main", () => {
    expect(findings.filter((finding) => finding.problem === "range-outside-page").map(describeFinding)).toEqual([]);
  });

  it("chaque .range est trié : une pagination sans ordre peut sauter une ligne", () => {
    expect(findings.filter((finding) => finding.problem === "range-unordered").map(describeFinding)).toEqual([]);
  });

  it(`chaque .limit littéral reste sous le plafond (${POSTGREST_MAX_ROWS})`, () => {
    expect(findings.filter((finding) => finding.problem === "limit-over-cap").map(describeFinding)).toEqual([]);
  });

  it("les types générés disent bien quelles RPC rendent une table", () => {
    expect(SET_RETURNING.has("get_circle_monthly_reports")).toBe(true);
    expect(SET_RETURNING.has("consume_action_quota")).toBe(false);
  });
});

describe("le détecteur lui-même (témoins)", () => {
  const problems = (source: string, setReturning = new Set<string>()) =>
    analyze("temoin.tsx", source, setReturning).map(({ problem, line }) => `${problem}@${line}`);

  it("attrape une lecture de liste nue, guillemets simples compris", () => {
    expect(problems(`// la PAL\nconst { data } = await supabase\n  .from('books')\n  .select("id");`)).toEqual(["unbounded@2"]);
  });

  it("accepte une page de fetchAllRows triée", () => {
    expect(problems(`fetchAllRows((from, to) => supabase.from("books").select("id").order("id").range(from, to));`)).toEqual([]);
  });

  it("refuse un .range de taille arbitraire, et un .range sans ordre", () => {
    expect(problems(`supabase.from("books").select("id").order("id").range(0, depth);`)).toEqual(["range-outside-page@1"]);
    expect(problems(`(from, to) => supabase.from("books").select("id").range(from, to);`)).toEqual(["range-unordered@1"]);
  });

  it("ignore les écritures, les comptes, les lectures unitaires et Array.from", () => {
    expect(problems(`supabase.from("readings").update({ status: "finished" }).in("book_id", ids).select("id");`)).toEqual([]);
    expect(problems(`supabase.from("books").select("id", { count: "exact", head: true });`)).toEqual([]);
    expect(problems(`supabase.from("books").select("id").eq("id", bookId).single();`)).toEqual([]);
    expect(problems(`const letters = Array.from(name);`)).toEqual([]);
  });

  it("ne se laisse tromper ni par un commentaire, ni par « /* » dans une chaîne", () => {
    expect(problems(`/* supabase.from("books").select("id") */ const x = 1;`)).toEqual([]);
    expect(problems(`const a = <input accept="image/*" />;\nconst b = supabase.from("books").select("id");\n// */`)).toEqual(["unbounded@2"]);
  });

  it("une RPC qui rend une table est une lecture ; une RPC scalaire ne l'est pas", () => {
    const setReturning = new Set(["get_circle_monthly_picks"]);
    expect(problems(`supabase.rpc("get_circle_monthly_picks");`, setReturning)).toEqual(["unbounded@1"]);
    expect(problems(`supabase.rpc("consume_action_quota", { action_kind: "scan" });`, setReturning)).toEqual([]);
  });

  it("voit à travers les parenthèses, « ! » et « as » (review 2 de #379)", () => {
    expect(problems(`(supabase.from("books")).select("id");`)).toEqual(["unbounded@1"]);
    expect(problems(`supabase.from("books")!.select("id");`)).toEqual(["unbounded@1"]);
    expect(problems(`(supabase.from("books") as Builder).select("id").limit(10);`)).toEqual([]);
  });

  it("signale un .from sans opération dans sa chaîne, un .limit trop large et une RPC nommée par variable", () => {
    expect(problems(`const books = supabase.from("books");\nbooks.select("id");`)).toEqual(["unbounded@1"]);
    expect(problems(`supabase.from("books").select("id").limit(5000);`)).toEqual(["limit-over-cap@1"]);
    expect(problems(`supabase.from("books").select("id").limit(500);`)).toEqual([]);
    expect(analyze("temoin.ts", `supabase.rpc(name);`, new Set()).map((finding) => finding.key)).toEqual(["temoin.ts::rpc:<fonction dynamique>"]);
  });

  it("signale une table dynamique — on ne justifie que ce qu'on nomme", () => {
    expect(analyze("temoin.ts", `admin.from(table).select("id");`, new Set()).map((finding) => finding.key)).toEqual([
      "temoin.ts::<table dynamique>",
    ]);
  });
});
