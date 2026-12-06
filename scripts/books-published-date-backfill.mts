/**
 * Rattrapage des dates de parution (#357) — les livres scannés AVANT que la
 * cascade ne lise les dates n'en ont aucune : le tri « Parution » les
 * relèguerait tous en bas.
 *
 * Les sources, dans l'ordre de leur coût :
 *  1. GCD, chez nous (gratuit) : par `metadata_source_id` pour les livres
 *     GCD, par ISBN ou code-barres pour les autres — un match UNIQUE
 *     seulement (deux fascicules sous un code = on ne devine pas) ;
 *  2. la BnF (gratuite, polie : séquentielle, 150 ms, relances sur 429) pour
 *     les livres qu'aucun fascicule GCD ne date — l'autorité VF ;
 *  3. Google Books, pour préciser au jour — SOUS le quota global partagé
 *     avec l'app (900/jour) et un plafond propre au run (`--google-max`,
 *     300 par défaut) : le rattrapage ne doit pas priver les scans du jour.
 *  Metron n'est pas appelé : 15 req/min partagées, et GCD couvre la VO.
 *
 * Les réponses BnF et Google sont MÉMORISÉES dans `data/` (gitignoré) : un
 * ISBN déjà interrogé ne l'est plus (review #358 — sans ça, les ISBN sans
 * réponse repassaient en tête à chaque run et mangeaient le plafond). Relancer
 * le lendemain reprend donc vraiment où on s'est arrêté. `--refresh` oublie
 * la mémoire — OBLIGATOIRE après un changement des parseurs BnF ou Google :
 * la mémoire stocke des dates déjà parsées.
 *
 * L'écriture (`planPublishedDateBackfill`, testé) COMBLE un vide, PRÉCISE une
 * date que la nouvelle prolonge, REMPLACE une date qu'une machine a posée
 * (elle vaut exactement ce qu'une source donne) — et ne contredit jamais une
 * date qu'aucune source ne donne (saisie à la main). Chaque écriture est un
 * COMPARE-AND-SWAP sur la valeur lue : une édition entre lecture et écriture
 * gagne. Même règle sur `barcode_cache` (clé : l'EAN-13 pour un ISBN). Avec
 * le remplacement des écritures machine, l'ordre des runs est indifférent
 * (avant ou après un `gcd:load` qui apporte `on_sale_date`) ; recharger GCD
 * d'abord épargne seulement des appels Google. `published_date` ne périme
 * aucun bilan : le trigger des versions de faits ne la regarde pas.
 *
 * Usage :
 *   npm run books:published-backfill                             → DRY-RUN
 *   npm run books:published-backfill -- --apply                  → écrit
 *   npm run books:published-backfill -- --apply --google-max=0   → sans Google
 *   npm run books:published-backfill -- --refresh                → réinterroge BnF et Google
 *
 * Tous les comptes, volontairement (même règle que `series:backfill-bnf`) :
 * on ne fait que dater des éditions, faits publics.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { normalizePartialDate } from "@/lib/books/published-date";
import {
  machineValuesOf,
  pickBackfillDate,
  planPublishedDateBackfill,
  type PublishedDateBackfillPlan,
  type PublishedDateSources,
} from "@/lib/books/published-date-backfill";
import { consumeGlobalQuota } from "@/lib/resolution/global-quota";
import { createBnfProvider } from "@/lib/resolution/providers/bnf";
import { createGcdProvider, type GcdIssue } from "@/lib/resolution/providers/gcd";
import { createGoogleBooksProvider } from "@/lib/resolution/providers/google-books";
import { ProviderUnavailableError } from "@/lib/resolution/types";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { createAdminClientFromEnv } from "./lib/env.mjs";

const apply = process.argv.includes("--apply");
const refresh = process.argv.includes("--refresh");
const googleMaxArgument = process.argv.find((argument) => argument.startsWith("--google-max="));
const GOOGLE_MAX_CALLS = googleMaxArgument ? Number(googleMaxArgument.split("=")[1]) : 300;
if (!Number.isInteger(GOOGLE_MAX_CALLS) || GOOGLE_MAX_CALLS < 0) throw new Error("--google-max : un entier ≥ 0");

const POLITENESS_DELAY_MS = 150;
/** Taille des lots `in(...)` — l'URL PostgREST reste courte. */
const BATCH_SIZE = 200;
/** Le plafond de lignes d'une réponse PostgREST : l'atteindre = réponse peut-être tronquée. */
const POSTGREST_MAX_ROWS = 1000;
const DAY_PRECISION = 3;
/** La BnF répond 429 en rafale (mesuré au dry-run) : deux relances, attente croissante. */
const BNF_RETRY_DELAYS_MS = [2_000, 5_000];
const ANSWERS_FILE = new URL("../data/published-date-backfill-answers.json", import.meta.url);

