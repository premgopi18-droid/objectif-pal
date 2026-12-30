import type { BookCategory } from "@/lib/scoring/types";
import type { CodelessMatch } from "@/lib/books/match-codeless";

/**
 * Les formes que peut prendre la résolution d'un scan — specs §5.3 :
 * dégradation douce, jamais d'échec sec. Chaque `kind` correspond à un
 * geste UI différent (zéro question / un tap / deux taps / saisie manuelle).
 */

/** `open_library` (#383) : un résultat de la recherche catalogue que la cascade ne connaissait pas. */
export type MetadataSource = "gcd" | "bnf" | "google_books" | "metron" | "open_library" | "manual";

/**
 * Timeout d'UN appel provider (BnF, Google Books, Metron) — partagé, jamais
 * recopié. 4 s suffisent largement : le cas normal mesuré est 300-800 ms
 * (specs §8) ; au-delà, la source est considérée en rade et la cascade
 * descend d'un cran plutôt que de laisser l'utilisateur devant
 * « Résolution en cours… ».
 */
export const PROVIDER_REQUEST_TIMEOUT_MILLISECONDS = 4000;

/**
 * L'identité des requêtes sortantes (#193) : des HEAD anonymes depuis des IP
 * de datacenter sont un cas d'école de filtrage WAF — avec cette signature,
 * un opérateur (BnF, Inventaire, epagine…) peut nous trouver et nous parler
 * au lieu de nous bloquer en silence.
 */
export const OUTBOUND_USER_AGENT = "objectif-pal/1.0 (+https://objectif-pal.vercel.app)";

/**
 * Une anthologie peut porter des dizaines de 701 (BnF) : au-delà, la liste
 * dépasse le plafond de `validateBook` (1 000 caractères) et le scan
 * refuserait un livre parfaitement identifié (review #294). Six noms suffisent
 * à l'affichage — la règle de toutes les sources depuis la recherche catalogue
 * (#383), qui lit aussi les auteurs d'OpenLibrary et de Google Books.
 */
export const MAX_LISTED_AUTHORS = 6;

export const formatAuthorList = (names: readonly string[]): string =>
  names.length > MAX_LISTED_AUTHORS ? `${names.slice(0, MAX_LISTED_AUTHORS).join(", ")} et al.` : names.join(", ");

/**
 * La convention GCD pour un fascicule SANS numéro (one-shots, recueils) —
 * 65 145 lignes du dump la portent (mesuré le 19/07/2026, issue #58). Elle ne
 * doit jamais s'afficher : la résolution la traduit en absence, l'affichage
 * la traite en défense pour les données déjà stockées. Vit ici (et pas dans
 * le provider GCD) parce que les helpers d'affichage client-safe en ont
 * besoin — le provider tire le client Supabase serveur.
 */
export const GCD_UNNUMBERED_ISSUE_NUMBER = "[nn]";

/**
 * La série chez une source qui la MODÉLISE (lot 0 de l'epic séries #289) :
 * la notice de série BnF (461 `$0`) ou le `series_id` GCD. C'est la colle
 * entre comptes du futur référentiel partagé (specs §4.17) — un nom de série
 * seul se rapproche au jugé, un identifiant se rapproche à coup sûr.
 */
export const SERIES_EXTERNAL_SOURCES = ["bnf", "gcd"] as const;
export type SeriesExternalSource = (typeof SERIES_EXTERNAL_SOURCES)[number];
export type SeriesExternalRef = { source: SeriesExternalSource; id: string };

/** La colonne `series_external_source` est du texte en base (CHECK côté SQL) : on la resserre à la lecture. */
export const isSeriesExternalSource = (value: string | null): value is SeriesExternalSource =>
  value !== null && (SERIES_EXTERNAL_SOURCES as readonly string[]).includes(value);

