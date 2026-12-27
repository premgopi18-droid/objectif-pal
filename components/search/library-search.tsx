"use client";

import Link from "next/link";
import { memo, useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { journalSearchString, NO_JOURNAL_FILTERS } from "@/components/journal/journal-url";
import { Badge } from "@/components/ui/badge";
import { BookRow } from "@/components/ui/book-row";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { formatBookSubtitle } from "@/lib/books/format";
import {
  LIBRARY_SEARCH_COPY,
  matchingVolumesLabel,
  noResultMessage,
  OWN_BOOK_STATE_BADGES,
  resultCountLabel,
  seriesRowLabel,
  seriesSummaryLine,
  OWN_BOOKS_SEARCH_PLACEHOLDER,
} from "@/lib/search/copy";
import { buildSearchIndex, OWN_BOOK_SEARCH_FIELDS, searchIndex } from "@/lib/search/entry-search";
import { groupSearchResults, type SearchEntry, type SearchResult } from "@/lib/search/library-search";

/**
 * La loupe côté appareil (#382) : l'index est normalisé UNE fois par
 * chargement (`useMemo` sur les entrées), la frappe ne fait que filtrer.
 * `useDeferredValue` + la liste sous `memo` gardent le champ fluide si un
 * appareil lent peine à rendre les lignes : la frappe urgente ne re-rend que
 * le champ — pas de debounce, rien ne part sur le réseau.
 */

/** Les lignes rendues d'un coup : au-delà, « Voir plus » — une liste de 800 lignes ne se lit pas. */
const RESULT_PAGE_SIZE = 50;

const LINK_CLASS =
  "block rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

/** Où vit la fiche d'un livre : « Tous » s'il est à soi, le Journal s'il n'a que ses lectures. */
function bookHref(entry: SearchEntry): string | null {
  if (entry.isInInventory) return `/bibliotheque?vue=tous&livre=${encodeURIComponent(entry.bookId)}`;
  if (entry.hasReadings) return `/journal?${journalSearchString(NO_JOURNAL_FILTERS, undefined, undefined, entry.title)}`;
  return null; // cédé sans lecture : il n'a plus de fiche à ouvrir
}

function MaybeLink({ href, children }: { href: string | null; children: ReactNode }) {
  return href === null ? (
    <>{children}</>
  ) : (
    <Link href={href} className={LINK_CLASS}>
      {children}
    </Link>
  );
}

function ResultRow({ result }: { result: SearchResult }) {
  if (result.kind === "series") {
    return (
      <MaybeLink href={`/bibliotheque?vue=series&serie=${encodeURIComponent(result.seriesId)}`}>
        <BookRow
          title={seriesRowLabel(result.name)}
          // Le tome qui prête sa couverture à la ligne : la réparation (§5.4) vaut ici comme ailleurs.
          bookId={result.coverBookId}
          coverUrl={result.coverUrl}
          meta={
            <>
              <div className="truncate">{seriesSummaryLine(result.summary)}</div>
              <div className="truncate">{matchingVolumesLabel(result.matchingVolumes.length)}</div>
            </>
          }
          action={<span aria-hidden="true" className="text-ink3">›</span>}
        />
      </MaybeLink>
    );
  }
  const { entry } = result;
  const badge = OWN_BOOK_STATE_BADGES[entry.state];
  return (
    <MaybeLink href={bookHref(entry)}>
      <BookRow
        title={entry.title}
        coverUrl={entry.coverUrl}
        bookId={entry.bookId}
        meta={
          <>
            <div className="truncate">
              {formatBookSubtitle(entry.seriesName, entry.issueNumber, CATEGORY_LABELS[entry.category])}
            </div>
            {(entry.authors !== null || entry.publisher !== null) && (
              <div className="truncate">{[entry.authors, entry.publisher].filter(Boolean).join(" · ")}</div>
            )}
          </>
        }
        action={<Badge state={badge.badge}>{badge.label}</Badge>}
      />
    </MaybeLink>
  );
}

const resultKey = (result: SearchResult): string =>
  result.kind === "series" ? `series-${result.seriesId}` : `book-${result.entry.bookId}`;

/** La liste sous `memo` : elle ne se re-rend que quand ses réponses changent, pas à chaque lettre. */
const SearchResults = memo(function SearchResults({ results }: { results: readonly SearchResult[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {results.map((result) => (
        <li key={resultKey(result)}>
          <ResultRow result={result} />
        </li>
      ))}
    </ul>
  );
});

export function LibrarySearch({ entries }: { entries: SearchEntry[] }) {
  const [searchText, setSearchText] = useState("");
  const deferredSearchText = useDeferredValue(searchText);
  // La profondeur affichée, attachée à SON aiguille : une nouvelle frappe repart de la première page.
  const [shown, setShown] = useState({ searchText: "", count: RESULT_PAGE_SIZE });

  const index = useMemo(() => buildSearchIndex(entries, OWN_BOOK_SEARCH_FIELDS), [entries]);
  const isEmptyQuery = deferredSearchText.trim() === "";
  const results = useMemo(
    () => (isEmptyQuery ? [] : groupSearchResults(searchIndex(index, deferredSearchText), entries, deferredSearchText)),
    [index, entries, deferredSearchText, isEmptyQuery],
  );

  const visibleCount = shown.searchText === deferredSearchText ? shown.count : RESULT_PAGE_SIZE;
  // Mémoïsé : une identité stable, sinon le `memo` de la liste ne servirait à rien.
  const visibleResults = useMemo(() => results.slice(0, visibleCount), [results, visibleCount]);

  return (
    <div className="mt-4 flex flex-col gap-3">
      <form
        role="search"
        onSubmit={(event) => {
          // « Rechercher » au clavier : rien à envoyer, on range le clavier pour laisser voir les réponses.
          event.preventDefault();
          (event.currentTarget.elements.namedItem("q") as HTMLInputElement | null)?.blur();
        }}
      >
        <input
          type="search"
          name="q"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder={OWN_BOOKS_SEARCH_PLACEHOLDER}
          aria-label={LIBRARY_SEARCH_COPY.fieldLabel}
          // La page n'a qu'un geste : chercher. Le focus y est d'emblée (le clavier, lui,
          // n'apparaît sur iOS qu'au toucher : un focus hors geste ne l'ouvre pas).
          autoFocus
          autoComplete="off"
          enterKeyHint="search"
          className="w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm text-ink placeholder:text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        />
      </form>

      {/* L'annonce polie : le compte, pas la liste — un lecteur d'écran n'a pas à tout relire à chaque lettre. */}
      <p aria-live="polite" className="text-sm text-ink2">
        {isEmptyQuery
          ? LIBRARY_SEARCH_COPY.emptyQuery
          : results.length === 0
            ? noResultMessage(deferredSearchText)
            : resultCountLabel(results.length)}
      </p>

      {results.length > 0 && <SearchResults results={visibleResults} />}

      {results.length > visibleCount && (
        <button
          type="button"
          onClick={() => setShown({ searchText: deferredSearchText, count: visibleCount + RESULT_PAGE_SIZE })}
          className="rounded-xl border border-line bg-card px-3 py-2.5 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          {LIBRARY_SEARCH_COPY.showMore}
        </button>
      )}
    </div>
  );
}
