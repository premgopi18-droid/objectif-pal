import { LibraryView } from "@/components/library/library-view";
import { PageLoadError } from "@/components/page-load-error";
import { PalView } from "@/components/pal/pal-view";
import { appToday } from "@/lib/dates";
import { TitleWithSearch } from "@/components/search/search-entry-link";
import { SeriesView } from "@/components/series/series-view";
import { LoansView } from "@/components/loans/loans-view";
import { SegmentNav } from "@/components/ui/segment-nav";
import { WishlistView } from "@/components/wishlist/wishlist-view";
import { deriveLibrary } from "@/lib/library/derive-library";
import { derivePal } from "@/lib/pal/derive-pal";
import { loadSeriesNextInPile, loadSeriesSegment } from "@/lib/series/queries";
import { fetchAllRowsOrError } from "@/lib/supabase/pagination";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { LOAN_COPY } from "@/lib/loans/copy";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import { deriveLoans } from "@/lib/loans/derive-loans";
import { WISHLIST_COPY } from "@/lib/wishlist/copy";
import { deriveWishlist } from "@/lib/wishlist/derive-wishlist";

/**
 * La Bibliothèque — trois volets portés par `?vue=` (design-specs §3) :
 *   - `pile` (défaut) : la PAL, « ce que je possède et n'ai pas lu » (§4.6) ;
 *   - `tous` : TOUS les livres possédés (issue #49), même sans lecture ni achat
 *     actif — l'angle mort des projections ;
 *   - `series` : le suivi de séries (§4.17, lot B) — lus · dans la pile · total,
 *     dérivé côté serveur depuis les livres reliés au référentiel partagé ;
 *   - `envies` : la liste d'envies (#384, §4.22) — hors pile, hors barème ;
 *   - `emprunts` : les emprunts en cours (#164, §4.13) — hors pile, hors barème.
 * On ne charge que les données du volet demandé — bascule = navigation d'URL.
 */
const LIBRARY_VIEWS = [
  { value: "pile", label: "Pile (PAL)" },
  { value: "tous", label: "Tous" },
  { value: "series", label: "Séries" },
  { value: "envies", label: WISHLIST_COPY.segment },
  { value: "emprunts", label: LOAN_COPY.segment },
] as const;

type LibraryViewKey = (typeof LIBRARY_VIEWS)[number]["value"];

