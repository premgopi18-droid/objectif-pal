/**
 * Extrait du dump GCD la table de correspondance `barcode → issue`, en CSV prêt pour Supabase.
 *
 * On ne garde que ce qui sert à identifier un bouquin scanné :
 *   - les issues QUI ONT un code-barres ou un ISBN (584 222 lignes pour le dump du 01/12/2026) ;
 *   - les séries et éditeurs correspondants, pour l'affichage.
 *
 * Les issues sont lues AVANT les séries (ordre alphabétique du dump MySQL, ordre de
 * `COLUMNS` pour SQLite) : on bufferise les issues retenues en mémoire et on n'écrit
 * qu'à la fin, une fois les séries connues.
 *
 * DEUX FORMATS de dump (06/12/2026) : GCD distribue désormais une base SQLite (`.db`,
 * 7,4 Go pour le dump du 01/12/2026) en plus du dump MySQL (`.sql`). Mêmes tables, mêmes
 * colonnes (mesuré) : seule la LECTURE change — `node:sqlite` pour le `.db`, le parseur
 * d'INSERT en flux pour le `.sql` —, et le format se reconnaît à l'EN-TÊTE du fichier,
 * pas à son extension. Les deux passent par les MÊMES fonctions de tri (`handlePublisher`,
 * `handleSeries`, `handleIssue`), qui lisent les champs en texte : un NULL vaut « NULL »
 * et seuls les champs passés par `isNullField` le traitent comme vide.
 *
 * Les colonnes lues sont DÉCLARÉES (`COLUMNS`) : une colonne absente du dump (renommée,
 * retirée) fait échouer l'export au lieu de produire des « NULL » ou des `false` en
 * silence — un `is_current` tout à faux clôturerait les séries du référentiel (review #359).
 *
 * Usage :
 *   node scripts/gcd-export.mjs "C:/Users/premg/Downloads/current/2026-12-01.db"
 *   node scripts/gcd-export.mjs "C:/Users/premg/Downloads/current/2026-07-01.sql"
 *
 * Produit dans data/ :
 *   gcd_issues.csv     gcd_id, barcode, barcode_prefix, series_id, number, page_count, key_date, isbn, title,
 *                      on_sale_date
 *   gcd_series.csv     id, name, format, year_began, publisher_name, language_id,
 *                      is_current, year_ended, issue_count, last_number
 *
 * `last_number` (suivi de séries, 14/09/2026) : le `number` du fascicule `last_issue_id`
 * s'il est purement numérique — le total d'une série close. Les issues précèdent les
 * séries dans le dump : on mémorise le numéro de CHAQUE issue non supprimée (2,6 M
 * entrées, ~150 Mo) pour le retrouver quand les séries arrivent.
 *
 * `gcd_id` n'est pas cosmétique : c'est lui qui permettra d'interroger Metron par `?gcd_id=`,
 * le filtre le plus précis pour récupérer LA bonne couverture (bien mieux qu'une recherche
 * par titre, qui confond les variantes).
 *
 * Licence : données GCD en CC BY-SA 4.0 → l'app DOIT créditer la Grand Comics Database.
 */

