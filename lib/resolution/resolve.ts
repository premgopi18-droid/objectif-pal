import { MONTH_PRECISION, normalizePartialDate, publishedDatePrecision, refinePublishedDate, type DatedValue } from "@/lib/books/published-date";
import { canonicalBarcode, classifyScannedCode, supplementIssueNumber } from "./barcode-router";
import {
  guessCategoryFromGoogleBooksCategories,
  guessCategoryFromMetronSeriesType,
  guessCategoryFromPublisher,
  guessMangaFromExclusivePublisher,
} from "./guess-category";
import { createBnfProvider, type BnfProvider } from "./providers/bnf";
import { createBnfCoversProvider, type BnfCoversProvider } from "./providers/bnf-covers";
import { createCacheProvider, type CacheProvider } from "./providers/cache";
import { createComicVineProvider, type ComicVineProvider } from "./providers/comic-vine";
import { createEpagineProvider, type EpagineProvider } from "./providers/epagine";
import {
  createGcdProvider,
  GCD_LANGUAGE_FRENCH,
  UNKNOWN_SERIES_ID,
  type GcdIssue,
  type GcdProvider,
  type GcdSeries,
} from "./providers/gcd";
import { createGoogleBooksProvider, type GoogleBooksProvider } from "./providers/google-books";
import { createInventaireProvider, type InventaireProvider } from "./providers/inventaire";
import { createMetronProvider, type MetronIssue, type MetronProvider } from "./providers/metron";
import { createOpenLibraryProvider, type OpenLibraryProvider } from "./providers/open-library";
import { countDistinctIssues, gcdLookupCodes, isShareableBarcode } from "./shared-barcode";
import {
  COVER_RECHECK_DAYS,
  GCD_UNNUMBERED_ISSUE_NUMBER,
  NOT_FOUND_RETRY_DAYS,
  PROVIDER_REQUEST_TIMEOUT_MILLISECONDS,
  ProviderUnavailableError,
  isTimestampFresh,
  sanitizePageCount,
  type CacheEntry,
  type ResolvedBook,
  type ScanLookupResult,
} from "./types";
import { compareText } from "@/lib/locale";

/**
 * La cascade de résolution — specs §5.2 :
 *
 *   GCD (en base) → BnF → Google Books → Metron → saisie manuelle (côté UI).
 *
 * Chaque source apporte ce qu'aucune autre n'a ; chaque échec (réseau, quota,
 * introuvable) fait descendre d'un cran : LE SCAN NE PEUT PAS ÉCHOUER (§8).
 * Toute résolution externe part dans `barcode_cache`, définitivement — y
 * compris l'ENRICHISSEMENT d'une résolution GCD (couverture Metron / Google
 * Books) : la ligne GCD est gratuite, ses 2-3 appels d'enrichissement non.
 *
 * La clé de cache est NORMALISÉE : l'EAN-13 pour un ISBN (le supplément de
 * 5 chiffres y est un PRIX — le même bouquin scanné avec ou sans doit tomber
 * sur la même entrée), le code brut pour un UPC (le supplément y est
 * SIGNIFIANT : numéro d'issue, couverture, tirage — specs §5.1).
 */

/**
 * Budget global de la cascade : au-delà, on arrête d'essayer les sources
 * restantes et on rend « non résolu » — l'UI bascule en saisie manuelle avec
 * le code scanné conservé. Trois providers à 4 s chacun peuvent sinon retenir
 * l'utilisateur ~12 s devant « Résolution en cours… » ; le cas normal mesuré
 * est 300-800 ms par appel (specs §8). 7 s (#193) : sous le maxDuration de la
 * route (20 s, #191) avec la marge du dernier provider entamé (4 s), et 7 s
 * d'attente est déjà la limite du supportable au comptoir d'une librairie.
 */
export const RESOLUTION_BUDGET_MILLISECONDS = 7_000;

/** Le nom affiché d'une série que GCD ne nomme pas (« quel numéro ? », « quelle série ? »). */
const UNKNOWN_SERIES_LABEL = "Série inconnue";

const isBudgetExhausted = (startedAtMs: number) => Date.now() - startedAtMs >= RESOLUTION_BUDGET_MILLISECONDS;

/**
 * Reste-t-il de quoi faire UN appel entier (jusqu'à son timeout) sans épuiser
 * le budget ? La garde des appels FACULTATIFS (la date, #361) : lancés avec
 * moins, ils feraient passer le budget et retireraient au verdict couverture
 * son caractère propre — donc le tampon #176 (review #362).
 */
const hasBudgetForOneCall = (startedAtMs: number) =>
  RESOLUTION_BUDGET_MILLISECONDS - (Date.now() - startedAtMs) > PROVIDER_REQUEST_TIMEOUT_MILLISECONDS;

export type ResolutionDeps = {
  gcd: GcdProvider;
  bnf: BnfProvider;
  googleBooks: GoogleBooksProvider;
  openLibrary: OpenLibraryProvider;
  inventaire: InventaireProvider;
  bnfCovers: BnfCoversProvider;
  epagine: EpagineProvider;
  metron: MetronProvider;
  /**
   * Comic Vine (#279) : JAMAIS appelé par la cascade ni la réparation — il ne
   * sert qu'aux candidates de la feuille (usage non commercial, lien direct).
   * Muet sans `COMIC_VINE_API_KEY`.
   */
  comicVine: ComicVineProvider;
  cache: CacheProvider;
};

export function createDefaultDeps(): ResolutionDeps {
  return {
    gcd: createGcdProvider(),
    bnf: createBnfProvider(),
    googleBooks: createGoogleBooksProvider(),
    openLibrary: createOpenLibraryProvider(),
    inventaire: createInventaireProvider(),
    bnfCovers: createBnfCoversProvider(),
    epagine: createEpagineProvider(),
    metron: createMetronProvider(),
    comicVine: createComicVineProvider(),
    cache: createCacheProvider(),
  };
}

/**
 * La santé de la cascade EN COURS (#175/#176) : toute erreur d'une source —
 * panne, quota, timeout — la marque « dégradée ». Un « introuvable » dégradé
 * n'est pas un verdict : il n'écrit JAMAIS de cache négatif ni de tampon
 * « pas de couverture » — seul un balayage propre et complet fait foi.
 */
type CascadeHealth = { degraded: boolean };

/** Un appel externe ne doit jamais faire tomber la cascade : erreur = on descend d'un cran. */
async function attempt<T>(operation: () => Promise<T>, health?: CascadeHealth): Promise<T | null> {
  try {
    return await operation();
  } catch (error) {
    if (health) health.degraded = true;
    // Jamais l'erreur brute : la cause d'une TypeError de fetch peut porter
    // l'URL complète — clé Google Books comprise (elle voyage en query param).
    const message = error instanceof Error ? error.message : String(error);
    // Le log distinct (#181) : l'épuisement d'un quota partagé doit se voir,
    // pas se noyer dans les « source en échec » ordinaires.
    if (error instanceof ProviderUnavailableError) {
      console.error(`[resolution] source INDISPONIBLE (quota/panne) : ${message}`);
    } else {
      console.error(`[resolution] source en échec, on descend d'un cran : ${message}`);
    }
    return null;
  }
}

