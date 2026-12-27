"use client";

import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { BookRow } from "@/components/ui/book-row";
import { formatBookSubtitle } from "@/lib/books/format";
import { appendCatalogBooks, catalogCodeQuery, partitionOwnedCatalogBooks } from "@/lib/catalog/choose";
import {
  CATALOG_SCREEN_COPY,
  CATALOG_SOURCE_LABELS,
  catalogBookMeta,
  catalogResultCountLabel,
  catalogSeriesMeta,
  chooseCatalogBookLabel,
  chooseCatalogSeriesLabel,
  googleAddedLabel,
  manualEntryLabel,
  noCatalogResultMessage,
  ownedEditionsLabel,
  sourceAnsweredLabel,
  sourceDownLabel,
} from "@/lib/catalog/copy";
import { CATALOG_QUERY_LENGTH, normalizeCatalogQuery } from "@/lib/catalog/query";
import type { CatalogBook, CatalogSearchResponse, CatalogSeries, CatalogSourceName } from "@/lib/catalog/types";
import { LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { LIBRARY_SEARCH_COPY, seriesRowLabel } from "@/lib/search/copy";

/**
 * La section « Catalogue » de la recherche (#383, specs §4.21) : ce que l'on
 * n'a pas encore. Le cache partagé, les séries GCD, la BnF et OpenLibrary à la
 * frappe — après une pause, une requête à la fois (la précédente est
 * annulée) ; Google Books au TAP seulement. Chaque source dit son état :
 * une panne n'est jamais « rien trouvé » (#175).
 *
 * Les réponses sont gardées par requête le temps de la page : revenir sur
 * « blacksad » après « blacksa » ne repaie pas un tick de quota.
 */

/** La pause de frappe avant de partir : 3 lettres tapées d'affilée ne coûtent qu'UNE requête. */
const CATALOG_SEARCH_DEBOUNCE_MILLISECONDS = 350;

/** Les réponses gardées sous la main — assez pour revenir en arrière dans une frappe, pas une base. */
const CATALOG_RESPONSES_KEPT = 12;

/** Les sources à la frappe, dans l'ordre des pastilles. `known` est fondu dans « Catalogue » : pas de pastille. */
const KEYSTROKE_SOURCES: readonly CatalogSourceName[] = ["gcd", "bnf", "open_library"];

type CatalogOutcome =
  | { kind: "ok"; response: CatalogSearchResponse }
  | { kind: "rate-limited" }
  | { kind: "failed"; message: string };

type GoogleOutcome =
  | { kind: "loading" }
  | { kind: "ok"; books: CatalogBook[]; isAvailable: boolean }
  | { kind: "refused"; message: string };

type CatalogSearchProps = {
  /** La frappe (différée) du champ de la loupe. */
  query: string;
  /** Les codes de ses propres livres : une édition déjà à soi est plus haut, pas ici. */
  ownCodes: ReadonlySet<string>;
  onOpenBook: (book: CatalogBook) => void;
  onOpenSeries: (series: CatalogSeries) => void;
  onLookupCode: (code: string) => void;
  onManualEntry: (title: string) => void;
};

/** Une requête de la frappe. `null` = annulée (une frappe plus récente a pris la main). */
async function fetchCatalog(query: string, signal: AbortSignal): Promise<CatalogOutcome | null> {
  try {
    const response = await fetch(`/api/catalog/search?q=${encodeURIComponent(query)}`, { signal });
    if (response.status === 429) return { kind: "rate-limited" };
    if (response.status === 401) return { kind: "failed", message: LIBRARY_SEARCH_COPY.sessionExpired };
    if (!response.ok) return { kind: "failed", message: CATALOG_SCREEN_COPY.failed };
    return { kind: "ok", response: (await response.json()) as CatalogSearchResponse };
  } catch {
    return signal.aborted ? null : { kind: "failed", message: CATALOG_SCREEN_COPY.failed };
  }
}

/** « Chercher plus loin » : un appel, au tap. Le 429 porte son message (quota du compte, ou plafond du jour). */
async function fetchGoogle(query: string): Promise<GoogleOutcome> {
  try {
    const response = await fetch(`/api/catalog/google?q=${encodeURIComponent(query)}`);
    if (response.status === 429) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      return { kind: "refused", message: payload?.error ?? LOOKUP_RATE_LIMIT_MESSAGE };
    }
    if (response.status === 401) return { kind: "refused", message: LIBRARY_SEARCH_COPY.sessionExpired };
    if (!response.ok) return { kind: "ok", books: [], isAvailable: false };
    const payload = (await response.json()) as CatalogSearchResponse;
    return { kind: "ok", books: payload.books, isAvailable: payload.sources.google_books !== "unavailable" };
  } catch {
    return { kind: "ok", books: [], isAvailable: false };
  }
}

