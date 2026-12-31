import type { ReactNode } from "react";
import { BookCover } from "@/components/book-cover";
import { YearPalmaresList } from "@/components/circle/year-palmares-list";
import { Stars } from "@/components/ui/stars";
import { ALL_CATEGORIES, CATEGORY_LABELS } from "@/lib/books/categories";
import { ALL_PICK_KINDS, PICK_KIND_MEDALS } from "@/lib/books/pick-kinds";
import { PALMARES_COPY } from "@/lib/circle/copy";
import type { YearPalmares } from "@/lib/circle/year-palmares";
import { formatMonthName, formatNumber } from "@/lib/locale";
import { formatPointsLabel } from "@/lib/scoring/report-text";
import type { BookCategory } from "@/lib/scoring/types";
import { MONTH_INITIALS, PICK_KIND_YEAR_LABELS, YEAR_REVIEW_COPY as COPY, formatSignedCount } from "@/lib/year-review/copy";
import {
  finishedSinceArrival as countFinishedSinceArrival,
  YEAR_WORK_PICK_KIND,
  type YearReviewData,
} from "@/lib/year-review/derive-year-review";

/**
 * Les écrans de la story (#370, maquette `docs/protos/proto-year-review.html`)
 * — purement présentatiels : les chiffres viennent de `deriveYearReview`, les
 * mots de `lib/year-review/copy.ts`. Un écran sans données ne s'empile pas.
 *
 * Story complète : couverture · volume · catégorie reine · les 12 mois · la
 * pile · le score · les mieux notés · les distinctions · la série · abandons ·
 * l'éditeur · le cercle (#372, au cercle seulement) · le récap.
 * « Tes débuts » : couverture · volume · pile · score · récap.
 */

/** Les teintes du halo de fond — des tokens, jamais une couleur en dur. */
type GlowTone = "magenta" | "violet" | "cyan" | "green" | "amber" | "red";

export type YearReviewSlide = { key: string; glow: readonly [GlowTone, GlowTone]; content: ReactNode };

/** Le halo d'un écran : deux taches de couleur aux coins opposés. */
export const glowBackground = ([first, second]: readonly [GlowTone, GlowTone]): string =>
  `radial-gradient(90% 55% at 10% 0%, color-mix(in srgb, var(--${first}) 32%, transparent), transparent 70%), ` +
  `radial-gradient(80% 50% at 100% 100%, color-mix(in srgb, var(--${second}) 26%, transparent), transparent 70%)`;

/** Combien de couvertures montrer avant « +N ». */
const TOP_RATED_COVERS = 3;

function Kicker({ children }: { children: ReactNode }) {
  return <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink3">{children}</p>;
}

function Big({ children, gradient = false, className = "" }: { children: ReactNode; gradient?: boolean; className?: string }) {
  return (
    <p
      className={`mt-2 text-6xl font-black leading-none tabular-nums ${gradient ? "bg-grad bg-clip-text text-transparent" : ""} ${className}`}
    >
      {children}
    </p>
  );
}

function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-xl font-bold text-ink">{children}</p>;
}

function Soft({ children }: { children: ReactNode }) {
  return <span className="font-semibold text-ink2">{children}</span>;
}

function Para({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-[15px] leading-relaxed text-ink2">{children}</p>;
}

/** L'encart d'honnêteté : ce que l'app ne sait pas, dit plutôt qu'inventé. */
function Honest({ title, children }: { title: string; children: ReactNode }) {
  return (
    <p className="mt-5 rounded-xl border border-line bg-card/70 px-3.5 py-3 text-[13px] leading-relaxed text-ink2">
      <b className="text-ink">{title}</b> {children}
    </p>
  );
}

function Pill({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={`rounded-full border px-3 py-1 text-xs font-bold ${accent ? "border-cyan/40 text-cyan" : "border-line text-ink2"}`}
    >
      {children}
    </span>
  );
}

/** Une barre horizontale, qui pousse depuis la gauche à l'apparition. */
function HorizontalBar({ label, value, ratio, highlight }: { label: string; value: string; ratio: number; highlight: boolean }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2.5 text-sm">
      <span className={`truncate font-bold ${highlight ? "text-ink" : "text-ink2"}`}>{label}</span>
      <span className="h-2.5 overflow-hidden rounded-full bg-card2">
        <span
          className={`block h-full origin-left animate-[bar-grow-x_700ms_ease-out] rounded-full ${highlight ? "bg-grad" : "bg-violet"}`}
          style={{ width: `${Math.max(ratio * 100, 4)}%` }}
        />
      </span>
      <span className="text-right font-black tabular-nums text-ink">{value}</span>
    </div>
  );
}