/** Un livre résolu, normalisé quelle que soit la source. */
export type ResolvedBook = {
  title: string | null;
  seriesName: string | null;
  issueNumber: string | null;
  /** `null` quand la source ne modélise pas la série (Google Books, Metron, saisie). */
  seriesRef: SeriesExternalRef | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  /**
   * La date de parution de l'ÉDITION (#357), en ISO partiel (`2023`,
   * `2023-10`, `2023-10-18`) — la plus précise que les sources aient
   * donnée (`pickPublishedDate`), `null` si aucune n'en connaît.
   */
  publishedDate: string | null;
  /**
   * Vrai quand `publishedDate` est une date de MISE EN VENTE (GCD `on_sale_date`,
   * Metron `store_date`) : à précision égale, Google Books ne la remplace pas
   * (review #358). Absent = une autre origine (couverture GCD, BnF, Google).
   */
  publishedDateIsSaleDate?: boolean;
  coverUrl: string | null;
  /** Proposée, JAMAIS imposée — corrigeable en un tap (specs §5.5). */
  suggestedCategory: BookCategory;
  source: MetadataSource;
  /** L'identifiant chez la source (dont le gcd_id) — permet de re-résoudre. */
  sourceId: string | null;
  barcodeType: "isbn" | "upc";
  /**
   * Le code-barres connu pour ce livre. Sur un scan direct, l'UI préférera le
   * code réellement scanné ; sur un parcours pick (préfixe partagé), c'est LUI
   * qui doit entrer dans `books.barcode_raw` — jamais le préfixe, qui
   * identifierait la série entière et dédoublonnerait à tort.
   */
  barcode: string | null;
  isbn: string | null;
};

/** Une issue candidate quand la série est connue mais pas le numéro. */
export type IssueCandidate = {
  gcdId: number;
  number: string;
  title: string | null;
};

/** Une série candidate quand le préfixe est partagé (18,3 % des cas). */
export type SeriesCandidate = {
  seriesId: number;
  seriesName: string;
  publisher: string | null;
  /** Ses issues sous ce préfixe : le second tap se fait sans nouvel appel. */
  issues: IssueCandidate[];
};

export type ScanLookupResult =
  /**
   * Code complet ou source directe : zéro question. `coverPending` (fluidité
   * #332, item 3) : l'identité est rendue AVANT la chaîne couverture — le
   * client affiche la feuille tout de suite et demande l'image ensuite
   * (`GET /api/lookup/[barcode]/cover`).
   */
  | {
      kind: "resolved";
      book: ResolvedBook;
      coverPending?: boolean;
      /**
       * Une envie ou un emprunt SANS code qui ressemble au livre scanné (#393,
       * #426) : la feuille demande « c'est elle ? » / « c'est lui ? ». UNE
       * proposition, jamais une fusion.
       */
      codelessMatch?: CodelessMatch;
    }
  /**
   * Déjà dans la bibliothèque de l'utilisateur (issue #10) : zéro appel
   * externe. `hasFinishedReading` permet de poser « tu le relis ? » AVANT de
   * créer la lecture (specs §4.2, #35).
   */
  | { kind: "in-library"; book: ResolvedBook; hasFinishedReading: boolean; isOwned: boolean; isWished?: boolean; isLoaned?: boolean }
  /** Préfixe net → série connue : « quel numéro ? », un tap. */
  | { kind: "pick-issue"; seriesId: number; seriesName: string; publisher: string | null; issues: IssueCandidate[] }
  /** Préfixe partagé → liste courte de séries : deux taps. */
  | { kind: "pick-series"; candidates: SeriesCandidate[] }
  /**
   * Rien trouvé nulle part → l'UI enchaîne sur la saisie manuelle. La chaîne
   * couverture a quand même été tentée pour un ISBN (issue #55 — les libraires
   * distribuent des livres qu'aucune base bibliographique ne connaît) :
   * `coverUrl` pré-remplit la saisie, l'utilisateur fournit le reste.
   */
  | { kind: "not-found"; coverUrl: string | null; coverPending?: boolean }
  /** Pas un code exploitable (trop court, illisible). */
  | { kind: "invalid" };

/**
 * Une entrée du cache de résolutions (`barcode_cache`). Y entrent les
 * résolutions externes (BnF, Google Books, Metron), les résolutions GCD
 * une fois ENRICHIES (couverture Metron / Google Books) — la ligne GCD est
 * déjà en base, mais son enrichissement coûte 2-3 appels réseau, c'est lui
 * qu'on ne veut jamais repayer (specs §8) — ET, depuis l'issue #55, les
 * SAISIES MANUELLES rattachées à un code-barres (`source: "manual"`) : le
 * premier qui saisit un livre inconnu des bases le saisit pour tous les
 * rescans à venir.
 */