const fromCache = (entry: CacheEntry, barcodeType: "isbn" | "upc"): ResolvedBook => ({
  title: entry.title,
  seriesName: entry.seriesName,
  // Ceinture-bretelles (review #59) : une entrée « [nn] » écrite hors de
  // l'app ne doit pas re-exposer le marqueur — même règle qu'à la résolution.
  issueNumber: entry.issueNumber === GCD_UNNUMBERED_ISSUE_NUMBER ? null : entry.issueNumber,
  seriesRef: entry.seriesRef ?? null,
  authors: entry.authors,
  publisher: entry.publisher,
  pageCount: sanitizePageCount(entry.pageCount),
  publishedDate: normalizePartialDate(entry.publishedDate),
  // Le cache ne dit pas l'origine de sa date : venue de GCD ou Metron, on la
  // traite en date de mise en vente (prudent — Google ne la remplace alors
  // qu'en étant PLUS précis).
  publishedDateIsSaleDate: isSaleDateSource(entry.source),
  coverUrl: entry.coverUrl,
  // Le cache ne stocke pas de catégorie : on la re-devine (déterministe) —
  // et la correction de l'utilisateur fait foi de toute façon au moment de créer le livre.
  suggestedCategory: guessCategoryFromPublisher(entry.publisher) ?? (barcodeType === "upc" ? "issue" : "roman"),
  source: entry.source,
  sourceId: entry.sourceId,
  barcodeType,
  barcode: entry.barcode,
  isbn: barcodeType === "isbn" ? entry.barcode.slice(0, 13) : null,
});

/** Construit un livre depuis une issue GCD (avec sa série si connue). */
function fromGcdIssue(issue: GcdIssue, series: GcdSeries | undefined, barcodeType: "isbn" | "upc"): ResolvedBook {
  // Un UPC est un fascicule ; un ISBN chez GCD : une maison qui ne publie QUE
  // du manga (Kurokawa, Kana… — vécu sur « Ippo », 14/09/2026) l'emporte, sinon
  // BD si la série est française (Glénat publie surtout de la BD, review #302),
  // sinon recueil VO (TPB) — Metron affinera avec series_type (omnibus…).
  const suggestedCategory =
    barcodeType === "upc"
      ? "issue"
      : (guessMangaFromExclusivePublisher(series?.publisher ?? null) ??
        (series?.languageId === GCD_LANGUAGE_FRENCH ? "bd" : "comics"));
  return {
    title: issue.title || null,
    seriesName: series?.name ?? null,
    // « [nn] » = sans numéro chez GCD (issue #58) : une absence, pas un numéro.
    issueNumber: issue.number === GCD_UNNUMBERED_ISSUE_NUMBER ? null : issue.number || null,
    // La série GCD est un identifiant STABLE (#290) — même quand son nom n'a pas été chargé.
    seriesRef: issue.seriesId === UNKNOWN_SERIES_ID ? null : { source: "gcd", id: String(issue.seriesId) },
    authors: null, // le dump réduit ne porte pas les crédits
    publisher: series?.publisher ?? null,
    pageCount: sanitizePageCount(issue.pageCount),
    // La mise en vente d'abord, la clé de tri (≈ date de couverture) à défaut
    // (#357) — jamais en concurrence : même au jour, la couverture n'est pas la sortie.
    publishedDate: normalizePartialDate(issue.onSaleDate) ?? normalizePartialDate(issue.keyDate),
    publishedDateIsSaleDate: normalizePartialDate(issue.onSaleDate) !== null,
    coverUrl: null, // le dump n'a pas les couvertures (specs §5.4)
    suggestedCategory,
    source: "gcd",
    sourceId: String(issue.gcdId),
    barcodeType,
    // La forme que lit le scan (#397) : GCD indexe aussi des UPC sous leur forme EAN-13.
    barcode: issue.barcode === null ? null : canonicalBarcode(issue.barcode),
    isbn: issue.isbn,
  };
}

/** Enrichissement VO : couverture + series_type, sans jamais bloquer (specs §5.4). */
async function enrichWithMetron(
  book: ResolvedBook,
  deps: ResolutionDeps,
  upc: string | null,
  startedAtMs: number,
  health?: CascadeHealth,
): Promise<ResolvedBook> {
  // Budget épuisé : le livre est déjà identifié, on le rend sans l'habiller.
  if (isBudgetExhausted(startedAtMs)) return book;
  const metronIssue = await attempt(async () => {
    if (book.sourceId && book.source === "gcd") {
      // Le code scanné choisit la VARIANTE (#276) : Metron pose la couverture
      // de l'exemplaire tenu, pas la cover A — sans appel de plus.
      const byGcdId = await deps.metron.findIssueByGcdId(Number(book.sourceId), upc);
      if (byGcdId) return byGcdId;
    }
    return upc ? deps.metron.findIssueByUpc(upc) : null;
  }, health);
  if (!metronIssue) return book;

  // La date en boutique Metron ; la mise en vente GCD, si c'est elle qui est en place, ne cède pas (#357).
  const dated = refinePublishedDate(
    { date: book.publishedDate, isSaleDate: book.publishedDateIsSaleDate === true },
    { date: metronIssue.storeDate, isSaleDate: true },
  );
  return {
    ...book,
    coverUrl: book.coverUrl ?? metronIssue.coverUrl,
    pageCount: sanitizePageCount(book.pageCount ?? metronIssue.pageCount),
    publishedDate: dated.date,
    publishedDateIsSaleDate: dated.isSaleDate,
    suggestedCategory: guessCategoryFromMetronSeriesType(metronIssue.seriesType) ?? book.suggestedCategory,
  };
}

/** Les sources dont la date en cache est (au mieux) une date de mise en vente. */
const isSaleDateSource = (source: CacheEntry["source"]): boolean => source === "gcd" || source === "metron";

/**
 * Affine la date avec celle de Google Books (#357) : la fiche est déjà payée
 * pour la couverture, sa date vient gratuitement. La date en place (BnF, GCD)
 * est l'AUTORITÉ qui borne l'année ; une mise en vente ne cède qu'à plus
 * précis (review #358). Rend le MÊME objet quand rien ne change — le contrat
 * de `cacheEnrichedGcdBook`.
 */
