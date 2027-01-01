import { JournalList, type JournalEntry } from "@/components/journal/journal-list";
import {
  JOURNAL_MAX_DEPTH,
  JOURNAL_PAGE_SIZE,
  parseJournalDepth,
  parseJournalFilters,
  parseJournalSearch,
  parseJournalSort,
} from "@/components/journal/journal-url";
import { PageLoadError } from "@/components/page-load-error";
import { TitleWithSearch } from "@/components/search/search-entry-link";
import { escapeIlikePattern, normalizeForSearch } from "@/lib/search/entry-search";
import { fetchAllRows, fetchAllRowsOrError, type PageResponse } from "@/lib/supabase/pagination";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { compareText } from "@/lib/locale";
import { loadJournalLoans } from "@/lib/loans/journal-loans";

/**
 * La fenêtre du journal (les `rowCount` premières lignes), lue PAR PAGES
 * (#377) : en un seul appel, PostgREST la coupait à 1 000 lignes. Le compte
 * exact vient de la 1ʳᵉ page, la seule qui le demande — c'est lui qui dit
 * s'il reste à charger (plus de ligne témoin, review 2 de #379).
 */
async function fetchJournalWindow<T>(
  fetchPage: (from: number, to: number, withCount: boolean) => PageResponse<T> & PromiseLike<{ count: number | null }>,
  rowCount: number,
) {
  // Le type est posé à la main : TypeScript ne voit pas l'affectation faite
  // dans le callback, et réduirait `count` à `null` (review 2 de #379).
  let count = null as number | null;
  const result = await fetchAllRowsOrError(
    async (from, to) => {
      const page = await fetchPage(from, to, from === 0);
      if (from === 0) count = page.count;
      return page;
    },
    { maxRows: rowCount },
  );
  return { ...result, count };
}

/**
 * Le journal — specs §4.2 : tout ce que je lis et ai lu, avec les états, les
 * dates, et le geste qui rapporte les points (« Terminé », un tap). Lu avec le
 * client SESSION : la RLS ne montre que les lectures de l'utilisateur.
 *
 * PAGINÉ (#32 lot C) : filtres et profondeur vivent dans les searchParams —
 * la requête ne rapporte que la tranche affichée, dans l'ordre CONTRACTUEL de
 * la vue `journal_entries` (#146 : l'activité d'abord, figé en SQL — c'est ce
 * qui permet à « Charger plus » de prolonger l'ordre au lieu de l'entremêler).
 * Les gestes continuent de rafraîchir par revalidation : la liste reste une
 * prop du serveur, aucune copie d'état côté client.
 */