const { admin } = createAdminClientFromEnv();
const gcd = createGcdProvider(admin);
const bnf = createBnfProvider();
const googleBooks = createGoogleBooksProvider(process.env.GOOGLE_BOOKS_API_KEY, fetch, () =>
  consumeGlobalQuota("google_books_daily", admin),
);

type BookRow = {
  id: string;
  user_id: string;
  category: string;
  isbn: string | null;
  barcode_raw: string | null;
  metadata_source: string | null;
  metadata_source_id: string | null;
  published_date: string | null;
};

/** Ce que BnF et Google ont répondu pour un ISBN — `null` = interrogé, rien ; absent = pas interrogé. */
type NetworkAnswers = { bnf?: string | null; google?: string | null };

const precisionOf = (date: string | null) => (date === null ? 0 : date.split("-").length);

function loadAnswers(): Map<string, NetworkAnswers> {
  if (refresh || !existsSync(ANSWERS_FILE)) return new Map();
  return new Map(Object.entries(JSON.parse(readFileSync(ANSWERS_FILE, "utf8")) as Record<string, NetworkAnswers>));
}

function saveAnswers(answers: Map<string, NetworkAnswers>): void {
  mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
  writeFileSync(ANSWERS_FILE, JSON.stringify(Object.fromEntries(answers)));
}

async function inBatches<T>(values: T[], run: (batch: T[]) => Promise<void>) {
  for (let start = 0; start < values.length; start += BATCH_SIZE) await run(values.slice(start, start + BATCH_SIZE));
}

/** Une réponse pleine peut être tronquée : un match « unique » n'y serait plus sûr. */
function assertNotTruncated(rows: unknown[], label: string) {
  if (rows.length >= POSTGREST_MAX_ROWS) throw new Error(`${label} : ${rows.length} lignes, réponse peut-être tronquée — réduire BATCH_SIZE`);
}

/** Regroupe par clé (l'équivalent de `Map.groupBy`, hors de la cible ES2017 du tsconfig). */
function groupBy<T>(values: T[], keyOf: (value: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    groups.set(key, [...(groups.get(key) ?? []), value]);
  }
  return groups;
}

const books = await fetchAllRows<BookRow>(async (from, to) => {
  const { data, error } = await admin
    .from("books")
    .select("id, user_id, category, isbn, barcode_raw, metadata_source, metadata_source_id, published_date")
    .is("deleted_at", null)
    .order("id")
    .range(from, to);
  if (error) throw new Error(`books : ${error.message}`);
  return data as BookRow[];
});
console.log(`${books.length} livres actifs${apply ? "" : " (dry-run)"}`);

// ── 1. GCD (chez nous), livre par livre ────────────────────────────────────
// Tous les livres, même datés au jour : une date de couverture au jour (26 %
// des key_date) doit pouvoir céder à la mise en vente (review #358).
const gcdByBook = new Map<string, PublishedDateSources>();
const fromGcdIssue = (issue: GcdIssue): PublishedDateSources => ({ gcdOnSaleDate: issue.onSaleDate, gcdKeyDate: issue.keyDate });

