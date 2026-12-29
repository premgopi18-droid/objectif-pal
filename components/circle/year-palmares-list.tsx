import { ParticipantAvatar, RankBadge } from "@/components/circle/ranking-parts";
import { PALMARES_COPY as COPY } from "@/lib/circle/copy";
import type { YearPalmares, YearPalmaresRow } from "@/lib/circle/year-palmares";
import { formatPointsLabel } from "@/lib/scoring/report-text";

/**
 * Les lignes du palmarès de l'année (#372) — purement présentatives, UN rendu
 * pour la page du cercle et l'écran « cercle » de la story. Les états viennent
 * de `deriveYearPalmares` : classé · 🔒 à révéler · « — » / indisponible.
 */
export function YearPalmaresList({ palmares }: { palmares: YearPalmares }) {
  return (
    <ul className="flex flex-col gap-2" aria-label={COPY.title(palmares.year)}>
      {palmares.rows.map((row) => (
        <li
          key={row.participantId}
          className={`flex items-center gap-3 rounded-card border bg-card p-3 ${row.isMe ? "border-cyan/40" : "border-line"}`}
        >
          <RankBadge rank={row.rank} locked={row.state === "locked"} pending={row.state === "pending"} />
          <ParticipantAvatar displayName={row.displayName} avatarUrl={row.avatarUrl} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-bold text-ink">
              {row.displayName}
              {row.isMe && <span className="font-semibold text-ink3">{COPY.me}</span>}
              {row.pendingRevealMonth !== null && (
                <span role="img" aria-label={COPY.myLockBadge} title={COPY.myLockBadge}>
                  {" "}
                  🔒
                </span>
              )}
            </span>
            <span className="truncate text-xs text-ink3">{metaOf(row, palmares.year)}</span>
          </span>
          <span className="shrink-0 text-sm font-black text-ink">{scoreOf(row)}</span>
        </li>
      ))}
    </ul>
  );
}

function metaOf(row: YearPalmaresRow, year: string): string {
  switch (row.state) {
    case "ranked":
      return COPY.rankedMeta(row.readingCount ?? 0, row.topCategory, row.sinceMonth);
    case "locked":
      return COPY.lockedMeta(row.waitingMonth ?? `${year}-12`);
    case "pending":
      return COPY.pendingMeta(row.waitingMonth ?? `${year}-12`);
    case "unavailable":
      return COPY.unavailableMeta;
    case "none":
      return COPY.noneMeta(year);
  }
}

function scoreOf(row: YearPalmaresRow) {
  if (row.state === "ranked" && row.score !== null) return formatPointsLabel(row.score);
  const label =
    row.state === "locked"
      ? COPY.lockedScore
      : row.state === "pending"
        ? COPY.pendingScore
        : row.state === "unavailable"
          ? COPY.unavailableScore
          : "—";
  return <span className="font-semibold text-ink3">{label}</span>;
}
