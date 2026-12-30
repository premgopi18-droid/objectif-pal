import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { PageLoadError } from "@/components/page-load-error";
import { LibrarySearch } from "@/components/search/library-search";
import { backLinkLabel, LIBRARY_SEARCH_COPY, parseSearchOrigin, SEARCH_ORIGINS } from "@/lib/search/copy";
import { deriveSearchEntries } from "@/lib/search/library-search";
import { fetchAllRowsOrError } from "@/lib/supabase/pagination";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * La loupe (#382, specs §12) — tous ses livres d'un coup, cherchés SUR
 * L'APPAREIL. La page charge UNE ligne par livre non supprimé avec ses faits ;
 * l'état de chaque livre vient des règles partagées (`deriveSearchEntries`) ;
 * l'index et la frappe vivent côté client. Aucune requête par frappe.
 *
 * Lue avec le client SESSION (la RLS ne montre que ses livres) ET filtrée par
 * `user_id` (#377, défense en profondeur). Paginée : PostgREST tronque SANS
 * ERREUR à `max_rows`, triée sur `id` pour des pages stables. La série vient
 * en embed plusieurs-à-un — une ligne par livre, jamais plafonnée, et pas de
 * `.in("id", …)` qui grandirait avec la bibliothèque (review 2 de #379, S4).
 */
export default async function RecherchePage({ searchParams }: { searchParams: Promise<{ depuis?: string }> }) {
  const origin = parseSearchOrigin((await searchParams).depuis);
  const supabase = await createServerSupabaseClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <PageLoadError title={LIBRARY_SEARCH_COPY.title} message={LIBRARY_SEARCH_COPY.sessionExpired} />;

  const { data, error } = await fetchAllRowsOrError((from, to) =>
    supabase
      .from("books")
      .select(
        `id, title, series_name, series_id, issue_number, category, cover_url, authors, publisher, isbn, barcode_raw,
         series (name),
         readings (status, started_at, finished_at, deleted_at),
         purchases (purchased_at, deleted_at),
         ownerships (owned_since, disposed_at, deleted_at, declared_at, reopened_after),
         wishlist_items (closed_at, deleted_at),
         loans (ended_at, deleted_at)`,
      )
      .eq("user_id", userId)
      .is("deleted_at", null)
      // Les embeds supprimés en douceur sont élagués dès la requête — la
      // dérivation refiltre de toute façon (défense en profondeur).
      .is("readings.deleted_at", null)
      .is("purchases.deleted_at", null)
      .is("ownerships.deleted_at", null)
      .order("id", { ascending: true })
      .range(from, to),
  );

  if (error) return <PageLoadError title={LIBRARY_SEARCH_COPY.title} message={LIBRARY_SEARCH_COPY.loadError} />;

  return (
    <section className="py-6">
      <div className="flex items-center gap-2">
        <Link
          href={SEARCH_ORIGINS[origin].href}
          aria-label={backLinkLabel(origin)}
          className="-ml-2 grid size-11 flex-none place-items-center rounded-xl text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          <ChevronLeft aria-hidden="true" className="size-6" />
        </Link>
        <h1 className="text-2xl font-bold">{LIBRARY_SEARCH_COPY.title}</h1>
      </div>
      <p className="mt-1 text-sm text-ink2">{SEARCH_ORIGINS[origin].intro}</p>
      <LibrarySearch entries={deriveSearchEntries(data)} />
    </section>
  );
}