export default async function BibliothequePage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; livre?: string; serie?: string }>;
}) {
  // `livre` (#275) : le Journal renvoie ici pour « Modifier la fiche » — la
  // vue « tous » ouvre la fiche de ce livre. Un id inconnu est ignoré.
  // `serie` (lot B) : les Stats renvoient ici — la vue « series » ouvre la fiche.
  const { vue, livre, serie } = await searchParams;
  // Défaut « pile » : le volet le plus fréquent (§3). Toute valeur inconnue y retombe.
  const view: LibraryViewKey = LIBRARY_VIEWS.find((option) => option.value === vue)?.value ?? "pile";
  const supabase = await createServerSupabaseClient();
  // L'identité UNE fois pour les trois volets : `getClaims()` vérifie le JWT
  // localement (#125), zéro aller-retour. Elle sert le filtre `user_id` des
  // lectures de listes (#377, défense en profondeur en plus de la RLS).
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <PageLoadError title="Bibliothèque" message="Session expirée — reconnecte-toi." />;

  // Le volet passe EN ENFANT du SegmentNav (#331 item 2) : c'est lui qui
  // l'atténue pendant la navigation vers le volet suivant.
  const withSegments = (panel: React.ReactNode) => (
    <div className="mt-4">
      <SegmentNav label="Vue de la bibliothèque" options={LIBRARY_VIEWS} value={view}>
        {panel}
      </SegmentNav>
    </div>
  );

  if (view === "envies") {
    // Les envies OUVERTES avec leur fiche vivante (embed plusieurs-à-un, une
    // ligne par envie). Paginé et trié sur `id` (#377) ; l'ordre d'affichage
    // vient de `deriveWishlist`. Aucune requête de plus sur la Pile ni « Tous ».
    // Les lectures de la fiche (un emprunt lu, puis convoité) disent ce que
    // coûterait l'achat : pile ou non, malus ou non (review #394, M2).
    const { data, error } = await fetchAllRowsOrError((from, to) =>
      supabase
        .from("wishlist_items")
        .select(
          `id, origin, wished_at, closed_at, deleted_at,
           books!inner (id, title, series_name, issue_number, category, cover_url, authors, publisher, deleted_at,
             readings (status, started_at, finished_at, deleted_at))`,
        )
        .eq("user_id", userId)
        .is("closed_at", null)
        .is("deleted_at", null)
        .is("books.deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    );
    if (error) return <PageLoadError title="Bibliothèque" message={WISHLIST_COPY.loadError} />;
    return (
      <section className="py-6">
        <TitleWithSearch title="Bibliothèque" from="bibliotheque" />
        {withSegments(<WishlistView entries={deriveWishlist(data)} />)}
      </section>
    );
  }

  if (view === "emprunts") {
    // Les emprunts OUVERTS avec leur fiche vivante (embed plusieurs-à-un), même
    // forme que les envies. Paginé et trié sur `id` (#377) ; l'ordre d'affichage
    // vient de `deriveLoans`.
    const { data, error } = await fetchAllRowsOrError((from, to) =>
      supabase
        .from("loans")
        .select(
          `id, borrowed_at, created_at, ended_at, deleted_at, lender_kind, lender_name, due_at,
           books!inner (id, title, series_name, issue_number, category, cover_url, authors, publisher, deleted_at,
             readings (status, deleted_at))`,
        )
        .eq("user_id", userId)
        .is("ended_at", null)
        .is("deleted_at", null)
        .is("books.deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    );
    if (error) return <PageLoadError title="Bibliothèque" message={LOAN_SERVER_COPY.loadError} />;
    return (
      <section className="py-6">
        <TitleWithSearch title="Bibliothèque" from="bibliotheque" />
        {withSegments(<LoansView entries={deriveLoans(data)} />)}
      </section>
    );
  }

  if (view === "series") {
    const data = await loadSeriesSegment(supabase, userId);
    if ("error" in data) {
      console.error("[bibliotheque] séries:", data.error);
      return <PageLoadError title="Bibliothèque" message="Impossible de charger les séries — réessaie." />;
    }
    return (
      <section className="py-6">
        <TitleWithSearch title="Bibliothèque" from="bibliotheque" />
        {withSegments(
          // `key` : un autre `?serie=` sans remontage rejoue l'ouverture de fiche (même patron que `?livre=`).
          <SeriesView key={serie ?? ""} data={data} focusSeriesId={typeof serie === "string" ? serie : null} />,
        )}
      </section>
    );
  }

  if (view === "tous") {
    // TOUS les livres. Lu avec le client SESSION : la RLS ne montre que les
    // livres de l'utilisateur. Paginé (#377) : PostgREST tronque SANS ERREUR à
    // `max_rows`, trié sur `id` pour des pages stables.
    const { data, error } = await fetchAllRowsOrError((from, to) =>
      supabase
        .from("books")
        .select(
          // `authors`, `publisher` et `page_count` ne s'affichent pas dans la
          // liste : ils alimentent le formulaire d'édition (#100), qui doit
          // ouvrir déjà rempli sans une requête de plus par livre.
          `id, title, series_name, series_id, issue_number, category, cover_url, cover_chosen_at, created_at,
           authors, publisher, page_count, published_date, barcode_raw, isbn,
           series (name),
           readings (status, started_at, finished_at, deleted_at),
           purchases (purchased_at, deleted_at),
           ownerships (owned_since, disposed_at, deleted_at, declared_at, reopened_after)`,
        )
        .eq("user_id", userId)
        .is("deleted_at", null)
        // Les embeds supprimés en douceur sont élagués dès la requête —
        // deriveLibrary refiltre de toute façon (défense en profondeur).
        .is("readings.deleted_at", null)
        .is("purchases.deleted_at", null)
        .is("ownerships.deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    );

    if (error) {
      return <PageLoadError title="Bibliothèque" message="Impossible de charger la bibliothèque — réessaie." />;
    }

    const entries = deriveLibrary(data);

    return (
      <section className="py-6">
        <TitleWithSearch title="Bibliothèque" from="bibliotheque" />
        {withSegments(
          // `key` (review #280) : un autre `?livre=` sans remontage rejoue l'ouverture de fiche.
          <LibraryView key={livre ?? ""} entries={entries} focusBookId={typeof livre === "string" ? livre : null} />,
        )}
      </section>
    );
  }

  // Volet Pile (l'ancienne PAL). Toute la sémantique de pile (entrées, sorties,
  // rachats de déjà-lus) vit dans la fonction pure `derivePal`, testée.
  // Paginé (#377), même patron que le volet « tous ».
  const { data, error } = await fetchAllRowsOrError((from, to) =>
    supabase
      .from("books")
      .select(
        // La jointure sur `purchases` était `!inner` (issue #32, lot B) : seuls
        // les livres achetés remontaient, puisqu'eux seuls pouvaient être en
        // pile. Depuis #101, un livre peut être POSSÉDÉ sans achat — l'inner
        // join l'aurait rendu invisible. On charge donc large et on laisse
        // `derivePal` trancher, comme avant #32.
        // Compromis assumé : on transfère aussi les emprunts (livres seulement
        // lus), que la dérivation jette. À l'échelle actuelle (une bibliothèque
        // personnelle) c'est sans effet ; la pagination #32 lot C reprendra le
        // sujet, et c'est là qu'un filtre serveur « possédé » aura sa place.
        // `publisher` : pour que ces MÊMES lignes servent la dérivation des séries
        // (le vivier de la roulette) sans relire la table (fluidité #333, item 3).
        // `wishlist_items` : la règle de série du vivier (#384) — un tome en envie n'y « manque » pas.
        // `authors`, `isbn`, `barcode_raw`, `series (name)` : la recherche de la pile (#382) —
        // la série en embed plusieurs-à-un, une ligne par livre, jamais plafonnée.
        `id, title, series_name, series_id, issue_number, category, cover_url, publisher, authors, isbn, barcode_raw, published_date, created_at, deleted_at,
         series (name),
         purchases (id, purchased_at, deleted_at),
         readings (status, started_at, finished_at, deleted_at),
         ownerships (id, owned_since, disposed_at, deleted_at, declared_at, reopened_after),
         wishlist_items (closed_at, deleted_at)`,
      )
      .eq("user_id", userId)
      .is("deleted_at", null)
      // Les filtres sur les embeds élaguent les lignes supprimées en douceur dès
      // la requête — derivePal refiltre de toute façon (défense en profondeur).
      .is("purchases.deleted_at", null)
      .is("readings.deleted_at", null)
      .is("ownerships.deleted_at", null)
      .order("id", { ascending: true })
      .range(from, to),
  );
  // Le vivier du mode « on continue une série » (§4.16, lot C) — dérivé des
  // MÊMES lignes (fluidité #333, item 3 : avant, `books` était relu en entier
  // avec ses trois embeds) ; un échec rend vide, jamais bloquant.
  const seriesNextBookIds = error ? [] : await loadSeriesNextInPile(supabase, data);

  if (error) {
    return <PageLoadError title="Bibliothèque" message="Impossible de charger la pile — réessaie." />;
  }

  const { entries, entryDates, exitDates, disposalExitDates, undatedEntryCount, undatedExitCount } = derivePal(data);

  return (
    <section className="py-6">
      <TitleWithSearch title="Bibliothèque" from="bibliotheque" />
      {withSegments(
        <PalView
          entries={entries}
          entryDates={entryDates}
          exitDates={exitDates}
          undatedEntryCount={undatedEntryCount}
          undatedExitCount={undatedExitCount}
          disposalExitDates={disposalExitDates}
          seriesNextBookIds={seriesNextBookIds}
          renderedToday={appToday()}
        />,
      )}
    </section>
  );
}
