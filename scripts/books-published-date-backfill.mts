/**
 * Rattrapage des dates de parution (#357) — les livres scannés AVANT que la
 * cascade ne lise les dates n'en ont aucune : le tri « Parution » les
 * relèguerait tous en bas.
 *
 * Les sources, dans l'ordre de leur coût :
 *  1. GCD, chez nous (gratuit) : par `metadata_source_id` pour les livres
 *     GCD, par ISBN ou code-barres pour les autres — un match UNIQUE
 *     seulement (deux fascicules sous un code = on ne devine pas) ;
 *  2. la BnF (gratuite, polie : séquentielle, 150 ms) pour les ISBN que GCD
 *     ne connaît pas — l'autorité VF, l'année du dépôt légal ;
 *  3. Google Books, pour préciser au jour — SOUS le quota global partagé
 *     avec l'app (900/jour) et un plafond propre au run (`--google-max`,
 *     300 par défaut) : le rattrapage ne doit pas priver les scans du jour.
 *     Relancer le lendemain reprend où on s'est arrêté.
 *  Metron n'est pas appelé : 15 req/min partagées, et GCD couvre la VO.
 *
 * L'écriture (`planPublishedDateBackfill`, testé) COMBLE une date absente ou
 * PRÉCISE une date que la nouvelle prolonge (`2023` → `2023-10-18`) — jamais
 * elle ne contredit une date en base, saisie à la main peut-être. La garde
 * est REJOUÉE dans le UPDATE (une édition entre lecture et écriture gagne).
 * `published_date` ne périme aucun bilan : le trigger des versions de faits
 * ne la regarde pas.
 *
 * ⚠️ `gcd_issues.on_sale_date` n'est rempli qu'après un `npm run gcd:load`
 * sur un export régénéré : avant, GCD ne donne que sa date de couverture.
 * L'ordre des runs est indifférent (la précision ne fait que monter), mais
 * le rechargement d'abord épargne des appels Google.
 *
 * Usage :
 *   npm run books:published-backfill                         → DRY-RUN
 *   npm run books:published-backfill -- --apply              → écrit
 *   npm run books:published-backfill -- --apply --google-max=0   → sans Google
 *
 * Tous les comptes, volontairement (même règle que `series:backfill-bnf`) :
 * on ne fait que combler ou préciser des faits publics sur des éditions.
 */