import { closeSync, createReadStream, createWriteStream, openSync, readSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";

const dumpPath = process.argv[2];
if (!dumpPath) {
  console.error('Usage : node scripts/gcd-export.mjs "<chemin vers le .db ou le .sql>"');
  process.exit(1);
}

const OUTPUT_DIRECTORY = new URL("../data/", import.meta.url);
/** Les colonnes lues, par table — dans l'ordre de lecture (les issues avant les séries). */
const COLUMNS = {
  gcd_issue: [
    "id", "deleted", "series_id", "number", "title", "barcode", "isbn", "valid_isbn",
    "page_count", "key_date", "on_sale_date", "on_sale_date_uncertain",
  ],
  gcd_series: [
    "id", "name", "format", "year_began", "year_ended", "publisher_id", "language_id",
    "is_current", "issue_count", "last_issue_id",
  ],
  gcd_publisher: ["id", "name"],
};
const TRACKED_TABLES = new Set(Object.keys(COLUMNS));

/** L'accès à une ligne par nom de colonne, refusé pour une colonne non déclarée. */
function rowReader(table, read) {
  const declared = new Set(COLUMNS[table]);
  return (name) => {
    if (!declared.has(name)) throw new Error(`${table}.${name} : colonne lue mais non déclarée dans COLUMNS`);
    return read(name);
  };
}

/** Découpe les valeurs d'un INSERT MySQL en lignes de champs. */
function* parseRows(values) {
  let index = 0;
  while (index < values.length) {
    if (values[index] !== "(") {
      index += 1;
      continue;
    }
    index += 1;
    const fields = [];
    let field = "";
    let inString = false;

    while (index < values.length) {
      const char = values[index];
      if (inString) {
        if (char === "\\") {
          const next = values[index + 1];
          field += next === "n" ? " " : next === "t" ? " " : next;
          index += 2;
          continue;
        }
        if (char === "'") {
          if (values[index + 1] === "'") {
            field += "'";
            index += 2;
            continue;
          }
          inString = false;
          index += 1;
          continue;
        }
        field += char;
        index += 1;
        continue;
      }
      if (char === "'") {
        inString = true;
        index += 1;
        continue;
      }
      if (char === ",") {
        fields.push(field);
        field = "";
        index += 1;
        continue;
      }
      if (char === ")") {
        fields.push(field);
        index += 1;
        break;
      }
      field += char;
      index += 1;
    }
    yield fields;
  }
}

const toCsvField = (value) => {
  // SQLite rend les caractères bruts (le `.sql` les échappait) : un \r isolé casserait
  // le COPY, un NUL l'encodage.
  const text = String(value ?? "").replace(/[\r\n\0]+/g, " ").trim();
  return /[",;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const toCsvLine = (fields) => fields.map(toCsvField).join(",") + "\n";

const issues = []; // { barcode, prefix, seriesId, number, pageCount, keyDate, isbn, title }
const seriesById = new Map();
const publisherNameById = new Map();
/** id → number de chaque issue (non supprimée, variante comprise) — pour `last_issue_id`. */
const issueNumberById = new Map();

/** Une ligne de dump, vue par nom de colonne et TOUJOURS en texte (un NULL vaut « NULL »). */
const isNullField = (value) => value === undefined || value === null || value === "NULL";

function handlePublisher(get) {
  publisherNameById.set(get("id"), get("name"));
}

function handleSeries(get) {
  seriesById.set(get("id"), {
    name: get("name"),
    format: get("format"),
    yearBegan: get("year_began"),
    publisherId: get("publisher_id"),
    languageId: get("language_id"),
    isCurrent: get("is_current") === "1",
    yearEnded: isNullField(get("year_ended")) ? "" : get("year_ended"),
    issueCount: isNullField(get("issue_count")) ? "" : get("issue_count"),
    lastIssueId: get("last_issue_id"),
  });
}

function handleIssue(get) {
  if (get("deleted") === "1") return;
  issueNumberById.set(get("id"), get("number"));

  const rawBarcode = isNullField(get("barcode")) ? "" : get("barcode").trim();
  const validIsbn = isNullField(get("valid_isbn")) ? "" : get("valid_isbn");
  const rawIsbn = isNullField(get("isbn")) ? "" : get("isbn");
  const isbn = (validIsbn || rawIsbn).replace(/[^\dX]/gi, "");

  // On garde tout ce qui est SCANNABLE : un code-barres OU un ISBN.
  // Ne garder que les code-barres nous ferait rater la BD franco-belge, que GCD indexe
  // massivement (89 314 issues en français) mais le plus souvent par ISBN seul — alors
  // qu'un code-barres de BD EST son ISBN (EAN-13). On les jetterait pour rien.
  if (!rawBarcode && !isbn) return;

  const shared = {
    gcdId: get("id"),
    seriesId: get("series_id"),
    number: get("number"),
    pageCount: isNullField(get("page_count")) ? "" : get("page_count"),
    keyDate: get("key_date"),
    // La date de MISE EN VENTE (#357) — vide quand GCD la dit incertaine :
    // une date douteuse ne doit pas trier un livre. Les zéros (« 2025-05-00 »)
    // passent tels quels, la lecture côté app réduit la précision.
    onSaleDate: get("on_sale_date_uncertain") === "1" || isNullField(get("on_sale_date")) ? "" : get("on_sale_date").trim(),
    isbn,
    title: get("title"),
  };

  // GCD sépare parfois plusieurs codes (variantes) par ';' ou espace : une ligne par code.
  const codes = rawBarcode.split(/[;\s]+/).filter((code) => /^\d{8,}$/.test(code));

  if (codes.length === 0) {
    // Pas de code-barres, mais un ISBN : la ligne reste scannable via l'EAN-13.
    issues.push({ ...shared, barcode: "", prefix: "" });
    return;
  }

  for (const barcode of codes) {
    issues.push({
      ...shared,
      barcode,
      // Les 12 premiers chiffres identifient le TITRE : c'est ce qui permet de retrouver
      // la série quand le scan rate le supplément de 5 chiffres.
      prefix: barcode.slice(0, 12),
    });
  }
}

const HANDLERS = { gcd_publisher: handlePublisher, gcd_series: handleSeries, gcd_issue: handleIssue };

/** Le dump MySQL (`.sql`) : les INSERT lus en flux, les colonnes prises dans les CREATE TABLE. */
async function readMysqlDump(path) {
  const columnsByTable = new Map();
  let currentCreateTable = null;
  const stream = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });

  for await (const line of stream) {
    const createMatch = line.match(/^CREATE TABLE `(\w+)`/);
    if (createMatch) {
      currentCreateTable = TRACKED_TABLES.has(createMatch[1]) ? createMatch[1] : null;
      if (currentCreateTable) columnsByTable.set(currentCreateTable, []);
      continue;
    }
    if (currentCreateTable) {
      const columnMatch = line.match(/^\s+`(\w+)`\s/);
      if (columnMatch) columnsByTable.get(currentCreateTable).push(columnMatch[1]);
      if (line.startsWith(")")) currentCreateTable = null;
      continue;
    }

    const insertMatch = line.match(/^INSERT INTO `(\w+)` VALUES /);
    if (!insertMatch || !TRACKED_TABLES.has(insertMatch[1])) continue;
    const table = insertMatch[1];
    const columns = columnsByTable.get(table) ?? [];
    const missing = COLUMNS[table].filter((name) => !columns.includes(name));
    if (missing.length > 0) throw new Error(`${table} : colonnes absentes du dump — ${missing.join(", ")}`);
    for (const row of parseRows(line.slice(insertMatch[0].length))) {
      HANDLERS[table](rowReader(table, (name) => row[columns.indexOf(name)]));
    }
  }
}

/**
 * La base SQLite (`.db`) : lue en lecture seule, ligne à ligne (`iterate`). Les valeurs
 * typées de SQLite repassent en TEXTE pour parler comme le dump MySQL : NULL → « NULL »,
 * 1 → « 1 », 196 → « 196 ».
 */
async function readSqliteDump(path) {
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    for (const table of TRACKED_TABLES) {
      // Colonnes explicites : une colonne disparue lève « no such column ».
      const statement = database.prepare(`select ${COLUMNS[table].join(", ")} from ${table}`);
      for (const row of statement.iterate()) {
        HANDLERS[table](rowReader(table, (name) => (row[name] === null ? "NULL" : String(row[name]))));
      }
    }
  } finally {
    database.close();
  }
}