export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createServerSupabaseClient();
  const params = await searchParams;
  const filters = parseJournalFilters(params);
  const depth = parseJournalDepth(params);
  const sort = parseJournalSort(params);
  const search = parseJournalSearch(params);

  // Une requête NEUVE par page (#377) : un builder Supabase s'exécute à chaque
  // `await` — on ne le rejoue pas. Le compte exact ne se demande qu'à la 1ʳᵉ.
  const buildEntriesQuery = (withCount: boolean) => {
    let query = supabase
      .from("journal_entries")
      .select(
        "id, status, started_at, finished_at, rating, comment, book_id, title, series_name, issue_number, category, cover_url, page_count, published_date",
        withCount ? { count: "exact" } : undefined,
      );
    if (filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.category !== "all") query = query.eq("category", filters.category);
    if (filters.seriesName !== "all") query = query.eq("series_name", filters.seriesName);
    if (filters.month !== "all") query = query.eq("journal_month", filters.month);
    // La recherche (#222) — côté SQL, la seule qui fouille TOUT le journal
    // paginé : l'aiguille est normalisée par la MÊME règle que `search_text`
    // (parité TS/unaccent, lib/search) et échappée (`%_\` sont des jokers).
    if (search !== "") query = query.ilike("search_text", `%${escapeIlikePattern(normalizeForSearch(search))}%`);

    // Le tri (#217) : « activite » est l'ordre contractuel #146 ; les autres
    // sont des vues alternatives — sans-date et sans-note relégués en bas
    // (nullsFirst: false), id en départage final pour un ordre total (la
    // condition de « Charger plus »).
    const ordered = (() => {
      switch (sort) {
        case "lecture":
          return query.order("journal_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
        case "note":
          return query
            .order("rating", { ascending: false, nullsFirst: false })
            .order("journal_date", { ascending: false, nullsFirst: false });
        case "ajout":
          return query.order("created_at", { ascending: false });
        case "ajout-ancien":
          return query.order("created_at", { ascending: true });
        case "titre":
          return query.order("title", { ascending: true });
        case "titre-inverse":
          return query.order("title", { ascending: false });
        // La parution (#357) : sans-date en bas dans les DEUX sens ; à date égale
        // (deux lectures d'un même livre, une même année), l'ordre alphabétique.
        case "parution":
          return query.order("published_date", { ascending: false, nullsFirst: false }).order("title", { ascending: true });
        case "parution-ancienne":
          return query.order("published_date", { ascending: true, nullsFirst: false }).order("title", { ascending: true });
        default: // « activite » — l'ordre #146, celui des séparateurs de mois
          return query
            .order("journal_rank", { ascending: true })
            .order("journal_date", { ascending: false, nullsFirst: false })
            .order("created_at", { ascending: false });
      }
    })();
    return ordered.order("id", { ascending: true });
  };

  const [entriesResult, optionsResult] = await Promise.all([
    fetchJournalWindow((from, to, withCount) => buildEntriesQuery(withCount).range(from, to), depth),
    // Les options des selects (séries, mois) se dérivent du journal ENTIER,
    // pas de la tranche : 2 colonnes par lecture, paginé anti-troncature
    // (#178) — quelques Ko, pas quelques centaines.
    fetchAllRows(async (from, to) => {
      const { data, error } = await supabase
        .from("journal_entries")
        .select("series_name, journal_month")
        .order("id", { ascending: true })
        .range(from, to);
      if (error) throw new Error(error.message);
      return data ?? [];
    }).catch(() => null),
  ]);

  const { data: rows, error, count } = entriesResult;
  if (error) {
    return <PageLoadError title="Journal" message="Impossible de charger le journal — réessaie." />;
  }

  // Le compte exact (filtres et recherche compris) dit s'il reste à charger.
  // Au plafond, plus de « Charger plus » — il ne chargerait rien de plus — et
  // la liste le DIT (`isCapped`), au lieu de s'arrêter en silence.
  const remaining = count !== null && count > rows.length;
  const hasMore = remaining && depth < JOURNAL_MAX_DEPTH;
  const isCapped = remaining && depth >= JOURNAL_MAX_DEPTH;
  // La frontière snake_case → camelCase : la seule couche qui voit les noms
  // de colonnes de la vue.
  // Dédoublonnées par `id` (review 2 de #379) : une écriture entre deux pages
  // peut, en pagination par offset, servir une ligne deux fois — et une clé
  // React en double.
  const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()];
  const entries: JournalEntry[] = uniqueRows.slice(0, depth).map((row) => ({
    id: row.id as string,
    status: row.status as JournalEntry["status"],
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    rating: row.rating === null ? null : Number(row.rating),
    comment: row.comment,
    book: {
      bookId: row.book_id as string,
      title: row.title as string,
      seriesName: row.series_name,
      issueNumber: row.issue_number,
      category: row.category as JournalEntry["book"]["category"],
      coverUrl: row.cover_url,
      pageCount: row.page_count,
      publishedDate: row.published_date,
    },
  }));

  // Les lectures qui viennent d'un emprunt (#439) : leur source, et « ♡ Je veux
  // l'avoir ». Après la tranche, car il faut ses ids ; jamais bloquant.
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  const loansByReading = userId ? await loadJournalLoans(supabase, userId, entries.map((entry) => entry.id)) : new Map();
  const entriesWithLoans = loansByReading.size === 0 ? entries : entries.map((entry) => ({ ...entry, loan: loansByReading.get(entry.id) ?? null }));

  const seriesOptions = [
    ...new Set((optionsResult ?? []).map((row) => row.series_name).filter((name): name is string => name !== null)),
  ].sort(compareText);
  const monthOptions = [
    ...new Set((optionsResult ?? []).map((row) => row.journal_month).filter((month): month is string => month !== null)),
  ]
    .sort()
    .reverse();

  return (
    <section className="py-6">
      <TitleWithSearch title="Journal" from="journal" />
      <JournalList
        entries={entriesWithLoans}
        filters={filters}
        sort={sort}
        search={search}
        totalCount={count ?? entries.length}
        hasMore={hasMore}
        isCapped={isCapped}
        depth={depth}
        seriesOptions={seriesOptions}
        monthOptions={monthOptions}
      />
    </section>
  );
}