function refineDateWithGoogleBooks(book: ResolvedBook, googlePublishedDate: string | null): ResolvedBook {
  const dated = refinePublishedDate(
    { date: book.publishedDate, isSaleDate: book.publishedDateIsSaleDate === true },
    { date: googlePublishedDate, isSaleDate: false },
  );
  return dated.date === book.publishedDate ? book : { ...book, publishedDate: dated.date, publishedDateIsSaleDate: dated.isSaleDate };
}

/** Enrichissement VF : la couverture Google Books (et sa date), sans jamais bloquer. */
async function enrichCoverWithGoogleBooks(
  book: ResolvedBook,
  deps: ResolutionDeps,
  isbn: string,
  startedAtMs: number,
  health?: CascadeHealth,
): Promise<ResolvedBook> {
  if (book.coverUrl) return book;
  // Budget épuisé : le livre est déjà identifié, on le rend sans l'habiller.
  if (isBudgetExhausted(startedAtMs)) return book;
  const record = await attempt(() => deps.googleBooks.resolveIsbn(isbn), health);
  if (!record) return book;
  const dated = refineDateWithGoogleBooks(book, record.publishedDate);
  return record.coverUrl ? { ...dated, coverUrl: record.coverUrl } : dated;
}

/**
 * Les crans de repli couverture par ISBN — OpenLibrary, Inventaire, BnF
 * Couvertures, puis epagine (specs §5.4, décisions des 19/07/2026) : gratuits,
 * sans clé, chacun croque dans le reliquat du précédent. epagine ferme la
 * marche : le mieux fourni en VF récente, mais le seul sans engagement
 * d'ouverture — on ne le sollicite que quand tout le reste a échoué.
 * Et la photo reste toujours possible (#275 : elle n'est plus un « filet »
 * mais un choix comme un autre).
 */
async function findFallbackCoverByIsbn(
  deps: ResolutionDeps,
  isbn: string,
  startedAtMs: number,
  health?: CascadeHealth,
): Promise<string | null> {
  const fallbacks = [deps.openLibrary, deps.inventaire, deps.bnfCovers, deps.epagine];
  for (const provider of fallbacks) {
    // Budget épuisé en cours de chaîne : balayage incomplet, pas un verdict.
    if (isBudgetExhausted(startedAtMs)) {
      if (health) health.degraded = true;
      return null;
    }
    const cover = await attempt(() => provider.findCoverByIsbn(isbn), health);
    if (cover) return cover;
  }
  return null;
}

/**
 * Les sources OUVERTES qui précisent une date restée sous le mois (#361) :
 * Inventaire (l'édition porte `wdt:P577`, souvent au jour en VF) puis
 * OpenLibrary. Elles ne font que PRÉCISER, comme Google Books : la date en
 * place reste l'autorité qui borne l'année (`refinePublishedDate`). Appelées
 * seulement quand le mois manque — l'objectif est le mois, le jour un bonus.
 * Rend la date inchangée quand rien ne la précise. Sans `health` : une date
 * manquée ne rend pas « dégradé » le verdict de la COUVERTURE.
 */
async function refineDateWithOpenSources(
  current: DatedValue,
  deps: ResolutionDeps,
  isbn: string,
  startedAtMs: number,
): Promise<DatedValue> {
  let dated = current;
  for (const provider of [deps.inventaire, deps.openLibrary]) {
    if (publishedDatePrecision(dated.date) >= MONTH_PRECISION) break;
    if (!hasBudgetForOneCall(startedAtMs)) break;
    const candidate = await attempt(() => provider.findPublishedDateByIsbn(isbn));
    dated = refinePublishedDate(dated, { date: candidate, isSaleDate: false });
  }
  return dated;
}

/** La même précision, appliquée à un livre résolu — le MÊME objet quand rien ne change. */
async function refineBookDateWithOpenSources(
  book: ResolvedBook,
  deps: ResolutionDeps,
  isbn: string,
  startedAtMs: number,
): Promise<ResolvedBook> {
  const current = { date: book.publishedDate, isSaleDate: book.publishedDateIsSaleDate === true };
  const dated = await refineDateWithOpenSources(current, deps, isbn, startedAtMs);
  return dated.date === book.publishedDate ? book : { ...book, publishedDate: dated.date, publishedDateIsSaleDate: dated.isSaleDate };
}

/**
 * La chaîne complète de couverture pour un livre à ISBN : Google Books, puis
 * les replis — et la date précisée par les sources ouvertes si le mois
 * manque encore (#361). Rend le MÊME objet quand rien n'est trouvé (le
 * contrat de `cacheEnrichedGcdBook`).
 */
async function enrichCoverForIsbn(
  book: ResolvedBook,
  deps: ResolutionDeps,
  isbn: string,
  startedAtMs: number,
  health?: CascadeHealth,
): Promise<ResolvedBook> {
  const withGoogle = await enrichCoverWithGoogleBooks(book, deps, isbn, startedAtMs, health);
  const fallbackCover = withGoogle.coverUrl ? null : await findFallbackCoverByIsbn(deps, isbn, startedAtMs, health);
  const withCover = fallbackCover ? { ...withGoogle, coverUrl: fallbackCover } : withGoogle;
  return refineBookDateWithOpenSources(withCover, deps, isbn, startedAtMs);
}

/**
 * Met en cache une résolution GCD ENRICHIE — mais seulement si l'enrichissement
 * a rapporté quelque chose (les helpers rendent le MÊME objet quand la source
 * n'a rien donné) : un raté transitoire de Metron ou Google Books ne doit pas
 * figer un livre sans couverture pour toujours — on retentera au prochain scan.
 * La résolution GCD elle-même est gratuite (en base), elle n'a pas besoin du cache.
 */
async function cacheEnrichedGcdBook(
  cacheKey: string,
  book: ResolvedBook,
  enriched: ResolvedBook,
  deps: ResolutionDeps,
  options: { health?: CascadeHealth; startedAtMs?: number; stampWhenCleanlyBare?: boolean } = {},
): Promise<void> {
  const { health, startedAtMs, stampWhenCleanlyBare = false } = options;
  const isCleanlyBare =
    stampWhenCleanlyBare && !health?.degraded && !(startedAtMs !== undefined && isBudgetExhausted(startedAtMs));
  if (enriched !== book) {
    // Enrichi SANS image (une date affinée seule, review #358) : le tampon
    // part avec, sinon la chaîne couverture repartirait au scan suivant.
    const coverCheckedAt = !enriched.coverUrl && isCleanlyBare ? new Date().toISOString() : undefined;
    await attempt(() => deps.cache.set({ ...toCacheEntry(cacheKey, enriched, "gcd"), coverCheckedAt }));
    return;
  }
  // Rien rapporté. Un raté TRANSITOIRE (panne, budget) ne fige rien — on
  // retentera. Mais un balayage PROPRE qui n'a rien donné mérite sa mémoire
  // (#176) : on cache la ligne GCD avec le tampon cover_checked_at, sinon la
  // chaîne complète repart à chaque scan du même livre, pour tout le monde.
  // Réservé au parcours ISBN (stampWhenCleanlyBare) : au rescan, c'est le seul
  // qui re-déroule la chaîne à l'expiration du tampon — côté UPC, cacher une
  // ligne nue figerait un « sans couverture » sans chemin de re-tentative.
  // Trade-off assumé (review #184) : cette entrée fait ÉCRAN aux corrections
  // des dumps GCD futurs (avant, la ligne se relisait fraîche en base à chaque
  // scan). Sortie propre le jour venu : les entrées portent source='gcd' +
  // source_id — le script de refresh du dump peut les invalider en une requête.
  if (!isCleanlyBare) return;
  await attempt(() =>
    deps.cache.set({ ...toCacheEntry(cacheKey, book, "gcd"), coverCheckedAt: new Date().toISOString() }),
  );
}

