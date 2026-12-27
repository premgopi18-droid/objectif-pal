import Link from "next/link";
import type { ReviewYear, YearReviewAnnouncement } from "@/lib/year-review/availability";
import { YEAR_REVIEW_COPY as COPY } from "@/lib/year-review/copy";

/**
 * Les portes de la rétrospective (#370, specs §4.19) : la ligne d'annonce de
 * décembre et la bannière de janvier (volet Bilan), puis « Mes années » pour
 * toujours (volet Stats). Purement présentatiels — QUAND les montrer se décide
 * dans `lib/year-review/availability.ts`.
 */

export const yearReviewHref = (year: string) => `/bilan/annee/${year}`;

const FOCUS_CLASSES = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

export function YearReviewAnnouncementCard({ announcement }: { announcement: NonNullable<YearReviewAnnouncement> }) {
  if (announcement.kind === "teaser") {
    return (
      <p className="flex items-center gap-3 rounded-card border border-line bg-card px-4 py-3 text-sm text-ink2">
        <span aria-hidden className="text-xl">
          📼
        </span>
        {COPY.entry.teaser(announcement.year)}
      </p>
    );
  }
  return (
    <Link
      href={yearReviewHref(announcement.year)}
      aria-label={COPY.entry.openLabel(announcement.year)}
      className={`block rounded-card bg-grad p-[1.5px] shadow-grad transition active:scale-[0.98] ${FOCUS_CLASSES}`}
    >
      <span className="flex items-center gap-4 rounded-[calc(var(--radius-card)-1.5px)] bg-card px-4 py-3.5">
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-[0.1em] text-ink3">{COPY.entry.bannerKicker}</span>
          <span className="mt-0.5 block text-lg font-black text-ink">
            {COPY.entry.bannerTitle} <span className="bg-grad bg-clip-text text-transparent">{announcement.year}</span>
          </span>
          <span className="block text-sm text-ink2">{COPY.entry.bannerSub(announcement.finished)}</span>
        </span>
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-grad text-bg0">
          ▶
        </span>
      </span>
    </Link>
  );
}

export function YearReviewYears({ years }: { years: ReviewYear[] }) {
  return (
    <ul className="scrollbar-hide -mx-4 flex gap-2.5 overflow-x-auto px-4">
      {years.map(({ year, finished }) => (
        <li key={year} className="shrink-0">
          <Link
            href={yearReviewHref(year)}
            aria-label={COPY.entry.openLabel(year)}
            className={`flex items-center gap-3 rounded-card border border-line bg-card px-4 py-3 transition active:scale-[0.97] ${FOCUS_CLASSES}`}
          >
            <span className="text-xl font-black text-ink">{year}</span>
            <span className="text-xs text-ink2">{COPY.entry.yearChip(finished)}</span>
            <span aria-hidden className="text-sm text-cyan">
              ▶
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