/** Un code → ses fascicules GCD ; on ne garde que les codes à match UNIQUE. */
function uniqueIssues(issues: GcdIssue[], keyOf: (issue: GcdIssue) => string | null) {
  const byKey = new Map<string, GcdIssue[]>();
  for (const issue of issues) {
    const key = keyOf(issue);
    if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), issue]);
  }
  return new Map([...byKey].filter(([, matches]) => matches.length === 1).map(([key, [issue]]) => [key, issue]));
}

const gcdBooks = books.filter((book) => book.metadata_source === "gcd" && /^\d+$/.test(book.metadata_source_id ?? ""));
await inBatches(gcdBooks, async (batch) => {
  const issues = await gcd.getIssuesByGcdIds(batch.map((book) => Number(book.metadata_source_id)));
  assertNotTruncated(issues, "gcd_issues par gcd_id");
  const byId = new Map(issues.map((issue) => [String(issue.gcdId), issue]));
  for (const book of batch) {
    const issue = byId.get(book.metadata_source_id ?? "");
    if (issue) gcdByBook.set(book.id, fromGcdIssue(issue));
  }
});

const isbnBooksByIsbn = groupBy(
  books.filter((book) => !gcdByBook.has(book.id) && book.isbn !== null),
  (book) => book.isbn as string,
);
await inBatches([...isbnBooksByIsbn.keys()], async (isbns) => {
  const issues = await gcd.findIssuesByIsbn(isbns);
  assertNotTruncated(issues, "gcd_issues par ISBN");
  for (const [isbn, issue] of uniqueIssues(issues, (candidate) => candidate.isbn)) {
    for (const book of isbnBooksByIsbn.get(isbn) ?? []) gcdByBook.set(book.id, fromGcdIssue(issue));
  }
});

const barcodeBooksByCode = groupBy(
  books.filter((book) => !gcdByBook.has(book.id) && book.isbn === null && book.barcode_raw !== null),
  (book) => book.barcode_raw as string,
);
await inBatches([...barcodeBooksByCode.keys()], async (codes) => {
  const issues = await gcd.findIssuesByBarcode(codes);
  assertNotTruncated(issues, "gcd_issues par code-barres");
  for (const [code, issue] of uniqueIssues(issues, (candidate) => candidate.barcode)) {
    for (const book of barcodeBooksByCode.get(code) ?? []) gcdByBook.set(book.id, fromGcdIssue(issue));
  }
});
console.log(`GCD : ${gcdByBook.size} livres situés`);

// ── 2 et 3. BnF puis Google Books, par ISBN — réponses mémorisées ──────────
/** Le livre est-il daté par SON fascicule GCD ? (normalisé : `0000-00-00` ne compte pas) */
const hasOwnGcdDate = (book: BookRow) => {
  const own = gcdByBook.get(book.id);
  return normalizePartialDate(own?.gcdOnSaleDate) !== null || normalizePartialDate(own?.gcdKeyDate) !== null;
};

const answers = loadAnswers();
let googleCalls = 0;
let bnfCalls = 0;
let googleStopped = GOOGLE_MAX_CALLS === 0 || !process.env.GOOGLE_BOOKS_API_KEY;
let networkErrors = 0;