/** Une base SQLite commence par ces 16 octets, quelle que soit son extension. */
const SQLITE_HEADER = "SQLite format 3\0";

function isSqliteFile(path) {
  const descriptor = openSync(path, "r");
  try {
    const header = Buffer.alloc(SQLITE_HEADER.length);
    readSync(descriptor, header, 0, header.length, 0);
    return header.toString("latin1") === SQLITE_HEADER;
  } finally {
    closeSync(descriptor);
  }
}

console.log("Lecture du dump…");
if (isSqliteFile(dumpPath)) await readSqliteDump(dumpPath);
else await readMysqlDump(dumpPath);

if (issues.length === 0) {
  // Un fichier illisible (binaire passé au parseur MySQL, dump tronqué) ne doit pas
  // écraser data/ avec des CSV vides.
  console.error("Aucune issue retenue : ce fichier n'est pas un dump GCD lisible. data/ n'est pas touché.");
  process.exit(1);
}

console.log(`\n${issues.length.toLocaleString("fr-FR")} lignes barcode retenues. Écriture des CSV…`);

await mkdir(OUTPUT_DIRECTORY, { recursive: true });

const issuesFile = createWriteStream(new URL("gcd_issues.csv", OUTPUT_DIRECTORY));
issuesFile.write("gcd_id,barcode,barcode_prefix,series_id,number,page_count,key_date,isbn,title,on_sale_date\n");

// On ne garde que les séries réellement référencées par une issue code-barrée.
const usedSeriesIds = new Set();

for (const issue of issues) {
  usedSeriesIds.add(issue.seriesId);
  issuesFile.write(
    toCsvLine([
      issue.gcdId,
      issue.barcode,
      issue.prefix,
      issue.seriesId,
      issue.number,
      issue.pageCount,
      issue.keyDate,
      issue.isbn,
      issue.title,
      issue.onSaleDate,
    ]),
  );
}
issuesFile.end();

const seriesFile = createWriteStream(new URL("gcd_series.csv", OUTPUT_DIRECTORY));
seriesFile.write("id,name,format,year_began,publisher,language_id,is_current,year_ended,issue_count,last_number\n");

/** Le numéro du dernier fascicule s'il est purement numérique (« 12 », pas « [nn] » ni « 41 (842) »), sinon vide. */
const lastNumberOf = (lastIssueId) => {
  const number = issueNumberById.get(lastIssueId);
  // Même règle que `numericIssueNumber` (lib/resolution/providers/gcd-live.ts, #308)
  // et que la RPC `gcd_series_max_issue_numbers` : un entier de cinq chiffres au plus.
  return number !== undefined && /^\d{1,5}$/.test(number) ? String(Number(number)) : "";
};

for (const seriesId of usedSeriesIds) {
  const series = seriesById.get(seriesId);
  if (!series) continue;
  seriesFile.write(
    toCsvLine([
      seriesId,
      series.name,
      series.format,
      series.yearBegan,
      publisherNameById.get(series.publisherId) ?? "",
      series.languageId,
      series.isCurrent ? "true" : "false",
      series.yearEnded,
      series.issueCount,
      lastNumberOf(series.lastIssueId),
    ]),
  );
}
seriesFile.end();

console.log(`  data/gcd_issues.csv  → ${issues.length.toLocaleString("fr-FR")} lignes`);
console.log(`  data/gcd_series.csv  → ${usedSeriesIds.size.toLocaleString("fr-FR")} séries`);
console.log("\nPrêt à charger dans Supabase (COPY).");
