import Image from "next/image";

/**
 * Les briques d'une ligne de classement du cercle (§4.14) — partagées par les
 * bilans comparés du mois et le palmarès de l'année (#372).
 */

/** Le rang : « 1 » en dégradé, « — » hors classement, « 🔒 » pas encore révélé (#243). */
export function RankBadge({ rank, locked = false }: { rank: number | null; locked?: boolean }) {
  return (
    <span
      aria-label={locked ? "Pas encore révélé" : rank === null ? "hors classement" : rank === 1 ? "1er" : `${rank}e`}
      className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-black ${
        rank === 1 ? "bg-grad text-bg0" : "border border-line bg-card2 text-ink2"
      }`}
    >
      {locked ? "🔒" : (rank ?? "—")}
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
      {displayName.charAt(0).toUpperCase()}
    </span>
  );
}
