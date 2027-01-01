import { notFound, unstable_rethrow } from "next/navigation";
import { PageLoadError } from "@/components/page-load-error";
import { YearReviewStory } from "@/components/year-review/year-review-story";
import { getCircleReportsView } from "@/lib/circle/report-queries";
import { deriveYearPalmares, hasCircleContent } from "@/lib/circle/year-palmares";
import { isElapsedYear, yearPalmaresClock } from "@/lib/circle/year-palmares-clock";
import { ownershipFactOf } from "@/lib/pal/derive-pal";
import { cardNameOf } from "@/lib/profile/display-name";
import { fetchReadingEventFacts } from "@/lib/stats/reading-events";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { MonthlyObjective } from "@/lib/scoring/types";
import { attachedLenderOf } from "@/lib/loans/lender";
import type { YearReviewBookRecord, YearReviewFacts } from "@/lib/year-review/derive-year-review";
import { parseYearReviewOrigin, yearReviewReturnHref } from "@/lib/year-review/routes";

/**
 * La rétrospective d'une année (#370, specs §4.19) — `/bilan/annee/2026`
 * (URL française, gelée comme les autres, §4.18).
 *
 * Le serveur ne fait que CHARGER les faits ; le calcul vit dans la fonction
 * pure `deriveYearReview`, appelée côté client comme les Stats : l'année n'est
 * racontable qu'une fois close, et « close » se juge au fuseau de l'APPAREIL.
 * Une année hors bornes (future, sans lecture) n'est pas une erreur : la story
 * affiche la carte « rendez-vous ». Seul un segment qui n'est pas une année
 * donne une 404.
 */
const YEAR_PATTERN = /^\d{4}$/;