/**
 * L'échec d'identification d'un ISBN tente quand même la couverture (issue
 * #55) : les libraires distribuent des livres qu'aucune base bibliographique
 * ne connaît (mesuré : l'auto-édition française). L'image pré-remplit la
 * saisie manuelle — l'utilisateur fournit le reste. Le budget global
 * s'applique : épuisé, la chaîne rend null immédiatement.
 */
async function notFoundForIsbn(
  deps: ResolutionDeps,
  ean13: string,
  startedAtMs: number,
  health: CascadeHealth,
  options: ResolveOptions = {},
): Promise<ScanLookupResult> {
  if (options.deferCover) {
    // Différé (item 3) : le verdict « introuvable » part tout de suite ; le
    // cache négatif se pose SANS image sur verdict propre des sources
    // d'identité, la seconde phase y ajoutera l'image de la saisie manuelle.
    if (!health.degraded && !isBudgetExhausted(startedAtMs)) {
      await attempt(() => deps.cache.setMiss(ean13, null));
    }
    return { kind: "not-found", coverUrl: null, coverPending: true };
  }
  const coverUrl = await findFallbackCoverByIsbn(deps, ean13, startedAtMs, health);
  // Le cache NÉGATIF (#176) — seulement sur un verdict PROPRE : cascade
  // complète, aucune source en panne, budget non épuisé. Un 429 Google Books
  // ne doit jamais graver « introuvable » pour 7 jours.
  if (!health.degraded && !isBudgetExhausted(startedAtMs)) {
    await attempt(() => deps.cache.setMiss(ean13, coverUrl));
  }
  return { kind: "not-found", coverUrl };
}