const PILL_CLASS = "inline-flex items-center gap-1.5 rounded-full border border-line bg-card2 px-2.5 py-0.5 text-[11px] font-bold";

function SourcePill({ label, status }: { label: string; status: "loading" | "ok" | "unavailable" | "idle" }) {
  if (status === "loading") {
    return (
      <span className={`${PILL_CLASS} text-ink2`}>
        <span aria-hidden="true" className="size-2.5 animate-spin rounded-full border-2 border-ink3 border-t-transparent motion-reduce:animate-none" />
        {label}
      </span>
    );
  }
  if (status === "ok") return <span className={`${PILL_CLASS} text-green`}>{sourceAnsweredLabel(label)}</span>;
  if (status === "unavailable") return <span className={`${PILL_CLASS} text-red`}>{sourceDownLabel(label)}</span>;
  return <span className={`${PILL_CLASS} text-ink3`}>{label}</span>;
}

/**
 * Une ligne tappable entière : le bouton d'action s'étire sur la ligne
 * (`after:inset-0`) — la ligne reste un `article` avec son titre, le bouton
 * porte le nom du geste. Un `<button>` ne peut pas contenir un titre.
 */
function ChoiceRow({ label, onChoose, children }: { label: string; onChoose: () => void; children: (action: ReactNode) => ReactNode }) {
  const action = (
    <button
      type="button"
      onClick={onChoose}
      aria-label={label}
      className="rounded-md px-1 text-ink3 after:absolute after:inset-0 after:rounded-card after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
    >
      <span aria-hidden="true">›</span>
    </button>
  );
  return <div className="relative transition active:scale-[0.99]">{children(action)}</div>;
}

const CatalogResults = memo(function CatalogResults({
  series,
  books,
  onOpenBook,
  onOpenSeries,
}: {
  series: readonly CatalogSeries[];
  books: readonly CatalogBook[];
  onOpenBook: (book: CatalogBook) => void;
  onOpenSeries: (series: CatalogSeries) => void;
}) {
  return (
    <ul className="flex flex-col gap-2.5">
      {series.map((entry) => (
        <li key={`series-${entry.seriesId}`}>
          <ChoiceRow label={chooseCatalogSeriesLabel(entry.name)} onChoose={() => onOpenSeries(entry)}>
            {(action) => (
              <BookRow
                title={seriesRowLabel(entry.name)}
                placeholderEmoji="📚"
                meta={
                  <>
                    <div className="truncate">{catalogSeriesMeta(entry)}</div>
                    <div className="truncate text-ink3">{CATALOG_SOURCE_LABELS.gcd}</div>
                  </>
                }
                action={action}
              />
            )}
          </ChoiceRow>
        </li>
      ))}
      {books.map((book) => {
        const subtitle = book.seriesName ? formatBookSubtitle(book.seriesName, book.issueNumber, null) : null;
        const meta = catalogBookMeta(book);
        return (
          <li key={`book-${book.barcode}`}>
            <ChoiceRow label={chooseCatalogBookLabel(book.title)} onChoose={() => onOpenBook(book)}>
              {(action) => (
                <BookRow
                  title={book.title}
                  coverUrl={book.coverUrl}
                  meta={
                    <>
                      {subtitle && <div className="truncate">{subtitle}</div>}
                      {meta && <div className="truncate">{meta}</div>}
                      <div className="truncate text-ink3">{CATALOG_SOURCE_LABELS[book.source]}</div>
                    </>
                  }
                  action={action}
                />
              )}
            </ChoiceRow>
          </li>
        );
      })}
    </ul>
  );
});