export default async function YearReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ an: string }>;
  searchParams: Promise<{ depuis?: string }>;
}) {
  const [{ an: year }, { depuis }] = await Promise.all([params, searchParams]);
  if (!YEAR_PATTERN.test(year)) notFound();

  const supabase = await createServerSupabaseClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) {
    return <PageLoadError title={`Ton année ${year}`} message="Session introuvable — reconnecte-toi." />;
  }

  // Les mois de l'année, au format `date` de la base (le 1ᵉʳ du mois).
  const firstMonth = `${year}-01-01`;
  const lastMonth = `${year}-12-01`;

  // UN étage : tout part en parallèle (seul le cercle attend le profil). Les livres sont
  // TOUS chargés (pas seulement ceux de l'année) : la pile « au départ » est la
  // ligne de base sans date + l'avant-année, et les non-datés se comptent à
  // part. Paginés (#178) : un gros compte franchit le plafond PostgREST.
  // Toutes les requêtes filtrent `user_id` en plus de la RLS (défense en
  // profondeur) ; objectifs et distinctions sont bornés à l'année.
  let bookRows;
  let objectivesResult;
  let picksResult;
  let yearWorkResult;
  let readingEvents;
  let profileResult;
  let circleView;
  // L'horloge AVANT les requêtes (review #367) : le mois du REVEAL (UTC, #214)
  // reste ≤ celui de l'heure SQL. Le mois de Paris, lui, a jusqu'à deux heures
  // d'avance par construction : il ne juge que l'année écoulée — comme la
  // bannière qui mène ici — et le mois qui se clôt (#410), jamais un reveal.
  const now = new Date();
  const palmaresClock = yearPalmaresClock(now);
  const isPastYear = isElapsedYear(year, palmaresClock);
  // `Promise.resolve` : un builder PostgREST est un thenable PARESSEUX — chaque
  // `then` relancerait la requête ; la promesse, elle, ne s'exécute qu'une fois.
  const profilePromise = Promise.resolve(
    supabase
      .from("profiles")
      .select("created_at, display_name, display_name_confirmed_at, avatar_url, circle_joined_at")
      .eq("id", userId)
      .single(),
  );
  try {
    [bookRows, objectivesResult, picksResult, yearWorkResult, readingEvents, profileResult, circleView] = await Promise.all([
      fetchAllRows(async (from, to) => {
        const { data, error } = await supabase
          .from("books")
          .select(
            `id, title, category, publisher, series_name, page_count, cover_url, deleted_at,
             purchases (purchased_at, deleted_at),
             readings (id, status, started_at, finished_at, rating, deleted_at, loans (lender_kind, lender_name, deleted_at)),
             ownerships (owned_since, disposed_at, deleted_at, declared_at, reopened_after, created_at)`,
          )
          .eq("user_id", userId)
          .is("deleted_at", null)
          .is("purchases.deleted_at", null)
          .is("readings.deleted_at", null)
          .is("ownerships.deleted_at", null)
          .order("id", { ascending: true })
          .range(from, to);
        if (error) throw new Error(error.message);
        return data ?? [];
      }),
      supabase
        .from("monthly_objectives")
        .select("month, objective_targets (category, target_count)")
        .eq("user_id", userId)
        .gte("month", firstMonth)
        .lte("month", lastMonth),
      supabase
        .from("monthly_picks")
        .select("month, kind, reading_id")
        .eq("user_id", userId)
        .gte("month", firstMonth)
        .lte("month", lastMonth),
      // L'œuvre de l'année (#373) : une ligne au plus (`unique (user_id, year)`).
      // Facultative : son échec n'emporte pas la page (voir plus bas).
      supabase.from("yearly_picks").select("reading_id, comment").eq("user_id", userId).eq("year", Number(year)).maybeSingle(),
      // Son échec n'emporte pas la page : l'écran « abandons » se masque.
      fetchReadingEventFacts(supabase, userId),
      profilePromise,
      // Le palmarès du cercle (#372) : les agrégats DÉJÀ servis à la page du
      // cercle (aucune RPC nouvelle), sans les distinctions. Chargé seulement
      // pour une année écoulée ET un compte entré au cercle — enchaîné au profil,
      // en parallèle des livres. Son échec n'emporte pas la story : l'écran
      // « cercle » se masque, comme celui des abandons.
      profilePromise
        .then((profile) =>
          isPastYear && profile.data?.circle_joined_at != null
            ? getCircleReportsView(supabase, userId, { withPicks: false })
            : null,
        )
        .catch((error: unknown) => {
          unstable_rethrow(error);
          console.error("[annee] cercle:", error);
          return null;
        }),
    ]);
  } catch (error) {
    // Ne jamais avaler un signal de Next (rendu dynamique, redirection) — #337.
    unstable_rethrow(error);
    console.error("[annee] livres:", error);
    return <PageLoadError title={`Ton année ${year}`} message="Impossible de charger ta rétrospective — réessaie." />;
  }

  if (objectivesResult.error || picksResult.error) {
    console.error("[annee] objectifs/distinctions:", objectivesResult.error ?? picksResult.error);
    return <PageLoadError title={`Ton année ${year}`} message="Impossible de charger ta rétrospective — réessaie." />;
  }

  // Rows → contrat camelCase du moteur (types dérivés des Rows générés).
  const books: YearReviewBookRecord[] = bookRows.map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category,
    publisher: row.publisher,
    seriesName: row.series_name,
    pageCount: row.page_count,
    coverUrl: row.cover_url,
    deletedAt: row.deleted_at,
    purchases: (row.purchases ?? []).map((purchase) => ({
      purchasedAt: purchase.purchased_at,
      deletedAt: purchase.deleted_at,
    })),
    readings: (row.readings ?? []).map((reading) => ({
      id: reading.id,
      status: reading.status,
      startedAt: reading.started_at,
      finishedAt: reading.finished_at,
      rating: reading.rating,
      deletedAt: reading.deleted_at,
      // La source de l'emprunt rattaché (#439) : le décompte médiathèque et le prêteur de l'année, pour moi seul.
      lender: attachedLenderOf(reading.loans),
    })),
    // `createdAt` en plus : la première trace de la possession borne le stock (#388).
    ownerships: (row.ownerships ?? []).map((ownership) => ({ ...ownershipFactOf(ownership), createdAt: ownership.created_at })),
  }));

  // En base un mois est un `date` au 1ᵉʳ — le moteur parle en `YYYY-MM`.
  const objectivesByMonth: Record<string, MonthlyObjective> = Object.fromEntries(
    (objectivesResult.data ?? []).map((row) => [
      row.month.slice(0, 7),
      Object.fromEntries(row.objective_targets.map((target) => [target.category, target.target_count])),
    ]),
  );

  // Le profil n'est pas indispensable (pseudo et mois d'arrivée ont un repli) :
  // son échec ne bloque pas la story, mais il se dit dans les logs.
  if (profileResult.error) console.error("[annee] profil:", profileResult.error);
  // L'œuvre de l'année illisible : la story se raconte sans elle, et l'élection
  // se ferme (on n'élirait pas par-dessus une élection qu'on ne voit pas).
  if (yearWorkResult.error) console.error("[annee] œuvre de l'année:", yearWorkResult.error);

  // Le mois d'arrivée se calcule côté client (fuseau de l'appareil) : le
  // serveur ne transmet que l'horodatage.
  const facts: Omit<YearReviewFacts, "arrivalMonth"> = {
    books,
    objectivesByMonth,
    picks: (picksResult.data ?? []).map((row) => ({
      month: row.month.slice(0, 7),
      kind: row.kind,
      readingId: row.reading_id,
    })),
    readingEvents: readingEvents ?? [],
    yearWork:
      yearWorkResult.error || yearWorkResult.data === null ? null : { readingId: yearWorkResult.data.reading_id, comment: yearWorkResult.data.comment },
  };

  // Seules les lignes du palmarès partent au client — jamais les agrégats
  // complets des amis. Pas d'écran pour une année pas encore écoulée, hors du
  // cercle, ou si aucun ami n'a rien à montrer.
  // Les bilans des amis illisibles (RPC en échec) : pas de palmarès plutôt
  // qu'un cercle affiché « pas de bilan » à tort (review #405).
  const palmares =
    circleView?.joined && !circleView.friendReportsFailed
      ? deriveYearPalmares(circleView.participants, year, palmaresClock.currentMonth, circleView.myManualReveals, {
          closingWindow: palmaresClock.closingWindow,
          revealCurrentMonth: palmaresClock.revealCurrentMonth,
        })
      : null;

  return (
    <YearReviewStory
      year={year}
      facts={facts}
      arrivedAt={profileResult.data?.created_at ?? null}
      cardName={cardNameOf(profileResult.data ?? null)}
      avatarUrl={profileResult.data?.avatar_url ?? null}
      returnHref={yearReviewReturnHref(parseYearReviewOrigin(depuis))}
      palmares={palmares !== null && hasCircleContent(palmares) ? palmares : null}
      canElectYearWork={!yearWorkResult.error}
    />
  );
}