/** La résolution d'un ISBN : GCD → BnF → Google Books (specs §5.2). */
async function resolveIsbn(
  raw: string,
  ean13: string,
  isbnCandidates: string[],
  deps: ResolutionDeps,
  startedAtMs: number,
  probe: CacheProbe | null = null,
  options: ResolveOptions = {},
): Promise<ScanLookupResult> {
  const health: CascadeHealth = { degraded: false };
  const deferCover = options.deferCover === true;

  // 1. Notre cache — un bouquin n'est jamais résolu deux fois. La clé est
  //    l'EAN-13, PAS le code brut : scanné avec puis sans le supplément prix
  //    (18 vs 13 chiffres), c'est le même livre — une seule entrée. Déjà lu
  //    par la sonde de la route quand elle est là (#332, item 4).
  const cached = probe ? probe.cached : await attempt(() => deps.cache.get(ean13));
  if (cached) {
    let book = fromCache(cached, "isbn");
    // Une entrée SANS couverture n'est pas figée pour autant : les crans de
    // repli s'étoffent avec le temps (specs §5.4) et une source muette un jour
    // peut répondre le lendemain — on retente la chaîne, et si elle rapporte,
    // on RÉPARE l'entrée pour que les scans suivants en profitent gratuitement.
    // Mais pas à CHAQUE scan (#176) : un verdict propre « rien » tient
    // COVER_RECHECK_DAYS — sinon un hit sans couverture coûtait 6 appels.
    if (!book.coverUrl && !isTimestampFresh(cached.coverCheckedAt, COVER_RECHECK_DAYS)) {
      const cachedDate = book.publishedDate;
      book = await enrichCoverForIsbn(book, deps, ean13, startedAtMs, health);
      if (book.coverUrl) {
        // La date passe à part, gardée (review #358) — jamais dans l'upsert.
        await attempt(() => deps.cache.set({ ...toCacheEntry(ean13, book, cached.source), publishedDate: undefined }));
      } else if (!health.degraded && !isBudgetExhausted(startedAtMs)) {
        await attempt(() => deps.cache.stampCoverChecked(ean13));
      }
      // La date affinée par Google au passage n'est pas jetée, image ou pas.
      const refinedDate = book.publishedDate;
      if (refinedDate !== null && refinedDate !== cachedDate) {
        await attempt(() => deps.cache.setPublishedDate(ean13, refinedDate, cachedDate));
      }
    }
    return { kind: "resolved", book };
  }

  // 1 bis. Le cache NÉGATIF (#176) : un code qu'aucune base ne connaissait ne
  //    repart pas en cascade complète avant NOT_FOUND_RETRY_DAYS — l'image
  //    mémorisée pré-remplit la saisie manuelle, comme au premier scan (#55).
  const recentMiss = probe ? probe.recentMiss : await attempt(() => deps.cache.getMiss(ean13));
  if (recentMiss && isTimestampFresh(recentMiss.lastCheckedAt, NOT_FOUND_RETRY_DAYS)) {
    // Différé et sans image (review #345) : une phase 1 dont la seconde phase
    // n'a jamais été demandée (onglet fermé) a laissé le miss sans image — on
    // laisse la seconde phase la retenter, plutôt qu'une semaine sans image.
    if (deferCover && recentMiss.coverUrl === null) return { kind: "not-found", coverUrl: null, coverPending: true };
    return { kind: "not-found", coverUrl: recentMiss.coverUrl };
  }

  // 2. GCD, en base : comics VO (TPB, omnibus) et BD franco-belge. L'échec de
  //    la requête marque la cascade dégradée : sans GCD, « introuvable » n'est
  //    pas un verdict.
  const gcdIssues = await attempt(() => deps.gcd.findIssuesByIsbn(isbnCandidates), health);
  if (gcdIssues && gcdIssues.length > 0) {
    const issue = gcdIssues[0];
    const seriesById = await attempt(() => deps.gcd.getSeriesByIds([issue.seriesId]));
    const book = fromGcdIssue(issue, seriesById?.get(issue.seriesId), "isbn");
    // Recueil VO (TPB, omnibus) → Metron d'abord (couverture + series_type),
    // puis la chaîne ISBN (Google Books → OpenLibrary → Inventaire) pour tout
    // ce qui reste sans image — BD comprise.
    let enriched =
      book.suggestedCategory === "bd" ? book : await enrichWithMetron(book, deps, null, startedAtMs, health);
    if (deferCover && !enriched.coverUrl) {
      // Identité d'abord (item 3) : la ligne GCD est cachée SANS tampon, la
      // seconde phase (`resolveDeferredCover`) y posera l'image ou le tampon.
      await attempt(() => deps.cache.set(toCacheEntry(ean13, enriched, "gcd")));
      return { kind: "resolved", book: enriched, coverPending: true };
    }
    enriched = await enrichCoverForIsbn(enriched, deps, ean13, startedAtMs, health);
    await cacheEnrichedGcdBook(ean13, book, enriched, deps, { health, startedAtMs, stampWhenCleanlyBare: true });
    return { kind: "resolved", book: enriched };
  }

  // 3. BnF : le dépôt légal identifie la VF (manga, roman, BD absente de GCD).
  if (isBudgetExhausted(startedAtMs)) return notFoundForIsbn(deps, ean13, startedAtMs, health, options);
  const bnfRecord = await attempt(() => deps.bnf.resolveIsbn(ean13), health);
  if (bnfRecord) {
    let book: ResolvedBook = {
      title: bnfRecord.title,
      seriesName: bnfRecord.seriesName,
      issueNumber: bnfRecord.issueNumber,
      seriesRef: bnfRecord.bnfSeriesId ? { source: "bnf", id: bnfRecord.bnfSeriesId } : null,
      authors: bnfRecord.authors,
      publisher: bnfRecord.publisher,
      pageCount: sanitizePageCount(bnfRecord.pageCount),
      // L'année du dépôt légal ; Google Books l'affinera au passage de la couverture.
      publishedDate: bnfRecord.publishedDate,
      coverUrl: null, // le SRU ne porte pas d'image — la chaîne couverture ci-dessous s'en charge
      suggestedCategory: guessCategoryFromPublisher(bnfRecord.publisher) ?? "roman",
      source: "bnf",
      sourceId: ean13,
      barcodeType: "isbn",
      barcode: raw,
      isbn: ean13,
    };
    if (deferCover) {
      // Identité d'abord (item 3) : l'entrée part sans image ni tampon, la
      // seconde phase la complète.
      await attempt(() => deps.cache.set(toCacheEntry(ean13, book, "bnf")));
      return { kind: "resolved", book, coverPending: true };
    }
    book = await enrichCoverForIsbn(book, deps, ean13, startedAtMs, health);
    await attempt(() => deps.cache.set(toCacheEntry(ean13, book, "bnf")));
    return { kind: "resolved", book };
  }

  // 4. Google Books : les romans étrangers, dernier identifiant.
  if (isBudgetExhausted(startedAtMs)) return notFoundForIsbn(deps, ean13, startedAtMs, health, options);
  const googleRecord = await attempt(() => deps.googleBooks.resolveIsbn(ean13), health);
  if (googleRecord) {
    // La fiche sans image est le cas VF courant (mesuré §5.4) : les replis
    // OpenLibrary → Inventaire comblent avant de renoncer.
    // Différé (item 3) : la fiche sans image rend l'identité tout de suite, les
    // replis viennent en seconde phase.
    const coverUrl =
      googleRecord.coverUrl ?? (deferCover ? null : await findFallbackCoverByIsbn(deps, ean13, startedAtMs, health));
    const book: ResolvedBook = {
      title: googleRecord.title,
      seriesName: null,
      issueNumber: null,
      seriesRef: null, // Google Books ne modélise pas la série
      authors: googleRecord.authors,
      publisher: googleRecord.publisher,
      pageCount: sanitizePageCount(googleRecord.pageCount),
      publishedDate: normalizePartialDate(googleRecord.publishedDate),
      coverUrl,
      suggestedCategory:
        guessCategoryFromPublisher(googleRecord.publisher) ??
        guessCategoryFromGoogleBooksCategories(googleRecord.categories) ??
        "roman",
      source: "google_books",
      sourceId: googleRecord.volumeId,
      barcodeType: "isbn",
      barcode: raw,
      isbn: ean13,
    };
    await attempt(() => deps.cache.set(toCacheEntry(ean13, book, "google_books")));
    return deferCover && !coverUrl ? { kind: "resolved", book, coverPending: true } : { kind: "resolved", book };
  }

  return notFoundForIsbn(deps, ean13, startedAtMs, health, options);
}