function DetailRow({ label, unit, points }: { label: string; unit?: string; points: number }) {
  const tone = points > 0 ? "text-green" : points < 0 ? "text-red" : "text-ink2";
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 last:border-b-0">
      <span className="text-[15px] font-semibold text-ink">
        {label} {unit !== undefined && <span className="text-ink3">{unit}</span>}
      </span>
      <span className={`font-black tabular-nums ${tone}`}>{formatPointsLabel(points)}</span>
    </div>
  );
}

/** La catégorie qui rapporte le plus de points — à égalité, l'ordre du barème. */
function topCategoryByPoints(points: Record<BookCategory, number>): BookCategory | null {
  let top: BookCategory | null = null;
  for (const category of ALL_CATEGORIES) {
    if (points[category] > 0 && (top === null || points[category] > points[top])) top = category;
  }
  return top;
}

const pileTone = (balance: number) => (balance < 0 ? "text-green" : balance > 0 ? "text-red" : "text-ink");

export function buildYearReviewSlides(
  data: YearReviewData,
  /**
   * `isLatestClosedYear` : « Tes débuts » ne promet la suite que pour la dernière année close.
   * `palmares` : le palmarès du cercle (#372), `null` quand l'écran n'a rien à montrer.
   * `yearWorkPicker` : l'élection de l'œuvre de l'année (#373), posée à la place de
   * la liste des coups de cœur — la story la fournit (état et gestes), l'écran la place.
   */
  {
    isLatestClosedYear,
    palmares = null,
    yearWorkPicker = null,
  }: { isLatestClosedYear: boolean; palmares?: YearPalmares | null; yearWorkPicker?: ReactNode },
): YearReviewSlide[] {
  const { year, volume, categories, score, pile } = data;
  const isFull = data.format === "full";
  const balance = pile.end - pile.start;
  // Les lectures d'après l'arrivée — le total compte aussi les rétrodatées.
  const finishedSinceArrival = countFinishedSinceArrival(data);
  const slides: YearReviewSlide[] = [];

  // 0 · La couverture.
  slides.push({
    key: "cover",
    glow: ["magenta", "cyan"],
    content: (
      <>
        <Kicker>{COPY.brand}</Kicker>
        <h2 className="mt-3 text-5xl font-black leading-[1.05] text-ink">
          {COPY.formatTitle[data.format]}
          <br />
          <span className="bg-grad bg-clip-text text-transparent">{year}</span>
        </h2>
        <Lead>
          <Soft>{isFull ? COPY.cover.leadFull : COPY.cover.leadDebut(data.activeMonthCount)}</Soft>
        </Lead>
        <div className="mt-5 flex flex-wrap gap-2">
          <Pill accent>{COPY.cover.since(data.arrivalMonth, data.arrivedAfterYear)}</Pill>
          <Pill>{COPY.cover.activeMonths(data.activeMonthCount)}</Pill>
        </div>
        <p className="mt-8 text-sm text-ink3">{COPY.tapHint}</p>
      </>
    ),
  });

  // 1 · Le volume et les pages.
  const pagesKnown = volume.finished - volume.withoutPageCount;
  slides.push({
    key: "volume",
    glow: ["violet", "green"],
    content: (
      <>
        <Kicker>{COPY.volume.kicker(year)}</Kicker>
        <Big gradient className="text-8xl">
          {formatNumber(volume.finished)}
        </Big>
        <Lead>
          {COPY.volume.unit(volume.finished)}{" "}
          {data.arrivalMonth !== null && finishedSinceArrival < volume.finished && (
            <Soft>{COPY.volume.sinceArrival(finishedSinceArrival, data.arrivalMonth)}</Soft>
          )}
        </Lead>
        {volume.pages > 0 && (
          <Lead>
            {COPY.volume.pages(volume.pages)}{" "}
            {volume.withoutPageCount > 0 && <Soft>{COPY.volume.pagesKnownOn(pagesKnown)}</Soft>}
          </Lead>
        )}
        {!isFull && (
          <div className="mt-4 flex flex-wrap gap-2">
            {ALL_CATEGORIES.filter((category) => categories.counts[category] > 0).map((category) => (
              <Pill key={category}>
                {CATEGORY_LABELS[category]} · {formatNumber(categories.counts[category])}
              </Pill>
            ))}
          </div>
        )}
        {volume.undatedFinished > 0 && (
          <Honest title={COPY.volume.undatedTitle}>{COPY.volume.undated(volume.undatedFinished, year)}</Honest>
        )}
      </>
    ),
  });

  // 2 · La catégorie reine (story complète).
  if (isFull && categories.top !== null) {
    const top = categories.top;
    const maxCount = top.count;
    const byPoints = topCategoryByPoints(categories.points);
    // Le même départage que la reine (le compte, puis les points) : à égalité,
    // la reine est en tête de liste, pas après sa rivale.
    const ranked = ALL_CATEGORIES.filter((category) => categories.counts[category] > 0).sort(
      (left, right) =>
        categories.counts[right] - categories.counts[left] || categories.points[right] - categories.points[left],
    );
    slides.push({
      key: "category",
      glow: ["magenta", "violet"],
      content: (
        <>
          <Kicker>{COPY.category.kicker}</Kicker>
          <Big gradient>{CATEGORY_LABELS[top.category]}</Big>
          <Lead>{COPY.category.share(top.count, volume.finished)}</Lead>
          <div className="mt-5 flex flex-col gap-2.5">
            {ranked.map((category) => (
              <HorizontalBar
                key={category}
                label={CATEGORY_LABELS[category]}
                value={formatNumber(categories.counts[category])}
                ratio={categories.counts[category] / maxCount}
                highlight={category === top.category}
              />
            ))}
          </div>
          {byPoints !== null && (
            <Para>
              {byPoints === top.category
                ? COPY.category.pointsToo(formatPointsLabel(top.points))
                : COPY.category.pointsOther(CATEGORY_LABELS[byPoints], formatPointsLabel(categories.points[byPoints]))}
            </Para>
          )}
        </>
      ),
    });
  }

  // 3 · Les douze mois et le record (story complète).
  if (isFull && data.bestMonthByFinished !== null) {
    const best = data.bestMonthByFinished;
    const maxFinished = best.finished;
    const hasRetro = data.months.some((point) => point.beforeArrival && point.finished > 0);
    slides.push({
      key: "months",
      glow: ["cyan", "violet"],
      content: (
        <>
          <Kicker>{COPY.months.kicker}</Kicker>
          <Big gradient className="capitalize">
            {formatMonthName(best.month)}
          </Big>
          <Lead>
            {COPY.months.lead(best.finished)} <Soft>{COPY.months.leadSoft}</Soft>
          </Lead>
          <ol aria-label={COPY.months.chartLabel(year)} className="mt-6 grid h-40 grid-cols-12 items-end gap-1.5">
            {data.months.map((point, index) => {
              const isBest = point.month === best.month;
              const retro = point.beforeArrival && point.finished > 0;
              return (
                <li key={point.month} className="flex h-full flex-col items-center gap-1">
                  <span className="sr-only">{COPY.months.monthBar(point.month, point.finished)}</span>
                  <span aria-hidden className={`h-4 text-[11px] font-black leading-4 tabular-nums ${isBest ? "text-cyan" : "text-ink2"}`}>
                    {point.finished > 0 ? formatNumber(point.finished) : ""}
                  </span>
                  {/* La barre vit dans SON conteneur : le % de hauteur se calcule sur
                      l'espace des barres seul, labels exclus — sinon le record
                      rétrécit et les mois forts s'écrasent à sa hauteur. */}
                  <span aria-hidden className="relative w-full flex-1">
                    <span
                      className={`absolute inset-x-0 bottom-0 origin-bottom animate-[bar-grow-y_700ms_ease-out] rounded-t ${
                        isBest ? "bg-cyan" : retro ? "border border-amber bg-[repeating-linear-gradient(135deg,var(--amber)_0_2px,transparent_2px_4px)]" : "bg-violet"
                      }`}
                      style={{ height: `${(point.finished / maxFinished) * 100}%` }}
                    />
                  </span>
                  <span aria-hidden className="h-4 text-[11px] font-bold leading-4 text-ink3">
                    {MONTH_INITIALS[index]}
                  </span>
                </li>
              );
            })}
          </ol>
          <div aria-hidden className="mt-3 flex flex-wrap gap-4 text-xs text-ink2">
            <span className="flex items-center gap-1.5">
              <i className="size-2.5 rounded-sm bg-cyan" />
              {COPY.months.legendBest}
            </span>
            {hasRetro && (
              <span className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-sm border border-amber bg-[repeating-linear-gradient(135deg,var(--amber)_0_2px,transparent_2px_4px)]" />
                {COPY.months.legendRetro}
              </span>
            )}
          </div>
          {hasRetro && (
            <Honest title={COPY.months.retroTitle(data.arrivalMonth, year)}>{COPY.months.retro(data.arrivedAfterYear)}</Honest>
          )}
        </>
      ),
    });
  }

  // 4 · Le voyage de la pile — jamais une « PAL au 1ᵉʳ janvier ». En story
  // complète, une pile qui n'a jamais rien porté (lecteur 100 % emprunts) ne
  // raconte rien et se masque ; « Tes débuts » le garde, il est de ses 5 écrans.
  const pileIsEmpty =
    pile.start === 0 && pile.entries === 0 && pile.exitsRead === 0 && pile.disposals === 0 && pile.undatedExits === 0;
  if (!isFull || !pileIsEmpty) slides.push({
    key: "pile",
    glow: [balance <= 0 ? "green" : "red", "violet"],
    content: (
      <>
        <Kicker>{COPY.pile.kicker}</Kicker>
        <p className="mt-3 text-2xl font-black text-ink">{COPY.pile.balance(balance)}</p>
        <div className="mt-6 flex items-center justify-between gap-3">
          <div className="text-center">
            <p className="text-5xl font-black tabular-nums text-ink">{formatNumber(pile.start)}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-[0.08em] text-ink3">{COPY.pile.start}</p>
          </div>
          <span aria-hidden className={`h-0.5 flex-1 rounded-full ${balance > 0 ? "bg-red" : "bg-green"}`} />
          <div className="text-center">
            <p className={`text-5xl font-black tabular-nums ${pileTone(balance)}`}>{formatNumber(pile.end)}</p>
            <p className="mt-1 text-xs font-bold uppercase tracking-[0.08em] text-ink3">{COPY.pile.end}</p>
          </div>
        </div>
        <dl className="mt-6 grid grid-cols-3 gap-2 text-center">
          {[
            { label: COPY.pile.entries, value: formatSignedCount(pile.entries), tone: pile.entries > 0 ? "text-red" : "text-ink2" },
            { label: COPY.pile.exitsRead, value: formatSignedCount(-pile.exitsRead), tone: pile.exitsRead > 0 ? "text-green" : "text-ink2" },
            { label: COPY.pile.disposals, value: formatSignedCount(-pile.disposals), tone: "text-ink2" },
          ].map((flow) => (
            // `dt` avant `dd` (ordre HTML), le chiffre remonte à l'affichage.
            <div key={flow.label} className="flex flex-col-reverse rounded-xl border border-line bg-card/70 px-2 py-2.5">
              <dt className="text-[11px] font-semibold text-ink3">{flow.label}</dt>
              <dd className={`text-2xl font-black tabular-nums ${flow.tone}`}>{flow.value}</dd>
            </div>
          ))}
        </dl>
        <Honest title={COPY.pile.honestTitle}>
          {COPY.pile.honest(year)}
          {pile.borrowedRead > 0 && <> {COPY.pile.borrowed(pile.borrowedRead, pile.borrowedFromLibrary)}</>}
        </Honest>
        {pile.topLender !== null && <Para>{COPY.pile.topLender(pile.topLender.name, pile.topLender.bookCount)}</Para>}
        {pile.undatedExits > 0 && <Para>{COPY.pile.undatedExits(pile.undatedExits)}</Para>}
      </>
    ),
  });

  // 5 · Le score — la somme des bilans mensuels, zéro règle nouvelle.
  slides.push({
    key: "score",
    glow: ["magenta", "cyan"],
    content: (
      <>
        <Kicker>{COPY.score.kicker(year)}</Kicker>
        <Big gradient>{formatPointsLabel(score.total)}</Big>
        <Lead>
          <Soft>{COPY.score.lead(data.activeMonthCount)}</Soft>
        </Lead>
        <div className="mt-5 rounded-xl border border-line bg-card/70 px-3.5">
          <DetailRow label={COPY.score.readings} unit={formatNumber(volume.finished)} points={score.readingPoints} />
          <DetailRow label={COPY.score.unread} unit={formatNumber(score.unreadPurchaseCount)} points={score.purchasePenalty} />
          {score.objectivesSet > 0 && (
            <DetailRow
              label={COPY.score.objectives}
              unit={COPY.score.objectivesCount(score.objectivesAchieved, score.objectivesSet)}
              points={score.objectiveBonus}
            />
          )}
        </div>
        {isFull && data.bestMonthByScore !== null && (
          <Para>{COPY.score.bestMonth(data.bestMonthByScore.month, formatPointsLabel(data.bestMonthByScore.score))}</Para>
        )}
      </>
    ),
  });

  // 6 · Les mieux notés — sans départage. Les notes ne sortent que dans MA story.
  if (isFull && data.topRated !== null) {
    const { rating, readings } = data.topRated;
    const shown = readings.slice(0, TOP_RATED_COVERS);
    const hidden = readings.length - shown.length;
    slides.push({
      key: "top-rated",
      glow: ["amber", "magenta"],
      content: (
        <>
          <Kicker>{COPY.topRated.kicker}</Kicker>
          <p className="mt-3 flex items-center gap-2 text-2xl font-black text-ink">
            {COPY.topRated.lead(readings.length)} <Stars rating={rating} className="text-xl" />
          </p>
          <ul className="mt-5 flex gap-3">
            {shown.map((reading) => (
              <li key={reading.readingId} className="flex w-24 flex-col gap-1.5">
                <BookCover coverUrl={reading.coverUrl} size="large" title={reading.title} />
                <span className="line-clamp-2 text-xs font-semibold text-ink">{reading.title}</span>
                <span className="text-[11px] capitalize text-ink3">{formatMonthName(reading.finishedAt.slice(0, 7))}</span>
              </li>
            ))}
            {hidden > 0 && (
              <li className="grid h-36 w-16 place-items-center rounded-md border border-line bg-card text-lg font-black text-ink2">
                {COPY.topRated.more(hidden)}
              </li>
            )}
          </ul>
          {readings.length > 1 && <Para>{COPY.topRated.noTieBreak}</Para>}
          <Honest title={COPY.topRated.privateTitle}>{COPY.topRated.private}</Honest>
        </>
      ),
    });
  }

  // 7 · Les distinctions — le récapitulatif des choix du mois, rien de calculé.
  if (isFull && data.picks.length > 0) {
    slides.push({
      key: "picks",
      glow: ["magenta", "green"],
      content: (
        <>
          <Kicker>{COPY.picks.kicker}</Kicker>
          <Lead>{COPY.picks.lead(data.picks.length)}</Lead>
          <div className="mt-4 flex flex-col gap-4">
            {ALL_PICK_KINDS.map((kind) => {
              const entries = data.picks.filter((pick) => pick.kind === kind);
              if (entries.length === 0) return null;
              return (
                <section key={kind}>
                  <h3 className="flex items-baseline justify-between text-sm font-black text-ink">
                    <span>
                      <span aria-hidden>{PICK_KIND_MEDALS[kind]}</span> {PICK_KIND_YEAR_LABELS[kind]}
                    </span>
                    <span className="text-xs font-semibold text-ink3">{COPY.picks.groupCount(entries.length)}</span>
                  </h3>
                  {kind === YEAR_WORK_PICK_KIND && yearWorkPicker !== null ? (
                    yearWorkPicker
                  ) : (
                    <ul className="mt-1.5 flex flex-col gap-1">
                      {entries.map((pick) => (
                        <li key={`${pick.month}-${kind}`} className="grid grid-cols-[5.5rem_1fr] gap-2 text-sm">
                          <span className="capitalize text-ink3">{formatMonthName(pick.month)}</span>
                          <span className="truncate font-semibold text-ink">{pick.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ),
    });
  }

  // 8 · La série qui a le plus avancé.
  if (isFull && data.series !== null) {
    slides.push({
      key: "series",
      glow: ["green", "magenta"],
      content: (
        <>
          <Kicker>{COPY.series.kicker}</Kicker>
          <Big gradient className="text-5xl leading-tight">
            {data.series.name}
          </Big>
          <Lead>{COPY.series.thisYear(data.series.readThisYear, year)}</Lead>
          <Para>{COPY.series.total(data.series.readTotal)}</Para>
        </>
      ),
    });
  }

  // 9 · Abandons et reprises.
  if (isFull && data.rhythm.abandons > 0) {
    slides.push({
      key: "rhythm",
      glow: ["violet", "cyan"],
      content: (
        <>
          <Kicker>{COPY.rhythm.kicker}</Kicker>
          <div className="mt-3 flex gap-8">
            <div>
              <Big className="text-ink2">{formatNumber(data.rhythm.abandons)}</Big>
              <Lead>
                <Soft>{COPY.rhythm.abandons(data.rhythm.abandons)}</Soft>
              </Lead>
            </div>
            <div>
              <Big className="text-cyan">{formatNumber(data.rhythm.resumptions)}</Big>
              <Lead>
                <Soft>{COPY.rhythm.resumptions(data.rhythm.resumptions)}</Soft>
              </Lead>
            </div>
          </div>
          <Para>{COPY.rhythm.lead}</Para>
          <p className="mt-2 text-xs text-ink3">{COPY.rhythm.note}</p>
        </>
      ),
    });
  }

  // 10 · L'éditeur de l'année.
  if (isFull && data.publisher !== null) {
    slides.push({
      key: "publisher",
      glow: ["cyan", "magenta"],
      content: (
        <>
          <Kicker>{COPY.publisher.kicker}</Kicker>
          <Big gradient className="text-5xl leading-tight">
            {data.publisher.name}
          </Big>
          <Lead>{COPY.publisher.share(data.publisher.count, volume.finished)}</Lead>
        </>
      ),
    });
  }

  // 11 · Le cercle (#372) — le palmarès de la page du cercle, tel quel. Absent
  // de « Tes débuts » et hors du cercle (le serveur le passe alors à `null`).
  if (isFull && palmares !== null) {
    slides.push({
      key: "circle",
      glow: ["magenta", "cyan"],
      content: (
        <>
          <Kicker>{PALMARES_COPY.story.kicker(year)}</Kicker>
          <Lead>{palmares.isFilling ? PALMARES_COPY.story.leadFilling : PALMARES_COPY.story.leadComplete}</Lead>
          <div className="mt-5">
            <YearPalmaresList palmares={palmares} />
          </div>
          <p className="mt-4 text-xs leading-relaxed text-ink3">
            {PALMARES_COPY.story.note(palmares.isComplete ? null : palmares.autoRevealMonth)}
          </p>
        </>
      ),
    });
  }

  // 12 · Le récap — le seul écran avec des boutons (posés par le lecteur).
  const recapTiles: { label: string; value: ReactNode }[] = [
    { label: COPY.recap.readings, value: formatNumber(volume.finished) },
    ...(volume.pages > 0 ? [{ label: COPY.recap.pages, value: formatNumber(volume.pages) }] : []),
    ...(isFull && categories.top !== null ? [{ label: COPY.recap.category, value: CATEGORY_LABELS[categories.top.category] }] : []),
    ...(isFull && data.bestMonthByFinished !== null
      ? [{ label: COPY.recap.bestMonth, value: <span className="capitalize">{formatMonthName(data.bestMonthByFinished.month)}</span> }]
      : []),
    { label: COPY.recap.pile, value: <span className={pileTone(balance)}>{formatSignedCount(balance)}</span> },
    isFull
      ? { label: COPY.recap.picks, value: formatNumber(data.picks.length) }
      : { label: COPY.recap.activeMonths, value: formatNumber(data.activeMonthCount) },
  ];
  slides.push({
    key: "recap",
    glow: ["magenta", "green"],
    content: (
      <>
        <Kicker>{COPY.recap.kicker(year)}</Kicker>
        <Big gradient>{formatPointsLabel(score.total)}</Big>
        <dl className="mt-6 grid grid-cols-2 gap-2.5">
          {recapTiles.map((tile) => (
            <div key={tile.label} className="rounded-xl border border-line bg-card/70 px-3.5 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink3">{tile.label}</dt>
              <dd className="mt-0.5 text-xl font-black tabular-nums text-ink">{tile.value}</dd>
            </div>
          ))}
        </dl>
        {!isFull && isLatestClosedYear && <Para>{COPY.recap.debutNext(year)}</Para>}
      </>
    ),
  });

  return slides;
}
