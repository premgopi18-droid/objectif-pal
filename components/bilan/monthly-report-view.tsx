"use client";

import { ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { ObjectiveSection } from "@/components/bilan/objective-section";
import { PicksSection } from "@/components/bilan/picks-section";
import { RevealSection } from "@/components/bilan/reveal-section";
import { ShareSheet } from "@/components/bilan/share-sheet";
import { CopyFallback } from "@/components/share/copy-fallback";
import { useShareText } from "@/components/share/use-share-text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toast } from "@/components/ui/toast";
import { YearReviewAnnouncementCard } from "@/components/year-review/year-review-entry";
import { YEAR_TO_DATE_COPY } from "@/lib/bilan/copy";
import type { BilanMonthView } from "@/lib/bilan/month-view";
import { bilanMonthPinQuery, bilanMonthQuery } from "@/lib/bilan/routes";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { addMonths } from "@/lib/dates";
import { applyObjectiveUpdate, findLatestObjectiveBefore } from "@/lib/goals/previous-objective";
import { useDeviceToday } from "@/lib/hooks/use-device-today";
import { withObjective } from "@/lib/scoring/monthly-report";
import { formatPoints, pointsUnit, reportToText } from "@/lib/scoring/report-text";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { withCurrentMonthTotal } from "@/lib/scoring/year-to-date";
import type { BookCategory, MonthlyObjective } from "@/lib/scoring/types";
import { RESISTED_COPY, resistedLabel } from "@/lib/wishlist/resisted-copy";
import type { CardName } from "@/lib/profile/display-name";
import { formatMonth, formatNumber, pluralize } from "@/lib/locale";

/**
 * La vue du bilan — le décompte par catégorie, les achats non lus, l'objectif
 * (§4.11), les distinctions (§4.4), le total, et le bouton copier : un texte
 * propre, lisible tel quel à l'antenne (specs §4.5). Consultable pour
 * n'importe quel mois passé.
 * Le texte copiable vit dans lib/scoring/report-text.ts (pur, testé).
 * Le mois se calcule sur le SERVEUR (#333, item 11, `deriveBilanMonthView`) :
 * la vue ne reçoit que lui, et changer de mois est une navigation d'URL.
 * Rhabillage refonte #71 : score en héros dégradé, détail au barème en lignes
 * (+vert/−rouge), CTA « Copier » dégradé + toast — tout aux tokens.
 */

type MonthlyReportViewProps = {
  /** Le mois affiché, dérivé côté serveur au jour de la vue. */
  view: BilanMonthView;
  /** Les objectifs, tous mois (un par mois, léger) : l'objectif optimiste et les cibles à reprendre (#363). */
  objectivesByMonth: Record<string, MonthlyObjective>;
  /** Mes reveals manuels (`YYYY-MM`) — la section reveal du cercle (#243). */
  revealedMonths: string[];
  /** Entré au cercle ? Sans cercle, la section reveal n'a rien à raconter. */
  inCircle: boolean;
  /** Le pseudo (confirmé ou à confirmer, #403) et la photo — la carte de partage en image (§4.15) les dessine. */
  cardName: CardName;
  avatarUrl: string | null;
};

/** « × 3 pts », « × 0,5 pt », « × −1 pt » — le barème par unité, nombre et accord de la locale. */
function formatUnitPoints(value: number): string {
  const sign = value < 0 ? "−" : "";
  return `× ${sign}${formatNumber(Math.abs(value))} ${pointsUnit(value)}`;
}

/** Le libellé de section (design-specs §2 « Typographie ») : 12px 800 majuscule, `--ink3`. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2.5 text-xs font-extrabold uppercase tracking-[0.1em] text-ink3">{children}</h3>;
}

/**
 * Une ligne du détail au barème : libellé + sous-texte « × N pts », points à
 * droite en vert (+) / rouge (−), alignés `tabular-nums`. Les points viennent
 * TOUJOURS du moteur — jamais recopiés en dur (règle repo).
 */
function DetailRow({
  label,
  unit,
  points,
  isFirst,
}: {
  label: string;
  unit: string;
  points: number;
  isFirst?: boolean;
}) {
  const tone = points > 0 ? "text-green" : points < 0 ? "text-red" : "text-ink2";
  return (
    <div className={`flex items-baseline justify-between gap-3 py-2.5 text-[14.5px] ${isFirst ? "" : "border-t border-line"}`}>
      <span className="text-ink">
        {label}
        <span className="ml-1.5 text-[12.5px] text-ink3">{unit}</span>
      </span>
      <span className={`shrink-0 font-extrabold tabular-nums ${tone}`}>{formatPoints(points)}</span>
    </div>
  );
}

export function MonthlyReportView({ view, objectivesByMonth, revealedMonths, inCircle, cardName, avatarUrl }: MonthlyReportViewProps) {
  // Le mois courant est celui de l'APPAREIL (#408) : le serveur l'a reçu par
  // `?jour=` (`DeviceDaySync`).
  const { month, currentMonth } = view;
  const router = useRouter();
  const pathname = usePathname();
  // Le mois affiché s'ÉPINGLE dans l'URL dès que l'appareil et la vue sont
  // d'accord (#409, B1) — `replaceState`, sans aller-retour : le routeur le
  // suit (doc locale « linking-and-navigating », Native History API). Sans lui,
  // le premier rendu serveur après minuit (une revalidation après un geste,
  // écran allumé) servirait le nouveau mois et la vue sauterait. Contrepartie :
  // la page RECHARGÉE un autre mois rouvre le mois épinglé ; l'onglet du Bilan,
  // lui, mène toujours au mois courant.
  const deviceToday = useDeviceToday();
  useEffect(() => {
    const query = bilanMonthPinQuery(window.location.search, month, deviceToday, view.today);
    if (query !== null) window.history.replaceState(null, "", `${pathname}?${query}${window.location.hash}`);
  }, [month, deviceToday, view.today, pathname]);
  // Changer de mois est une navigation d'URL (#333, item 11) : le titre suit
  // AU TAP (`useOptimistic`, qui retombe sur le mois servi à la fin de la
  // transition) et le contenu s'atténue pendant l'aller-retour — le patron du
  // SegmentNav (#331, item 2).
  const [isMonthPending, startMonthTransition] = useTransition();
  const [shownMonth, setShownMonth] = useOptimistic(month);
  const goToMonth = (next: string) =>
    startMonthTransition(() => {
      setShownMonth(next);
      router.replace(`${pathname}?${bilanMonthQuery(window.location.search, next)}`, { scroll: false });
    });
  const [isShareSheetOpen, setIsShareSheetOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const { shareText, fallbackText: copyFallbackText } = useShareText(setToastMessage);

  // L'objectif posé au tap s'affiche AVANT la réponse serveur (#363 — optimisme
  // = règle, epic #330) : jauges, score et texte copiable suivent le même état.
  const [shownObjectives, applyOptimisticObjective] = useOptimistic(objectivesByMonth, applyObjectiveUpdate);
  const objective = shownObjectives[month] ?? null;
  // Les cibles à reprendre (#363) : le dernier objectif d'AVANT le mois courant.
  const previousObjective = useMemo(
    () => findLatestObjectiveBefore(shownObjectives, currentMonth),
    [shownObjectives, currentMonth],
  );
  // Le bilan servi, rejoué sous l'objectif OPTIMISTE — les lectures et le malus
  // n'en dépendent pas, le serveur les a comptés (`withObjective`).
  const report = useMemo(() => withObjective(view.report, objective), [view.report, objective]);
  // « Ton année en direct » (#368) : sur le mois en cours seulement, et sous le
  // score OPTIMISTE — la ligne bouge avec le score du mois, au même instant.
  const yearToDate = view.yearToDate === null ? null : withCurrentMonthTotal(view.yearToDate, report.total);
  // Hors barème (#384) ; la section naît avec la première envie qui compte (review #395, N2).
  const { resistedCount, resistSince, finishedReadings: finishedReadingsOfMonth, picks: monthPicks, pickLines, announcement } = view;

  const categoryLines = (Object.entries(report.finishedByCategory) as [BookCategory, number][]).filter(
    ([, count]) => count > 0,
  );

  // Le partage NATIF d'abord (#245), repli copie puis zone sélectionnable —
  // le geste commun avec la rétrospective (`useShareText`, #371).
  const shareReport = () => shareText(reportToText(report, pickLines, { resistedCount }), "Bilan copié ✓");

  const unreadCount = report.unreadPurchaseCount;
  const heroUnit = pointsUnit(report.total);
  // Le mois quitté s'atténue après 150 ms pendant la navigation (délai à
  // l'entrée seulement : une réponse rapide ne fait rien clignoter — review #335)
  // et devient INERTE : le titre annonce déjà le mois suivant, un partage ou un
  // objectif posé sur le mois quitté serait un contresens (review #421). Les
  // feuilles et le toast restent hors du voile.
  const monthContentClass = `flex flex-col gap-5 transition-opacity duration-200 ${isMonthPending ? "opacity-60 delay-150" : ""}`;

  return (
    <div className="mt-4 flex flex-col gap-5">
      {announcement !== null && <YearReviewAnnouncementCard announcement={announcement} />}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => goToMonth(addMonths(shownMonth, -1))}
          aria-label="Mois précédent"
          className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <h2 className="text-[17px] font-extrabold capitalize text-ink">{formatMonth(shownMonth)}</h2>
        <button
          type="button"
          onClick={() => goToMonth(addMonths(shownMonth, 1))}
          disabled={shownMonth >= currentMonth}
          aria-label="Mois suivant"
          className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-30 disabled:active:scale-100"
        >
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>

      <div aria-busy={isMonthPending || undefined} inert={isMonthPending} className={monthContentClass}>
        {/* Le score en héros (design-specs §5) : 52px 900 italique, dégradé signature. */}
        <Card className="py-6 text-center">
          <div className="bg-grad bg-clip-text text-[52px] font-black italic leading-none text-transparent">
            {formatPoints(report.total)} {heroUnit}
          </div>
          <div className="mt-2 text-xs font-bold uppercase tracking-[0.12em] text-ink3">Score du mois</div>
          {/* Pour moi seul (#368) : absente du texte copiable, de la carte image et du cercle. */}
          {yearToDate !== null && (
            <p className="mt-3 text-sm text-ink2">
              <span className="font-bold text-ink">{YEAR_TO_DATE_COPY.total(yearToDate)}</span>
              {" — "}
              {YEAR_TO_DATE_COPY.provisional(yearToDate)}
            </p>
          )}
        </Card>

        <div>
          <SectionLabel>Le détail</SectionLabel>
          <Card className="flex flex-col">
            {categoryLines.length === 0 && (
              <p className="py-1 text-sm text-ink2">Aucune lecture terminée ce mois-ci.</p>
            )}
            {categoryLines.map(([category, count], index) => (
              <DetailRow
                key={category}
                isFirst={index === 0}
                label={`${count} ${CATEGORY_LABELS[category]}`}
                unit={formatUnitPoints(SCORING_SCALE.pointsByCategory[category])}
                points={count * SCORING_SCALE.pointsByCategory[category]}
              />
            ))}
            <DetailRow
              isFirst={categoryLines.length === 0}
              label={pluralize(unreadCount, "achat non lu", "achats non lus")}
              unit={formatUnitPoints(SCORING_SCALE.unreadPurchasePenalty)}
              points={report.purchasePenalty}
            />
            {report.objective && (
              <DetailRow
                label={`Objectif ${
                  report.objective.achieved ? "atteint 🎯" : month === currentMonth ? "en cours" : "manqué"
                }`}
                unit=""
                points={report.objective.bonus}
              />
            )}
          </Card>
        </div>

        {/* « J'ai résisté » (#384, §4.22) — à partir du mois de la première envie qui compte. */}
        {resistSince !== null && month >= resistSince && (
          <div>
            <SectionLabel>{RESISTED_COPY.label}</SectionLabel>
            <Card className="flex flex-col gap-1">
              <p className="text-sm font-bold text-ink">
                {resistedCount > 0 ? resistedLabel(resistedCount, month === currentMonth) : RESISTED_COPY.none}
              </p>
              {resistedCount > 0 && <p className="text-xs text-ink3">{RESISTED_COPY.hint}</p>}
            </Card>
          </div>
        )}

        <ObjectiveSection
          // La clé remet l'éditeur à zéro quand on change de mois : le brouillon
          // d'un mois ne fuit pas sur l'autre.
          key={`objective-${month}`}
          month={month}
          isCurrentMonth={month === currentMonth}
          objective={objective}
          progress={report.objective}
          previousObjective={month === currentMonth ? previousObjective : null}
          onOptimisticObjective={(next) => applyOptimisticObjective({ month, objective: next })}
        />

        <PicksSection key={`picks-${month}`} month={month} finishedReadings={finishedReadingsOfMonth} picks={monthPicks} />

        {/* Le geste-livrable (design-specs §5) : CTA dégradé pleine largeur.
            Depuis §4.15 il ouvre la feuille Texte / Image — le texte d'antenne
            reste à deux taps, la carte en image arrive à côté. */}
        <Button variant="grad" block onClick={() => setIsShareSheetOpen(true)} className="mt-1">
          <Share2 aria-hidden className="size-5" />
          Partager mon bilan
        </Button>
      </div>

      {isShareSheetOpen && (
        <ShareSheet
          report={report}
          cardName={cardName}
          avatarUrl={avatarUrl}
          onShareText={shareReport}
          onClose={() => setIsShareSheetOpen(false)}
          onToast={setToastMessage}
        />
      )}

      <CopyFallback text={copyFallbackText} />

      {/* Le reveal au cercle (#243) — le geste qui SUIT la copie : on lit le
          bilan à l'antenne, puis on le révèle aux amis. Sur les mois CLOS
          seulement. La frontière mois clos/courant est celle de l'appareil ici
          (comme toute la vue) quand la RLS juge en UTC : à la frontière exacte
          du mois, l'insert peut être refusé — message doux, jamais générique. */}
      {inCircle && month < currentMonth && (
        <div aria-busy={isMonthPending || undefined} inert={isMonthPending} className={monthContentClass}>
          <RevealSection
            month={month}
            currentMonth={currentMonth}
            revealedMonths={revealedMonths}
            onDone={(message) => setToastMessage(message)}
          />
        </div>
      )}

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </div>
  );
}