/** La résolution d'un UPC : GCD exact → préfixe → Metron (nouveautés). */
async function resolveUpc(
  raw: string,
  base: string,
  deps: ResolutionDeps,
  startedAtMs: number,
  probe: CacheProbe | null = null,
): Promise<ScanLookupResult> {
  const health: CascadeHealth = { degraded: false };

  // La clé de cache d'un UPC est le code BRUT : ici le supplément est
  // signifiant (numéro d'issue, couverture, tirage — specs §5.1). Déjà lu par
  // la sonde de la route quand elle est là (#332, item 4).
  // Un UPC nu n'est servi depuis le cache que s'il est TOUJOURS propre à un
  // fascicule (review #400, I2) : une série qui démarre n'a que son n° 1 sous
  // ce code, le dump suivant lui ajoute les autres — l'entrée est alors ignorée.
  const cached = probe ? probe.cached : await attempt(() => deps.cache.get(raw));
  if (cached && (await isShareableBarcode(raw, deps.gcd))) return { kind: "resolved", book: fromCache(cached, "upc") };

  // Le cache négatif (#176) : seul Metron coûte sur ce chemin (GCD est en
  // base), mais un compte partagé à 20 req/min n'a pas de marge à perdre.
  const recentMiss = probe ? probe.recentMiss : await attempt(() => deps.cache.getMiss(raw));
  if (recentMiss && isTimestampFresh(recentMiss.lastCheckedAt, NOT_FOUND_RETRY_DAYS)) {
    return { kind: "not-found", coverUrl: null };
  }

  // 1. Match exact — GCD stocke souvent le code COMPLET (67 % avec supplément).
  //    Le code et sa base se cherchent aussi sous leur forme EAN-13 (un zéro
  //    devant) : GCD indexe les deux (#399). Un code qui pointe plusieurs
  //    fascicules ne désigne personne — il nourrit les listes de l'étape 3.
  //    Toute écriture d'un UPC dans le cache passe par la règle d'admission.
  const exactMatches = (await attempt(() => deps.gcd.findIssuesByBarcode(gcdLookupCodes(raw, base)), health)) ?? [];
  const issue = pickExactIssue(raw, base, exactMatches);
  if (issue) {
    const seriesById = await attempt(() => deps.gcd.getSeriesByIds([issue.seriesId]));
    const book = fromGcdIssue(issue, seriesById?.get(issue.seriesId), "upc");
    const enriched = await enrichWithMetron(book, deps, raw, startedAtMs);
    if (await isShareableBarcode(raw, deps.gcd)) await cacheEnrichedGcdBook(raw, book, enriched, deps);
    return { kind: "resolved", book: enriched };
  }

  // 2. Metron par code COMPLET : quand le supplément a été scanné, un match
  //    exact identifie l'issue précisément — GCD n'a pas toujours la ligne
  //    (vécu : It's In Your Skin #1, préfixe partagé chez GCD mais code complet
  //    chez Metron). À tenter AVANT les listes par préfixe : elles sont le
  //    pis-aller des scans incomplets, pas des codes précis.
  const hasSupplement = raw !== base;
  if (hasSupplement && !isBudgetExhausted(startedAtMs)) {
    const metronExact = await attempt(() => deps.metron.findIssueByUpc(raw), health);
    if (metronExact) {
      const book = fromMetronIssue(metronExact, raw);
      if (await isShareableBarcode(raw, deps.gcd)) await attempt(() => deps.cache.set(toCacheEntry(raw, book, "metron")));
      return { kind: "resolved", book };
    }
  }

  // 3. Par préfixe : les 12 premiers chiffres identifient le titre (93,9 % des
  //    préfixes ne pointent qu'une série — specs §6).
  //    Les matchs exacts ambigus s'y ajoutent (#399) : une forme EAN-13 de GCD
  //    n'a pas le préfixe du code imprimé, ses fascicules doivent rester proposés.
  const prefixMatches = mergeIssueRows(exactMatches, (await attempt(() => deps.gcd.findIssuesByPrefix(base), health)) ?? []);
  if (prefixMatches.length > 0) {
    const seriesById = (await attempt(() => deps.gcd.getSeriesByIds(prefixMatches.map((issue) => issue.seriesId)))) ?? new Map();
    const seriesIds = [...new Set(prefixMatches.map((issue) => issue.seriesId))];

    if (seriesIds.length === 1) {
      // Série connue → « quel numéro ? », un tap.
      const series = seriesById.get(seriesIds[0]);
      return {
        kind: "pick-issue",
        seriesId: seriesIds[0],
        seriesName: series?.name ?? UNKNOWN_SERIES_LABEL,
        publisher: series?.publisher ?? null,
        issues: sortIssueCandidates(prefixMatches),
      };
    }

    // Préfixe partagé (promos, one-shots) → liste courte de séries, deux taps.
    return {
      kind: "pick-series",
      candidates: seriesIds.map((seriesId) => {
        const series = seriesById.get(seriesId);
        return {
          seriesId,
          seriesName: series?.name ?? UNKNOWN_SERIES_LABEL,
          publisher: series?.publisher ?? null,
          issues: sortIssueCandidates(prefixMatches.filter((issue) => issue.seriesId === seriesId)),
        };
      }),
    };
  }

  // 4. Metron en dernier recours pour les scans SANS supplément (avec, il a
  //    déjà été tenté à l'étape 2) : couvre les nouveautés du dump (specs §6).
  if (!hasSupplement && !isBudgetExhausted(startedAtMs)) {
    const metronIssue = await attempt(() => deps.metron.findIssueByUpc(raw), health);
    if (metronIssue) {
      const book = fromMetronIssue(metronIssue, raw);
      // Un UPC nu que GCD ne connaît pas reste hors du cache (review #400, I1) :
      // Metron sera relu au prochain scan — le prix d'un code peut-être de série.
      if (await isShareableBarcode(raw, deps.gcd)) await attempt(() => deps.cache.set(toCacheEntry(raw, book, "metron")));
      return { kind: "resolved", book };
    }
  }

  // Un UPC n'a pas de chaîne couverture par ISBN : la saisie partira sur la
  // photo. Verdict propre → cache négatif (#176), mêmes conditions que l'ISBN.
  if (!health.degraded && !isBudgetExhausted(startedAtMs)) {
    await attempt(() => deps.cache.setMiss(raw, null));
  }
  return { kind: "not-found", coverUrl: null };
}

/** Construit un livre depuis une issue Metron (identification directe). */
function fromMetronIssue(metronIssue: MetronIssue, raw: string): ResolvedBook {
  return {
    title: metronIssue.issueName,
    seriesName: metronIssue.seriesName,
    issueNumber: metronIssue.number,
    seriesRef: null, // la colle entre comptes est GCD ou BnF (§4.17) — Metron n'en fait pas partie
    authors: null,
    publisher: metronIssue.publisher,
    pageCount: metronIssue.pageCount,
    // La date en boutique ; à défaut la date de couverture (#361), comme la
    // `key_date` GCD — jamais présentée comme une mise en vente.
    publishedDate: normalizePartialDate(metronIssue.storeDate) ?? normalizePartialDate(metronIssue.coverDate),
    publishedDateIsSaleDate: normalizePartialDate(metronIssue.storeDate) !== null,
    coverUrl: metronIssue.coverUrl,
    suggestedCategory: guessCategoryFromMetronSeriesType(metronIssue.seriesType) ?? "issue",
    source: "metron",
    sourceId: String(metronIssue.metronId),
    barcodeType: "upc",
    barcode: raw,
    isbn: null,
  };
}

const toCacheEntry = (barcode: string, book: ResolvedBook, source: CacheEntry["source"]): CacheEntry => ({
  barcode,
  title: book.title,
  seriesName: book.seriesName,
  issueNumber: book.issueNumber,
  authors: book.authors,
  publisher: book.publisher,
  pageCount: book.pageCount,
  coverUrl: book.coverUrl,
  source,
  sourceId: book.sourceId,
  publishedDate: book.publishedDate,
  seriesRef: book.seriesRef,
});

/** Le 4ᵉ chiffre du supplément UPC encode la couverture : 1 = la principale. */
const UPC_COVER_DIGIT_INDEX = 15;
export const isMainCover = (barcode: string | null) =>
  !barcode || barcode.length <= UPC_COVER_DIGIT_INDEX || barcode[UPC_COVER_DIGIT_INDEX] === "1";

/**
 * GCD indexe chaque VARIANTE de couverture (et chaque retirage) comme une
 * ligne à part : sans déduplication, « quel numéro ? » afficherait six fois
 * le #1. Or la variante n'a aucune importance au barème — un numéro, une
 * ligne. On garde comme représentant la couverture principale (c'est aussi
 * celle que Metron référence, donc la bonne pour aller chercher la couverture).
 */
function dedupeIssuesByNumber(issues: GcdIssue[]): GcdIssue[] {
  const representativeByNumber = new Map<string, GcdIssue>();
  for (const issue of issues) {
    const current = representativeByNumber.get(issue.number);
    if (
      !current ||
      (isMainCover(issue.barcode) && !isMainCover(current.barcode)) ||
      (isMainCover(issue.barcode) === isMainCover(current.barcode) && issue.gcdId < current.gcdId)
    ) {
      representativeByNumber.set(issue.number, issue);
    }
  }
  return [...representativeByNumber.values()];
}