/** La date BnF d'un ISBN ; `undefined` = pas de réponse (panne), à ne pas mémoriser. */
async function askBnf(isbn: string): Promise<string | null | undefined> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      bnfCalls += 1;
      return (await bnf.resolveIsbn(isbn))?.publishedDate ?? null;
    } catch (error) {
      const retryDelay = BNF_RETRY_DELAYS_MS[attempt];
      if (retryDelay !== undefined) {
        await sleep(retryDelay);
        continue;
      }
      networkErrors += 1;
      console.error(`  BnF ${isbn} : ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }
}

const booksByIsbn = groupBy(
  books.filter((book) => book.isbn !== null),
  (book) => book.isbn as string,
);
for (const [isbn, rows] of booksByIsbn) {
  // Seuls les livres que leur propre GCD ne date pas, et pas déjà au jour, justifient un appel.
  const needy = rows.filter((book) => !hasOwnGcdDate(book) && precisionOf(book.published_date) < DAY_PRECISION);
  if (needy.length === 0) continue;
  const known = answers.get(isbn) ?? {};

  if (known.bnf === undefined) {
    const answer = await askBnf(isbn);
    if (answer !== undefined) known.bnf = answer;
    await sleep(POLITENESS_DELAY_MS);
  }

  if (known.google === undefined && !googleStopped && precisionOf(pickBackfillDate({ bnfDate: known.bnf })) < DAY_PRECISION) {
    if (googleCalls >= GOOGLE_MAX_CALLS) {
      googleStopped = true;
      console.log(`  Google Books : plafond du run atteint (${GOOGLE_MAX_CALLS}) — relancer demain pour la suite.`);
    } else {
      googleCalls += 1;
      try {
        known.google = (await googleBooks.resolveIsbn(isbn))?.publishedDate ?? null;
      } catch (error) {
        if (error instanceof ProviderUnavailableError) {
          googleStopped = true;
          console.log(`  Google Books indisponible (${error.message}) — on continue sans.`);
        } else {
          networkErrors += 1;
          console.error(`  Google Books ${isbn} : ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  answers.set(isbn, known);
}
// Mémorisé même en dry-run : ce sont des réponses de sources publiques, pas des écritures en base.
saveAnswers(answers);

/** Les sources d'UN livre : SON fascicule GCD (jamais celui d'un autre livre), et les réponses réseau de son ISBN. */
const sourcesOf = (book: BookRow): PublishedDateSources => {
  const network = book.isbn === null ? {} : (answers.get(book.isbn) ?? {});
  return { bnfDate: network.bnf ?? null, googleBooksDate: network.google ?? null, ...gcdByBook.get(book.id) };
};

// ── Plans et écriture ──────────────────────────────────────────────────────
type Outcome = PublishedDateBackfillPlan["outcome"];
const outcomes: Record<Outcome, number> = { fill: 0, refine: 0, replace: 0, "already-precise": 0, conflict: 0, "no-date": 0 };
let written = 0;
let blockedByConcurrentEdit = 0;
let writeErrors = 0;
const writtenByUser = new Map<string, number>();
const finalDateByBook = new Map(books.map((book) => [book.id, book.published_date]));
/** Clé du cache → les sources du livre qui la porte (l'EAN-13 pour un ISBN, review #358). */
const cacheSources = new Map<string, PublishedDateSources>();

const isWrite = (plan: PublishedDateBackfillPlan): plan is Extract<PublishedDateBackfillPlan, { date: string }> =>
  plan.outcome === "fill" || plan.outcome === "refine" || plan.outcome === "replace";

/** Compare-and-swap : la ligne ne change que si sa date vaut encore celle lue. Rend le nombre de lignes écrites. */
async function swapDate(
  table: "books" | "barcode_cache",
  /** `books.id` ou `barcode_cache.barcode`. */
  keyValue: string,
  date: string,
  expected: string | null,
): Promise<number> {
  // Une branche par table : le client typé ne compose pas une union de tables.
  const query =
    table === "books"
      ? admin.from("books").update({ published_date: date }, { count: "exact" }).eq("id", keyValue)
      : admin.from("barcode_cache").update({ published_date: date }, { count: "exact" }).eq("barcode", keyValue);
  const { error, count } = await (expected === null ? query.is("published_date", null) : query.eq("published_date", expected));
  if (error) {
    writeErrors += 1;
    console.error(`  ${table} ${keyValue} : ${error.message}`);
    return 0;
  }
  return count ?? 0;
}

for (const book of books) {
  const sources = sourcesOf(book);
  const plan = planPublishedDateBackfill(book.published_date, pickBackfillDate(sources), machineValuesOf(sources));
  outcomes[plan.outcome] += 1;
  const cacheKey = book.isbn ?? book.barcode_raw;
  if (cacheKey !== null && !cacheSources.has(cacheKey)) cacheSources.set(cacheKey, sources);
  if (!isWrite(plan)) continue;

  finalDateByBook.set(book.id, plan.date);
  writtenByUser.set(book.user_id, (writtenByUser.get(book.user_id) ?? 0) + 1);
  if (!apply) continue;
  const count = await swapDate("books", book.id, plan.date, book.published_date);
  if (count === 1) written += 1;
  else blockedByConcurrentEdit += 1;
}

// Le cache partagé, même planificateur : le prochain scan de ces codes a sa date d'emblée.
let cacheWrites = 0;
await inBatches([...cacheSources.keys()], async (keys) => {
  const { data, error } = await admin.from("barcode_cache").select("barcode, published_date").in("barcode", keys);
  if (error) throw new Error(`barcode_cache : ${error.message}`);
  assertNotTruncated(data, "barcode_cache");
  for (const row of data) {
    const sources = cacheSources.get(row.barcode) ?? {};
    const plan = planPublishedDateBackfill(row.published_date, pickBackfillDate(sources), machineValuesOf(sources));
    if (!isWrite(plan)) continue;
    cacheWrites += apply ? await swapDate("barcode_cache", row.barcode, plan.date, row.published_date) : 1;
  }
});

// ── Bilan ──────────────────────────────────────────────────────────────────
console.log("\nBilan (livres) :");
console.log(`  comblés : ${outcomes.fill}`);
console.log(`  précisés : ${outcomes.refine}`);
console.log(`  remplacés (écriture machine améliorée) : ${outcomes.replace}`);
console.log(`  rien de mieux : ${outcomes["already-precise"]}`);
console.log(`  saisis à la main, gardés : ${outcomes.conflict}`);
console.log(`  aucune source ne sait : ${outcomes["no-date"]}`);
if (apply) console.log(`  écrits : ${written} · bloqués par une édition concurrente : ${blockedByConcurrentEdit}`);
console.log(`  cache partagé : ${cacheWrites} ${apply ? "lignes écrites" : "lignes à écrire"}`);
console.log(`  appels BnF : ${bnfCalls} · appels Google Books : ${googleCalls} (réponses mémorisées : ${answers.size} ISBN)`);
console.log(`  erreurs réseau : ${networkErrors} · erreurs d'écriture : ${writeErrors}`);

console.log("\nCouverture après le run (livres actifs, par catégorie) — aucune / année / mois / jour :");
const coverage = new Map<string, [number, number, number, number]>();
for (const book of books) {
  const row = coverage.get(book.category) ?? [0, 0, 0, 0];
  row[precisionOf(finalDateByBook.get(book.id) ?? null)] += 1;
  coverage.set(book.category, row);
}
for (const [category, [none, year, month, day]] of [...coverage].sort()) {
  const total = none + year + month + day;
  const dated = Math.round((100 * (total - none)) / total);
  console.log(`  ${category.padEnd(8)} ${String(none).padStart(5)} ${String(year).padStart(5)} ${String(month).padStart(5)} ${String(day).padStart(5)}   (${dated} % datés)`);
}

console.log("\nPar compte (user_id abrégé) :");
for (const [userId, count] of writtenByUser) console.log(`  ${userId.slice(0, 8)}… : ${count}`);
console.log(apply ? "\nÉcrit." : "\nDry-run : rien n'a été écrit en base. Relancer avec --apply pour écrire.");
// Idempotent : relancer ne fait que combler ce qui reste.
if (networkErrors + writeErrors > 0) process.exit(1);