/** Garde une réponse par requête, la plus récente d'abord, sans dépasser la borne. */
function remember<T>(entries: readonly { query: string; outcome: T }[], query: string, outcome: T) {
  return [{ query, outcome }, ...entries.filter((entry) => entry.query !== query)].slice(0, CATALOG_RESPONSES_KEPT);
}

export function CatalogSearch({ query, ownCodes, onOpenBook, onOpenSeries, onLookupCode, onManualEntry }: CatalogSearchProps) {
  const trimmedQuery = query.trim();
  const code = catalogCodeQuery(query);
  const normalized = code === null ? normalizeCatalogQuery(query) : null;

  // Les réponses vivent ici, le composant reste monté même champ vidé (review #392, M1) :
  // effacer puis retaper une requête ne repaie pas un tick de quota.
  const [outcomes, setOutcomes] = useState<readonly { query: string; outcome: CatalogOutcome }[]>([]);
  // Google aussi, par requête (review #392, M2) : un refus du plafond du jour tient pour CETTE requête.
  const [googleOutcomes, setGoogleOutcomes] = useState<readonly { query: string; outcome: GoogleOutcome }[]>([]);
  const outcome = normalized === null ? undefined : outcomes.find((entry) => entry.query === normalized)?.outcome;
  const googleOutcome = (normalized === null ? undefined : googleOutcomes.find((entry) => entry.query === normalized)?.outcome) ?? null;
  const hasOutcome = outcome !== undefined;

  useEffect(() => {
    if (normalized === null || hasOutcome) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchCatalog(normalized, controller.signal).then((fetched) => {
        if (fetched !== null) setOutcomes((previous) => remember(previous, normalized, fetched));
      });
    }, CATALOG_SEARCH_DEBOUNCE_MILLISECONDS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalized, hasOutcome]);

  /** Réessayer = oublier la réponse de cette requête : l'effet repart. */
  const retry = useCallback(() => {
    setOutcomes((previous) => previous.filter((entry) => entry.query !== normalized));
  }, [normalized]);

  const searchGoogle = useCallback(() => {
    if (normalized === null) return;
    const requested = normalized;
    setGoogleOutcomes((previous) => remember(previous, requested, { kind: "loading" }));
    void fetchGoogle(requested).then((fetched) => setGoogleOutcomes((previous) => remember(previous, requested, fetched)));
  }, [normalized]);

  const response = outcome?.kind === "ok" ? outcome.response : null;
  const { books, ownedCount, googleAdded } = useMemo(() => {
    if (response === null) return { books: [], ownedCount: 0, googleAdded: 0 };
    const googleBooks = googleOutcome?.kind === "ok" ? googleOutcome.books : [];
    const combined = appendCatalogBooks(response.books, googleBooks, response.query);
    const { fresh, ownedCount: owned } = partitionOwnedCatalogBooks(combined.books, ownCodes);
    return { books: fresh, ownedCount: owned, googleAdded: combined.added };
  }, [response, googleOutcome, ownCodes]);

  // Champ vide : monté (ses réponses restent), muet — l'aide de la loupe suffit.
  if (trimmedQuery === "") return null;

  const hasDownSource = response !== null && KEYSTROKE_SOURCES.some((source) => response.sources[source] === "unavailable");
  const canRetry = outcome?.kind === "rate-limited" || outcome?.kind === "failed" || hasDownSource;
  // Google en rade (5xx, réseau) : le bouton revient — un refus de quota, lui, tient (M5).
  const offersGoogle = googleOutcome === null || (googleOutcome.kind === "ok" && !googleOutcome.isAvailable);
  const resultCount = response === null ? 0 : response.series.length + books.length;

  return (
    <section aria-labelledby="catalog-section-title" className="mt-4 flex flex-col gap-3">
      <h2 id="catalog-section-title" className="text-[11px] font-extrabold uppercase tracking-widest text-ink3">
        {CATALOG_SCREEN_COPY.section}
      </h2>

      {code !== null ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-ink2">{CATALOG_SCREEN_COPY.codeQuery}</p>
          <Button type="button" variant="ghost" block onClick={() => onLookupCode(code)}>
            {CATALOG_SCREEN_COPY.codeLookup}
          </Button>
        </div>
      ) : normalized === null ? (
        <p className="text-sm text-ink2">
          {[...trimmedQuery].length > CATALOG_QUERY_LENGTH.maximum ? CATALOG_SCREEN_COPY.tooLong : CATALOG_SCREEN_COPY.tooShort}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {KEYSTROKE_SOURCES.map((source) => (
              <SourcePill
                key={source}
                label={CATALOG_SOURCE_LABELS[source]}
                status={response === null ? (outcome === undefined ? "loading" : "idle") : (response.sources[source] ?? "idle")}
              />
            ))}
            <SourcePill
              label={googleOutcome === null ? CATALOG_SCREEN_COPY.googleIdle : CATALOG_SOURCE_LABELS.google_books}
              status={
                googleOutcome === null || googleOutcome.kind === "refused"
                  ? "idle"
                  : googleOutcome.kind === "loading"
                    ? "loading"
                    : googleOutcome.isAvailable
                      ? "ok"
                      : "unavailable"
              }
            />
          </div>

          {/* L'annonce polie : le compte, pas la liste (comme « Ta bibliothèque », M7). */}
          <p aria-live="polite" className="sr-only">
            {outcome === undefined
              ? CATALOG_SCREEN_COPY.loadingLabel
              : response === null
                ? ""
                : resultCount === 0
                  ? noCatalogResultMessage(trimmedQuery)
                  : catalogResultCountLabel(resultCount)}
          </p>

          {outcome?.kind === "rate-limited" && (
            <div role="alert" className="rounded-card border border-amber/40 bg-amber/10 p-3 text-sm text-ink">
              {LOOKUP_RATE_LIMIT_MESSAGE} <span className="text-ink2">{CATALOG_SCREEN_COPY.rateLimitedAside}</span>
            </div>
          )}
          {outcome?.kind === "failed" && (
            <div role="alert" className="rounded-card border border-amber/40 bg-amber/10 p-3 text-sm text-ink">
              {outcome.message}
            </div>
          )}
          {canRetry && (
            <Button type="button" variant="ghost" onClick={retry}>
              {CATALOG_SCREEN_COPY.retry}
            </Button>
          )}

          {response !== null && (
            <>
              {resultCount > 0 && (
                <CatalogResults series={response.series} books={books} onOpenBook={onOpenBook} onOpenSeries={onOpenSeries} />
              )}
              {ownedCount > 0 && <p className="text-xs text-ink3">{ownedEditionsLabel(ownedCount)}</p>}
              {resultCount === 0 && ownedCount === 0 && googleOutcome?.kind !== "loading" && (
                <p className="text-sm text-ink2">{noCatalogResultMessage(trimmedQuery)}</p>
              )}

              {offersGoogle && (
                <div className="flex flex-col gap-1.5">
                  <Button type="button" variant="ghost" block onClick={searchGoogle}>
                    {CATALOG_SCREEN_COPY.googleButton}
                  </Button>
                  <p className="text-xs text-ink3">{CATALOG_SCREEN_COPY.googleWhy}</p>
                </div>
              )}
              {googleOutcome?.kind === "refused" && <p className="text-xs text-amber">{googleOutcome.message}</p>}
              {googleOutcome?.kind === "ok" && googleOutcome.isAvailable && (
                <p className="text-xs text-ink3">{googleAddedLabel(googleAdded)}</p>
              )}
            </>
          )}
        </>
      )}

      {/* Un code tapé finit déjà en saisie, son code gardé, si la cascade ne le connaît pas. */}
      {code === null && (
        <div className="mt-2 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => onManualEntry(trimmedQuery)}
            className="min-h-11 text-left text-sm font-semibold text-cyan underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          >
            {manualEntryLabel(trimmedQuery)}
          </button>
        </div>
      )}
    </section>
  );
}