/**
 * Le fascicule que désigne un match exact GCD, ou null s'il est ambigu (#399).
 * Le code complet (supplément compris) prime sur sa base ; un lot qui pointe
 * plusieurs fascicules DISTINCTS ne désigne personne — prendre le premier
 * servirait un numéro arbitraire, et le cacherait pour tous les comptes. Entre
 * les variantes d'un même numéro, la couverture principale représente.
 */
export function pickExactIssue(raw: string, base: string, matches: readonly GcdIssue[]): GcdIssue | null {
  const fullCodeMatches = raw === base ? [] : matches.filter((issue) => issue.barcode !== null && canonicalBarcode(issue.barcode) === raw);
  const candidates = fullCodeMatches.length > 0 ? fullCodeMatches : matches;
  if (countDistinctIssues(candidates) !== 1) return null;
  const issue = dedupeIssuesByNumber([...candidates])[0];
  // Repli sur la BASE d'un code complet (review #400, M2) : le supplément dit
  // le numéro scanné — un n° 5 ne se résout pas vers le seul n° 1 que GCD
  // connaît sous cette base. Discordant ou illisible : les listes.
  return fullCodeMatches.length > 0 || supplementMatchesIssue(raw, issue) ? issue : null;
}

/** Le numéro porté par le supplément de 5 (s'il y en a un) est-il celui du fascicule ? */
function supplementMatchesIssue(raw: string, issue: GcdIssue): boolean {
  const code = classifyScannedCode(raw);
  if (code.type !== "upc" || code.supplement === null) return true;
  return /^\d+$/.test(issue.number) && Number(issue.number) === supplementIssueNumber(code.supplement);
}

/** Deux lots de lignes GCD réunis sans doublon (une ligne = un fascicule sous UN code). */
function mergeIssueRows(first: readonly GcdIssue[], second: readonly GcdIssue[]): GcdIssue[] {
  const rowKey = (issue: GcdIssue) => `${issue.gcdId}|${issue.barcode}`;
  const seen = new Set(first.map(rowKey));
  return [...first, ...second.filter((issue) => !seen.has(rowKey(issue)))];
}

const sortIssueCandidates = (issues: GcdIssue[]) =>
  dedupeIssuesByNumber(issues)
    .map((issue) => ({ gcdId: issue.gcdId, number: issue.number, title: issue.title || null }))
    .sort((left, right) => {
      const leftNumber = Number(left.number);
      const rightNumber = Number(right.number);
      if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
      // Des NUMÉROS non numériques (« 1A », « Annual 1 ») rangés comme des
      // libellés, par la collation de l'app — l'ordre de toujours (review #417).
      // Préexistant : le mélange numérique/texte n'est pas transitif (2 < 10,
      // 10 < 1A, 1A < 2) ; sans effet tant que la liste reste courte et lue d'un œil.
      return compareText(left.number, right.number);
    });

/** Le point d'entrée : un code scanné, un résultat — jamais d'exception. */
/**
 * La lecture ANTICIPÉE du cache (fluidité #332, item 4) : entrée positive et
 * cache négatif en UN étage parallèle, que la route lance EN MÊME TEMPS que la
 * recherche en bibliothèque et le quota — avant, un hit de cache coûtait
 * quatre à cinq allers-retours Supabase en série. Passée à
 * `resolveScannedCode`, la sonde évite de relire le cache. `null` pour un code
 * invalide (la cascade tranchera).
 */
export type CacheProbe = {
  cached: Awaited<ReturnType<ResolutionDeps["cache"]["get"]>> | null;
  recentMiss: Awaited<ReturnType<ResolutionDeps["cache"]["getMiss"]>> | null;
};

export async function probeResolutionCache(input: string, deps: ResolutionDeps = createDefaultDeps()): Promise<CacheProbe | null> {
  const code = classifyScannedCode(input);
  if (code.type === "invalid") return null;
  // La clé : l'EAN-13 pour un ISBN (le supplément prix ne compte pas), le code
  // BRUT pour un UPC (le supplément y est signifiant) — cf. resolveIsbn/resolveUpc.
  const key = code.type === "isbn" ? code.ean13 : code.raw;
  const [cached, recentMiss] = await Promise.all([attempt(() => deps.cache.get(key)), attempt(() => deps.cache.getMiss(key))]);
  return { cached, recentMiss };
}

/**
 * `deferCover` (fluidité #332, item 3) : rendre l'IDENTITÉ dès qu'elle est
 * connue, sans dérouler la chaîne couverture (Google Books → OpenLibrary →
 * Inventaire → BnF Couvertures → epagine, en série, jusqu'à 7 s). Le résultat
 * porte `coverPending`, le client demande l'image ensuite via
 * `resolveDeferredCover`. ISBN seulement : sur un UPC, Metron est UN appel qui
 * porte aussi l'identité (series_type), il reste dans la cascade.
 */
export type ResolveOptions = { deferCover?: boolean };

export async function resolveScannedCode(
  input: string,
  deps: ResolutionDeps = createDefaultDeps(),
  /** Le cache déjà lu par `probeResolutionCache` — sans lui, la cascade le lit elle-même. */
  probe: CacheProbe | null = null,
  options: ResolveOptions = {},
): Promise<ScanLookupResult> {
  const startedAtMs = Date.now(); // le budget global court dès l'entrée dans la cascade
  const code = classifyScannedCode(input);
  if (code.type === "invalid") return { kind: "invalid" };
  if (code.type === "isbn") return resolveIsbn(code.raw, code.ean13, code.isbnCandidates, deps, startedAtMs, probe, options);
  return resolveUpc(code.raw, code.base, deps, startedAtMs, probe);
}

/**
 * La SECONDE phase d'un scan différé (item 3) : la chaîne couverture d'un ISBN
 * dont l'identité a déjà été rendue — puis le cache mis à jour comme si la
 * cascade avait tout fait d'un coup : l'entrée reçoit l'image (ou le tampon
 * « vérifié sans image » sur verdict propre, #176), le cache négatif reçoit
 * l'image de la saisie manuelle (#55). Un UPC n'est jamais différé.
 *
 * La fiche Google Books payée ici pour l'image porte aussi une date (#357) :
 * elle AFFINE celle de la première phase (souvent l'année BnF seule) — dans
 * le cache, et dans la réponse pour la feuille encore ouverte.
 */
export type DeferredCoverResult = { coverUrl: string | null; publishedDate: string | null };