import { setTimeout as sleep } from "node:timers/promises";
import {
  pickBackfillDate,
  planPublishedDateBackfill,
  strictPrefixesOf,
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
const googleMaxArgument = process.argv.find((argument) => argument.startsWith("--google-max="));
const GOOGLE_MAX_CALLS = googleMaxArgument ? Number(googleMaxArgument.split("=")[1]) : 300;
if (!Number.isInteger(GOOGLE_MAX_CALLS) || GOOGLE_MAX_CALLS < 0) throw new Error("--google-max : un entier ≥ 0");

const POLITENESS_DELAY_MS = 150;
/** Taille des lots `in(...)` vers gcd_issues — l'URL PostgREST reste courte. */
const GCD_BATCH_SIZE = 200;
const DAY_PRECISION = 3;
/** La BnF répond 429 en rafale (mesuré au dry-run) : deux relances, attente croissante. */
const BNF_RETRY_DELAYS_MS = [2_000, 5_000];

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

const precisionOf = (date: string | null) => (date === null ? 0 : date.split("-").length);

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
// Seuls les livres qu'une source peut encore préciser.
const candidates = books.filter((book) => precisionOf(book.published_date) < DAY_PRECISION);
console.log(`${books.length} livres, ${candidates.length} sans date au jour près${apply ? "" : " (dry-run)"}`);

// ── 1. GCD (chez nous) ─────────────────────────────────────────────────────
const sourcesByBook = new Map<string, PublishedDateSources>();
const fromGcdIssue = (issue: GcdIssue): PublishedDateSources => ({ gcdOnSaleDate: issue.onSaleDate, gcdKeyDate: issue.keyDate });

async function inBatches<T>(values: T[], run: (batch: T[]) => Promise<void>) {
  for (let start = 0; start < values.length; start += GCD_BATCH_SIZE) await run(values.slice(start, start + GCD_BATCH_SIZE));
}

/** Un code → ses fascicules GCD ; on ne garde que les codes à match UNIQUE. */
function uniqueIssues(issues: GcdIssue[], keyOf: (issue: GcdIssue) => string | null) {
  const byKey = new Map<string, GcdIssue[]>();
  for (const issue of issues) {
    const key = keyOf(issue);
    if (key !== null) byKey.set(key, [...(byKey.get(key) ?? []), issue]);
  }
  return new Map([...byKey].filter(([, matches]) => matches.length === 1).map(([key, [issue]]) => [key, issue]));
}

const gcdBooks = candidates.filter((book) => book.metadata_source === "gcd" && /^\d+$/.test(book.metadata_source_id ?? ""));
await inBatches(gcdBooks, async (batch) => {
  const issues = await gcd.getIssuesByGcdIds(batch.map((book) => Number(book.metadata_source_id)));
  const byId = new Map(issues.map((issue) => [String(issue.gcdId), issue]));
  for (const book of batch) {
    const issue = byId.get(book.metadata_source_id ?? "");
    if (issue) sourcesByBook.set(book.id, fromGcdIssue(issue));
  }
});

const isbnBooks = candidates.filter((book) => !sourcesByBook.has(book.id) && book.isbn !== null);
await inBatches([...new Set(isbnBooks.map((book) => book.isbn as string))], async (isbns) => {
  const byIsbn = uniqueIssues(await gcd.findIssuesByIsbn(isbns), (issue) => issue.isbn);
  for (const book of isbnBooks) {
    const issue = byIsbn.get(book.isbn as string);
    if (issue && isbns.includes(book.isbn as string)) sourcesByBook.set(book.id, fromGcdIssue(issue));
  }
});

const barcodeBooks = candidates.filter((book) => !sourcesByBook.has(book.id) && book.isbn === null && book.barcode_raw !== null);
await inBatches([...new Set(barcodeBooks.map((book) => book.barcode_raw as string))], async (codes) => {
  const byBarcode = uniqueIssues(await gcd.findIssuesByBarcode(codes), (issue) => issue.barcode);
  for (const book of barcodeBooks) {
    const issue = byBarcode.get(book.barcode_raw as string);
    if (issue && codes.includes(book.barcode_raw as string)) sourcesByBook.set(book.id, fromGcdIssue(issue));
  }
});
console.log(`GCD : ${sourcesByBook.size} livres situés`);

// ── 2 et 3. BnF puis Google Books, par ISBN distinct ───────────────────────
const booksByIsbn = new Map<string, BookRow[]>();
for (const book of candidates) {
  if (book.isbn !== null) booksByIsbn.set(book.isbn, [...(booksByIsbn.get(book.isbn) ?? []), book]);
}

let googleCalls = 0;
let googleStopped = GOOGLE_MAX_CALLS === 0 || !process.env.GOOGLE_BOOKS_API_KEY;
let networkErrors = 0;

for (const [isbn, rows] of booksByIsbn) {
  const shared: PublishedDateSources = { ...sourcesByBook.get(rows[0].id) };
  const knownByGcd = shared.gcdOnSaleDate || shared.gcdKeyDate;

  if (!knownByGcd) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        shared.bnfDate = (await bnf.resolveIsbn(isbn))?.publishedDate ?? null;
        break;
      } catch (error) {
        const retryDelay = BNF_RETRY_DELAYS_MS[attempt];
        if (retryDelay !== undefined) {
          await sleep(retryDelay);
          continue;
        }
        networkErrors += 1;
        console.error(`  BnF ${isbn} : ${error instanceof Error ? error.message : String(error)}`);
        break;
      }
    }
    await sleep(POLITENESS_DELAY_MS);
  }

  if (!googleStopped && precisionOf(pickBackfillDate(shared)) < DAY_PRECISION) {
    if (googleCalls >= GOOGLE_MAX_CALLS) {
      googleStopped = true;
      console.log(`  Google Books : plafond du run atteint (${GOOGLE_MAX_CALLS}) — relancer demain pour la suite.`);
    } else {
      googleCalls += 1;
      try {
        shared.googleBooksDate = (await googleBooks.resolveIsbn(isbn))?.publishedDate ?? null;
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

  // Les dates réseau (BnF, Google) valent pour l'ISBN ; les dates GCD restent
  // celles de CHAQUE livre — deux livres d'un même ISBN peuvent pointer deux
  // fascicules GCD différents (review #358).
  for (const book of rows) {
    sourcesByBook.set(book.id, { ...shared, ...sourcesByBook.get(book.id) });
  }
}

// ── Plans et écriture ──────────────────────────────────────────────────────
const outcomes: Record<PublishedDateBackfillPlan["outcome"] | "write-error", number> = {
  fill: 0,
  refine: 0,
  "already-precise": 0,
  conflict: 0,
  "no-date": 0,
  "write-error": 0,
};
const writtenByUser = new Map<string, number>();
const finalDateByBook = new Map(books.map((book) => [book.id, book.published_date]));
const cacheDates = new Map<string, string>();

for (const book of candidates) {
  const plan = planPublishedDateBackfill(book.published_date, pickBackfillDate(sourcesByBook.get(book.id) ?? {}));
  outcomes[plan.outcome] += 1;
  if (plan.outcome !== "fill" && plan.outcome !== "refine") continue;

  finalDateByBook.set(book.id, plan.date);
  writtenByUser.set(book.user_id, (writtenByUser.get(book.user_id) ?? 0) + 1);
  if (book.barcode_raw !== null) cacheDates.set(book.barcode_raw, plan.date);
  if (!apply) continue;

  // La garde rejouée : NULL ou un préfixe strict de la nouvelle date, rien d'autre.
  const allowed = strictPrefixesOf(plan.date);
  const query = admin.from("books").update({ published_date: plan.date }).eq("id", book.id);
  const { error } = await (allowed.length === 0
    ? query.is("published_date", null)
    : query.or(`published_date.is.null,published_date.in.(${allowed.join(",")})`));
  if (error) {
    outcomes["write-error"] += 1;
    console.error(`  books ${book.id} : ${error.message}`);
  }
}

// Le cache partagé, même règle : le prochain scan de ces codes a sa date d'emblée.
if (apply) {
  for (const [barcode, date] of cacheDates) {
    const allowed = strictPrefixesOf(date);
    const query = admin.from("barcode_cache").update({ published_date: date }).eq("barcode", barcode);
    const { error } = await (allowed.length === 0
      ? query.is("published_date", null)
      : query.or(`published_date.is.null,published_date.in.(${allowed.join(",")})`));
    if (error) {
      outcomes["write-error"] += 1;
      console.error(`  barcode_cache ${barcode} : ${error.message}`);
    }
  }
}

// ── Bilan ──────────────────────────────────────────────────────────────────
console.log("\nBilan :");
console.log(`  comblés : ${outcomes.fill}`);
console.log(`  précisés : ${outcomes.refine}`);
console.log(`  rien de mieux : ${outcomes["already-precise"]}`);
console.log(`  en désaccord avec la base (gardée) : ${outcomes.conflict}`);
console.log(`  aucune source ne sait : ${outcomes["no-date"]}`);
console.log(`  appels Google Books : ${googleCalls}`);
console.log(`  erreurs réseau : ${networkErrors} · erreurs d'écriture : ${outcomes["write-error"]}`);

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
console.log(apply ? "\nÉcrit." : "\nDry-run : rien n'a été écrit. Relancer avec --apply pour écrire.");
// Idempotent : relancer ne fait que combler ce qui reste.
if (networkErrors + outcomes["write-error"] > 0) process.exit(1);
