"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localCurrentMonth } from "@/lib/dates";
import { YEAR_REVIEW_COPY as COPY } from "@/lib/year-review/copy";
import { deriveYearReview, type YearReviewData, type YearReviewFacts } from "@/lib/year-review/derive-year-review";
import { buildYearReviewSlides, glowBackground } from "./year-review-slides";

/**
 * La rétrospective plein écran (#370, specs §4.19). Le calcul se fait ICI,
 * côté client : « l'année est close » se juge au mois de l'APPAREIL (comme
 * les Stats), et la fonction pure ne coûte qu'une passe sur les livres.
 *
 * Un calque fixé au-dessus de la barre d'onglets (z-40 > z-10 de la nav) :
 * la route reste sous `(app)`, la story la recouvre — pas de groupe de routes
 * dédié pour un seul écran.
 */
const BILAN_HREF = "/bilan";

const LINK_CLASSES =
  "inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-3 text-[15px] font-bold transition active:scale-[0.97] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

const FOCUS_BUTTON_CLASSES = "rounded-lg bg-card2 px-3 py-2 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-cyan";

export function YearReviewStory({ year, facts, displayName }: { year: string; facts: YearReviewFacts; displayName: string }) {
  const currentMonth = localCurrentMonth();
  const review = useMemo(() => deriveYearReview(year, currentMonth, facts), [year, currentMonth, facts]);

  if (review.kind !== "ready") {
    return (
      <div className="fixed inset-0 z-40 overflow-y-auto bg-bg0" style={{ backgroundImage: glowBackground(["violet", "cyan"]) }}>
        <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 px-6 py-12">
          <p aria-hidden className="text-4xl">
            {review.kind === "not-yet" ? "📼" : "🌱"}
          </p>
          <h1 className="text-3xl font-black text-ink">
            {review.kind === "not-yet" ? COPY.rendezVous.notYetTitle(year) : COPY.rendezVous.emptyTitle(year)}
          </h1>
          <p className="text-[15px] leading-relaxed text-ink2">
            {review.kind === "not-yet" ? COPY.rendezVous.notYet(year) : COPY.rendezVous.empty(year)}
          </p>
          <Link href={BILAN_HREF} className={`${LINK_CLASSES} mt-2 bg-grad text-bg0 shadow-grad`}>
            {COPY.rendezVous.back}
          </Link>
        </div>
      </div>
    );
  }

  return <StoryPlayer data={review} displayName={displayName} />;
}

function StoryPlayer({ data, displayName }: { data: YearReviewData; displayName: string }) {
  const router = useRouter();
  const slides = useMemo(() => buildYearReviewSlides(data), [data]);
  const [index, setIndex] = useState(0);
  const regionRef = useRef<HTMLDivElement>(null);
  const isLast = index === slides.length - 1;
  const slide = slides[index];

  const go = useCallback(
    (offset: number) => setIndex((current) => Math.max(0, Math.min(slides.length - 1, current + offset))),
    [slides.length],
  );

  // Un tap sur le contenu : le tiers gauche recule, le reste avance — sauf sur
  // un lien ou un bouton, qui garde son geste à lui.
  const onTap = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("a, button")) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    go(event.clientX - bounds.left < bounds.width / 3 ? -1 : 1);
  };

  // Le clavier, sur toute la fenêtre : la story est modale. Le focus part sur
  // le calque à l'ouverture pour que les flèches marchent sans clic préalable.
  useEffect(() => {
    regionRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        go(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(-1);
      } else if (event.key === "Escape") {
        router.push(BILAN_HREF);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [go, router]);

  return (
    <div
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-roledescription="story"
      aria-label={COPY.storyLabel(data.year)}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-bg0 outline-none"
      style={{ backgroundImage: glowBackground(slide.glow) }}
    >
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col pt-[max(env(safe-area-inset-top),0.75rem)]">
        {/* La progression : un trait par écran. */}
        <div aria-hidden className="flex gap-1 px-4">
          {slides.map((candidate, position) => (
            <span
              key={candidate.key}
              className={`h-1 flex-1 rounded-full ${position < index ? "bg-ink" : position === index ? "bg-grad" : "bg-ink/20"}`}
            />
          ))}
        </div>

        <header className="relative z-20 flex items-center gap-3 px-4 pt-3">
          <span aria-hidden className="grid size-9 place-items-center rounded-full bg-grad text-sm font-black text-bg0">
            {displayName.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-bold text-ink">{displayName}</span>
            <span className="block text-xs text-ink3">
              {COPY.formatTitle[data.format]} {data.year}
            </span>
          </span>
          <span className="text-xs font-bold tabular-nums text-ink3">{COPY.progress(index, slides.length)}</span>
          <Link
            href={BILAN_HREF}
            aria-label={COPY.close}
            className="grid size-11 place-items-center rounded-full text-xl text-ink2 transition hover:text-ink focus-visible:outline-2 focus-visible:outline-cyan"
          >
            ✕
          </Link>
        </header>

        {/* Le clavier et les lecteurs d'écran ont leurs vrais boutons (visibles au focus). */}
        <div className="relative z-20 flex justify-between px-4">
          <button type="button" onClick={() => go(-1)} disabled={index === 0} className={`sr-only focus:not-sr-only ${FOCUS_BUTTON_CLASSES}`}>
            {COPY.previous}
          </button>
          <button type="button" onClick={() => go(1)} disabled={isLast} className={`sr-only focus:not-sr-only ${FOCUS_BUTTON_CLASSES}`}>
            {COPY.next}
          </button>
        </div>

        {/* La zone de tap EST le contenu (il défile si l'écran est petit) : le
            tiers gauche recule, le reste avance ; ses propres liens et boutons
            gardent leur tap. `key` rejoue l'entrée à chaque écran ; `my-auto`
            centre sans rogner le haut d'un contenu qui déborde. */}
        <div aria-live="polite" onClick={onTap} className="relative z-10 flex flex-1 cursor-pointer flex-col overflow-y-auto px-6 pb-8 pt-4">
          <div key={slide.key} className="my-auto animate-[slide-in_350ms_ease-out]">
            {slide.content}
            {isLast && (
              <div className="mt-7 flex flex-col gap-2.5">
                <button type="button" onClick={() => setIndex(0)} className={`${LINK_CLASSES} border border-line bg-card2 text-ink`}>
                  {COPY.recap.restart}
                </button>
                <Link href={BILAN_HREF} className={`${LINK_CLASSES} bg-grad text-bg0 shadow-grad`}>
                  {COPY.recap.back}
                </Link>
              </div>
            )}
          </div>
        </div>

        {index === 0 && (
          <div aria-hidden className="pointer-events-none flex justify-between px-6 pb-[max(env(safe-area-inset-bottom),1rem)] text-xs font-bold text-ink3">
            <span>{COPY.tapBack}</span>
            <span>{COPY.tapNext}</span>
          </div>
        )}
      </div>
    </div>
  );
}
