import "server-only";

import { splitCircleLinks } from "@/lib/circle/friendship";
import { parseStoredMonthlyReport } from "@/lib/circle/stored-report";
import type { PickKind } from "@/lib/books/pick-kinds";
import type { StoredMonthlyReport } from "@/lib/scoring/closed-months";
import type { Month } from "@/lib/scoring/types";
import { fetchAllRowsOrError } from "@/lib/supabase/pagination";
import type { createServerSupabaseClient } from "@/lib/supabase/server";
import { compareNames } from "@/lib/locale";

/**
 * Les bilans du cercle (specs §4.14, lot B) — la couche de lecture des
 * surfaces comparées. Mes lignes se lisent en direct (RLS own) ; celles des
 * amis passent par les DEUX fonctions `security definer` de la migration
 * (#229) : agrégats et distinctions des mois clos, jamais une lecture brute.
 *
 * Chaque jsonb passe par `parseStoredMonthlyReport` : une ligne illisible
 * (écrite par une vieille version) est écartée et COMPTÉE — l'UI dit « bilan
 * indisponible », jamais un chiffre inventé ni un crash.
 */

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

export type ParticipantPick = { kind: PickKind; readingId: string };

export type CircleParticipant = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  isMe: boolean;
  /** Mois clos (`YYYY-MM`) → ligne d'agrégat parsée. */
  reportsByMonth: Record<Month, StoredMonthlyReport>;
  /** Mois dont la ligne existe mais n'a pas pu être lue — affichés « indisponible ». */
  unreadableMonths: Month[];
  /**
   * Mois VERROUILLÉS (#243) : la ligne existe chez l'ami mais son bilan n'est
   * pas encore révélé — le serveur la sert avec `report` NULL (le teasing).
   * Trois états, trois rendus : plein / 🔒 verrouillé / illisible.
   */
  lockedMonths: Month[];
  /** Mois clos → distinctions (type + lecture ; le titre se résout via `finishedReadings`). */
  picksByMonth: Record<Month, ParticipantPick[]>;
};

export type CircleReportsView = {
  joined: boolean;
  /** Moi + mes amis acceptés, triés par pseudo (moi inclus dans le tri). */
  participants: CircleParticipant[];
  /** MES reveals manuels (`YYYY-MM`) — l'état de ce que le cercle voit de moi (#243). */
  myManualReveals: Month[];
  /**
   * MOI vu par le cercle (#252, le mode spectateur) : mes lignes telles que
   * les RPC les servent à mes amis — verrou du reveal compris. Jamais
   * fusionné avec mon participant direct : les surfaces existantes me
   * montrent TOUT (RLS), le spectateur montre LA VÉRITÉ SERVIE.
   */
  meAsCircleSees: CircleParticipant;
  /**
   * La lecture des bilans des amis a échoué (loggée) : leurs lignes manquent.
   * L'appelant le dit plutôt que d'afficher « pas de bilan » (review #405).
   */
  friendReportsFailed: boolean;
};