export type CacheEntry = {
  barcode: string;
  title: string | null;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  source: MetadataSource;
  sourceId: string | null;
  /**
   * La date de parution (#357) — absente (`undefined`) quand l'écriture ne
   * doit pas y toucher (saisie manuelle : le formulaire ne la demande pas),
   * même règle que `seriesRef`.
   */
  publishedDate?: string | null;
  /**
   * La série chez la source (#290) — absente (`undefined`) quand l'écriture
   * ne doit pas y toucher (repair, saisie manuelle), `null` quand la
   * résolution a établi que la source n'en connaît pas.
   */
  seriesRef?: SeriesExternalRef | null;
  /**
   * Le dernier verdict PROPRE « pas de couverture » de la chaîne (#176) —
   * absent (`undefined`) quand l'écriture ne doit pas y toucher : l'upsert ne
   * met à jour que les colonnes fournies, un repair ou une saisie manuelle ne
   * doit pas effacer le tampon.
   */
  coverCheckedAt?: string | null;
  /**
   * L'auteur d'une saisie MANUELLE (#179) — provenance dans le cache partagé.
   * Absent (`undefined`) pour les écritures système (résolutions de sources,
   * réparations) : l'upsert ne touche pas la colonne.
   */
  createdBy?: string | null;
};

/**
 * Panne ≠ absence (#175) : un provider qui répond 429/5xx, ou dont le quota
 * global est épuisé, jette CETTE erreur — la cascade descend d'un cran comme
 * d'habitude, mais se souvient qu'elle est DÉGRADÉE : un « introuvable » sans
 * verdict complet n'écrit jamais de cache négatif (#176), et le log distinct
 * rend l'épuisement visible (#181).
 *
 * `status` porte le statut HTTP quand la source a répondu (#361) : un script
 * de masse distingue ainsi un 429 de débit — on attend, on reprend — d'un
 * quota global épuisé chez nous, qui ne se rattrape pas en attendant. Décidé
 * sur le statut typé, jamais sur le texte du message (review #286).
 */
export class ProviderUnavailableError extends Error {
  readonly status: number | null;
  /** L'attente demandée par la source (`Retry-After`), en millisecondes, si elle l'a dite. */
  readonly retryAfterMs: number | null;

  constructor(provider: string, reason: string, details: { status?: number; retryAfterMs?: number | null } = {}) {
    super(`${provider} indisponible : ${reason}`);
    this.name = "ProviderUnavailableError";
    this.status = details.status ?? null;
    this.retryAfterMs = details.retryAfterMs ?? null;
  }
}

/** Le statut HTTP de refus pour excès de débit. */
export const HTTP_TOO_MANY_REQUESTS = 429;

/**
 * La panne d'une réponse HTTP 429/5xx, avec son statut et son `Retry-After`
 * (en secondes ou en date HTTP, RFC 9110) — `null` quand l'en-tête manque
 * ou ne se lit pas.
 */
export function unavailableFromResponse(provider: string, response: Response): ProviderUnavailableError {
  return new ProviderUnavailableError(provider, `HTTP ${response.status}`, {
    status: response.status,
    retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
  });
}

export function parseRetryAfter(header: string | null, nowMs: number = Date.now()): number | null {
  if (header === null || header.trim() === "") return null;
  const text = header.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const dateMs = Date.parse(text);
  return Number.isNaN(dateMs) ? null : Math.max(0, dateMs - nowMs);
}

/** TTL du cache négatif : un introuvable retente après 7 jours (#176). */
export const NOT_FOUND_RETRY_DAYS = 7;
/** TTL du « pas de couverture » : la chaîne retente après 30 jours (#176). */
export const COVER_RECHECK_DAYS = 30;

/** Vrai si l'horodatage a moins de `days` jours (invalide/absent = pas frais). */
export const isTimestampFresh = (
  iso: string | null | undefined,
  days: number,
  nowMs: number = Date.now(),
): boolean => iso != null && nowMs - Date.parse(iso) < days * 86_400_000;

/**
 * Un nombre de pages de SOURCE → un entier exploitable, ou `null` (inconnu).
 *
 * Le monde réel envoie des zéros (#154, vu en prod : BnF « 0 p. » au dépôt
 * légal, Google Books) — et 0 n'est pas un nombre de pages, c'est « on ne sait
 * pas ». Sans ce filtre, le zéro se FIGE dans barcode_cache puis bloque tous
 * les gestes (validateBook le refuse, à raison — mais l'utilisateur n'a aucun
 * champ à corriger sur la feuille de scan). Appliqué aux mappings de sources
 * ET à la lecture du cache : les entrées déjà polluées guérissent d'elles-
 * mêmes, sans migration.
 */
export const sanitizePageCount = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
