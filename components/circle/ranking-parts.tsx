import Image from "next/image";
import { toUpperText } from "@/lib/locale";

/**
 * Les briques d'une ligne de classement du cercle (§4.14) — partagées par les
 * bilans comparés du mois et le palmarès de l'année (#372).
 */

/**
 * Le rang : « 1 » en dégradé, « — » hors classement, « 🔒 » pas encore révélé
 * (#243), « ⏳ » mois en cours de clôture (review #405). `role="img"` : sans
 * rôle, un `aria-label` sur un `<span>` est ignoré par les lecteurs d'écran.
 */
export function RankBadge({ rank, locked = false, pending = false }: { rank: number | null; locked?: boolean; pending?: boolean }) {
  return (
    <span
      role="img"
      aria-label={
        locked ? "Pas encore révélé" : pending ? "En cours de clôture" : rank === null ? "hors classement" : rank === 1 ? "1er" : `${rank}e`
      }
      className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-black ${
        rank === 1 ? "bg-grad text-bg0" : "border border-line bg-card2 text-ink2"
      }`}
    >
      {locked ? "🔒" : pending ? "⏳" : (rank ?? "—")}
    </span>
  );
}

export function ParticipantAvatar({ displayName, avatarUrl }: { displayName: string; avatarUrl: string | null }) {
  if (avatarUrl !== null) {
    return (
      <Image src={avatarUrl} alt="" width={32} height={32} unoptimized className="size-8 shrink-0 rounded-full object-cover" />
    );
  }
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-grad text-sm font-black text-bg0">
      {toUpperText(displayName.charAt(0))}
    </span>
  );
}