export async function getCircleReportsView(
  supabase: SessionSupabaseClient,
  userId: string,
  /**
   * `withPicks: false` : sans les distinctions — le palmarès de l'année (#372)
   * n'en a pas besoin, et la RPC paginée des picks est la plus lourde.
   */
  { withPicks = true }: { withPicks?: boolean } = {},
): Promise<CircleReportsView> {
  const noRows = Promise.resolve({ data: [], error: null });
  const [
    { data: myProfile },
    { data: links },
    { data: linkedProfiles },
    { data: myReports },
    { data: myPicks },
    { data: myReveals },
    { data: friendReports, error: friendReportsError },
    { data: friendPicks, error: friendPicksError },
  ] = await Promise.all([
    supabase.from("profiles").select("display_name, avatar_url, circle_joined_at").eq("id", userId).single(),
    supabase.from("friendships").select("user_low, user_high, requester_id, status"),
    supabase.rpc("get_circle_profiles"),
    supabase.from("monthly_reports").select("month, report"),
    withPicks ? supabase.from("monthly_picks").select("month, kind, reading_id") : noRows,
    supabase.from("monthly_reveals").select("month"),
    // Paginées (#377) : (amis + soi) × mois clos (× 3 distinctions pour les
    // picks) grandit sans fin — PostgREST tronquerait en silence à 1 000. Tri
    // sur la clé unique de chaque table pour des pages stables.
    fetchAllRowsOrError((from, to) =>
      supabase
        .rpc("get_circle_monthly_reports")
        .order("user_id", { ascending: true })
        .order("month", { ascending: true })
        .range(from, to),
    ),
    withPicks
      ? fetchAllRowsOrError((from, to) =>
          supabase
            .rpc("get_circle_monthly_picks")
            .order("user_id", { ascending: true })
            .order("month", { ascending: true })
            .order("kind", { ascending: true })
            .range(from, to),
        )
      : noRows,
  ]);
  if (friendReportsError) console.error("[circle] get_circle_monthly_reports:", friendReportsError.message);
  if (friendPicksError) console.error("[circle] get_circle_monthly_picks:", friendPicksError.message);

  const joined = myProfile?.circle_joined_at != null;
  const { friendIds } = splitCircleLinks(links ?? [], userId);
  const profileById = new Map((linkedProfiles ?? []).map((row) => [row.id, row]));

  const makeParticipant = (
    id: string,
    displayName: string,
    avatarUrl: string | null,
    isMe: boolean,
  ): CircleParticipant => ({
    id,
    displayName,
    avatarUrl,
    isMe,
    reportsByMonth: {},
    unreadableMonths: [],
    lockedMonths: [],
    picksByMonth: {},
  });

  const participants = new Map<string, CircleParticipant>();
  const addParticipant = (id: string, displayName: string, avatarUrl: string | null, isMe: boolean) => {
    participants.set(id, makeParticipant(id, displayName, avatarUrl, isMe));
  };

  addParticipant(userId, myProfile?.display_name ?? "moi", myProfile?.avatar_url ?? null, true);
  // Le spectateur (#252) — alimenté par les seules lignes RPC qui me visent.
  const meAsCircleSees = makeParticipant(userId, myProfile?.display_name ?? "moi", myProfile?.avatar_url ?? null, true);
  for (const friendId of friendIds) {
    const profile = profileById.get(friendId);
    // Filet (course avec une suppression de compte) : anonyme plutôt qu'absent.
    addParticipant(friendId, profile?.display_name ?? "lecteur", profile?.avatar_url ?? null, false);
  }

  const ingestReport = (participant: CircleParticipant | undefined, monthDate: string, rawReport: unknown) => {
    if (participant === undefined) return; // ligne d'un compte retiré entre deux requêtes
    const month = monthDate.slice(0, 7);
    const parsed = parseStoredMonthlyReport(rawReport);
    if (parsed === null) participant.unreadableMonths.push(month);
    else participant.reportsByMonth[month] = parsed;
  };
  for (const row of myReports ?? []) ingestReport(participants.get(userId), row.month, row.report);
  for (const row of friendReports ?? []) {
    // Depuis #252, les RPC me servent AUSSI mes propres lignes (le mode
    // spectateur) : elles vont au participant dédié, jamais au direct.
    const target = row.user_id === userId ? meAsCircleSees : participants.get(row.user_id);
    // Le verrou serveur (#243) : `report` NULL = mois pas encore révélé —
    // un ÉTAT à part entière, jamais confondu avec une ligne illisible.
    if (!row.revealed || row.report === null) {
      target?.lockedMonths.push(row.month.slice(0, 7));
      continue;
    }
    ingestReport(target, row.month, row.report);
  }

  const ingestPick = (participant: CircleParticipant | undefined, monthDate: string, kind: PickKind, readingId: string) => {
    if (participant === undefined) return;
    const month = monthDate.slice(0, 7);
    (participant.picksByMonth[month] ??= []).push({ kind, readingId });
  };
  // Mes picks incluent le mois COURANT — sans enjeu : l'UI n'affiche que les
  // mois portés par une ligne d'agrégat, et le mois courant n'en a jamais.
  for (const row of myPicks ?? []) ingestPick(participants.get(userId), row.month, row.kind, row.reading_id);
  for (const row of friendPicks ?? []) {
    const target = row.user_id === userId ? meAsCircleSees : participants.get(row.user_id);
    ingestPick(target, row.month, row.kind, row.reading_id);
  }

  return {
    joined,
    participants: [...participants.values()].sort((left, right) =>
      compareNames(left.displayName, right.displayName),
    ),
    myManualReveals: (myReveals ?? []).map((row) => row.month.slice(0, 7)),
    meAsCircleSees,
    friendReportsFailed: friendReportsError != null,
  };
}