export async function resolveDeferredCover(
  input: string,
  deps: ResolutionDeps = createDefaultDeps(),
): Promise<DeferredCoverResult> {
  const code = classifyScannedCode(input);
  if (code.type !== "isbn") return { coverUrl: null, publishedDate: null };
  const startedAtMs = Date.now();
  const health: CascadeHealth = { degraded: false };
  const key = code.ean13;

  const [entry, miss] = await Promise.all([attempt(() => deps.cache.get(key)), attempt(() => deps.cache.getMiss(key))]);
  const knownDate = normalizePartialDate(entry?.publishedDate);
  const knownDateIsSaleDate = entry !== null && isSaleDateSource(entry.source);
  // Un autre scan (ou un rescan) a pu combler entre-temps : gratuit.
  if (entry?.coverUrl) return { coverUrl: entry.coverUrl, publishedDate: knownDate };
  if (miss?.coverUrl) return { coverUrl: miss.coverUrl, publishedDate: null };

  const googleRecord = await attempt(() => deps.googleBooks.resolveIsbn(key), health);
  const coverUrl = googleRecord?.coverUrl ?? (await findFallbackCoverByIsbn(deps, key, startedAtMs, health));
  // Le verdict de la COUVERTURE est figé avant la date (review #362) : la
  // précision de la date ne doit jamais coûter le tampon « vérifiée sans image ».
  const isCleanVerdict = !health.degraded && !isBudgetExhausted(startedAtMs);
  const publishedDate = entry
    ? (
        await refineDateWithOpenSources(
          refinePublishedDate({ date: knownDate, isSaleDate: knownDateIsSaleDate }, { date: googleRecord?.publishedDate ?? null, isSaleDate: false }),
          deps,
          key,
          startedAtMs,
        )
      ).date
    : null;

  if (entry) {
    // La date ne voyage JAMAIS dans l'upsert de l'entrée lue avant les appels
    // (review #358) : elle part à part, en compare-and-swap sur la valeur lue.
    if (coverUrl) await attempt(() => deps.cache.set({ ...entry, coverUrl, publishedDate: undefined }));
    else if (isCleanVerdict) await attempt(() => deps.cache.stampCoverChecked(key));
    if (publishedDate !== null && publishedDate !== knownDate) {
      await attempt(() => deps.cache.setPublishedDate(key, publishedDate, knownDate));
    }
  } else if (miss && coverUrl && isCleanVerdict) {
    await attempt(() => deps.cache.setMiss(key, coverUrl));
  }
  return { coverUrl, publishedDate };
}

/**
 * Re-déroule la SEULE chaîne couverture pour un livre déjà identifié — le
 * cœur de la réparation des liens cassés (issue #53) : un ISBN repasse par
 * Google Books puis les replis (§5.4), un UPC par Metron. Rend la première
 * URL trouvée, ou null — jamais d'exception (mêmes amortisseurs que la
 * cascade).
 */
export async function findReplacementCover(
  book: { barcodeType: "isbn" | "upc"; isbn: string | null; barcode: string | null },
  deps: ResolutionDeps = createDefaultDeps(),
): Promise<string | null> {
  const startedAtMs = Date.now();
  if (book.barcodeType === "isbn" && book.isbn) {
    const record = await attempt(() => deps.googleBooks.resolveIsbn(book.isbn as string));
    return record?.coverUrl ?? (await findFallbackCoverByIsbn(deps, book.isbn, startedAtMs));
  }
  if (book.barcodeType === "upc" && book.barcode) {
    const metronIssue = await attempt(() => deps.metron.findIssueByUpc(book.barcode as string));
    return metronIssue?.coverUrl ?? null;
  }
  return null;
}

/**
 * Une série GCD choisie dans la recherche catalogue (#383) → « quel numéro ? »,
 * la même liste que le scan d'un préfixe : un numéro par ligne (variantes
 * repliées), dans l'ordre. Le tap suivant passe par `resolveGcdIssue`.
 * `not-found` si la série n'existe pas ou n'a aucun fascicule. Une PANNE de la
 * base, elle, remonte (panne ≠ absence, #175) : la route en fait un 503.
 */
export async function resolveGcdSeries(seriesId: number, deps: ResolutionDeps = createDefaultDeps()): Promise<ScanLookupResult> {
  const [issues, seriesById] = await Promise.all([deps.gcd.findIssuesBySeries(seriesId), deps.gcd.getSeriesByIds([seriesId])]);
  const series = seriesById.get(seriesId);
  if (!series || issues.length === 0) return { kind: "not-found", coverUrl: null };
  return {
    kind: "pick-issue",
    seriesId,
    seriesName: series.name ?? UNKNOWN_SERIES_LABEL,
    publisher: series.publisher,
    issues: sortIssueCandidates(issues),
  };
}

/** Résout une issue GCD précise — après un choix dans une liste (pick). */
export async function resolveGcdIssue(gcdId: number, deps: ResolutionDeps = createDefaultDeps()): Promise<ScanLookupResult> {
  const startedAtMs = Date.now();
  const issue = await attempt(() => deps.gcd.getIssueByGcdId(gcdId));
  if (!issue) return { kind: "not-found", coverUrl: null };
  const seriesById = await attempt(() => deps.gcd.getSeriesByIds([issue.seriesId]));
  const barcodeType = issue.barcode ? "upc" : "isbn";
  const book = fromGcdIssue(issue, seriesById?.get(issue.seriesId), barcodeType);
  const enriched = await enrichWithMetron(book, deps, issue.barcode, startedAtMs);
  // Parcours « pick » : le code scanné était un préfixe (la série entière), il
  // ne peut pas servir de clé — on cache sous le code COMPLET que GCD connaît
  // pour CETTE issue (un UPC : supplément signifiant), dans la forme que lit
  // le scan (#397). Mais seulement s'il est propre à ce fascicule (#399) : un
  // UPC nu partagé par la série servirait ce numéro-ci à tous ses scans.
  //
  // LIMITE ASSUMÉE (review #23) : on n'arrive ici que parce que le code scanné
  // n'a pas désigné UN fascicule — pas de match exact, ou un match exact
  // ambigu (#399) — `issue.barcode` en diffère donc en général, et re-scanner
  // le même exemplaire repassera par la liste sans relire cette entrée. Le §8 (« jamais résolu deux fois ») n'est pas
  // tenu pour ce parcours : l'entrée ne sert qu'à un futur scan d'un exemplaire
  // dont le code vaut exactement celui de GCD. On la garde quand même (elle est
  // gratuite et correcte) ; cacher sous le préfixe scanné serait un BUG — il
  // pointe plusieurs issues, on résoudrait à tort les autres numéros vers
  // celui-ci.
  const cacheKey = issue.barcode ? canonicalBarcode(issue.barcode) : null;
  if (cacheKey && (await isShareableBarcode(cacheKey, deps.gcd))) await cacheEnrichedGcdBook(cacheKey, book, enriched, deps);
  return { kind: "resolved", book: enriched };
}
