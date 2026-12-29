"use client";

import { ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import { useMemo, useOptimistic, useState } from "react";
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
import { openingBilanMonth } from "@/lib/bilan/routes";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { ALL_PICK_KINDS, type PickKind } from "@/lib/books/pick-kinds";
import { addMonths, formatMonthFrench } from "@/lib/dates";
import { applyObjectiveUpdate, findLatestObjectiveBefore } from "@/lib/goals/previous-objective";
import { useDeviceToday } from "@/lib/hooks/use-device-today";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { formatPoints, reportToText, type PickLine } from "@/lib/scoring/report-text";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { computeYearToDate } from "@/lib/scoring/year-to-date";
import type { BilanReadingFact } from "@/lib/scoring/closed-months";
import type { BookCategory, MonthlyObjective, PurchaseFact } from "@/lib/scoring/types";
import { yearReviewAnnouncement } from "@/lib/year-review/availability";
import { countResisted, firstResistMonth, type ResistWish } from "@/lib/wishlist/derive-resisted";
import { RESISTED_COPY, resistedLabel } from "@/lib/wishlist/resisted-copy";
import type { CardName } from "@/lib/profile/display-name";
import { compareText } from "@/lib/locale";

/**
 * La vue du bilan — le décompte par catégorie, les achats non lus, l'objectif
 * (§4.11), les distinctions (§4.4), le total, et le bouton copier : un texte
 * propre, lisible tel quel à l'antenne (specs §4.5). Consultable pour
 * n'importe quel mois passé.
 * Le texte copiable vit dans lib/scoring/report-text.ts (pur, testé).
 * Rhabillage refonte #71 : score en héros dégradé, détail au barème en lignes
 * (+vert/−rouge), CTA « Copier » dégradé + toast — tout aux tokens.
 */

/**
 * Une lecture du bilan : le fait du moteur + de quoi nommer une distinction —
 * c'est le MÊME contrat que la matérialisation des mois clos (#236 : les
 * métadonnées publiques du livre voyagent avec, pour la ligne d'agrégat).
 */
export type BilanReading = BilanReadingFact;

/** Une distinction telle que la page la charge (mois en `YYYY-MM`). */
export type MonthlyPickRecord = {
  month: string;
  kind: PickKind;
  readingId: string;
  comment: string | null;
};

type MonthlyReportViewProps = {
  readings: BilanReading[];
  purchases: PurchaseFact[];
  /** Les envies, tous mois (#384) — « J'ai résisté », hors barème. */
  wishes: ResistWish[];
  objectivesByMonth: Record<string, MonthlyObjective>;
  picks: MonthlyPickRecord[];
  /** Mes reveals manuels (`YYYY-MM`) — la section reveal du cercle (#243). */
  revealedMonths: string[];
  /** Entré au cercle ? Sans cercle, la section reveal n'a rien à raconter. */
  inCircle: boolean;
  /** Le pseudo (confirmé ou à confirmer, #403) et la photo — la carte de partage en image (§4.15) les dessine. */
  cardName: CardName;
  avatarUrl: string | null;
  /**
   * Le mois d'ouverture (`?mois=`, #372 — le raccourci « Révéler mon décembre »
   * du palmarès). `null`, ou un mois à venir, ouvre le mois courant.
   */
  initialMonth: string | null;
  /** Le jour du rendu serveur (`appToday()`, #408) — celui de la vue tant que l'appareil n'est pas connu. */
  renderedToday: string;
};

/** « × 3 pts », « × 0,5 pt », « × −1 pt » — le barème par unité, virgule française. */
function formatUnitPoints(value: number): string {
  const absolute = Math.abs(value);
  const text = String(absolute).replace(".", ",");
  const sign = value < 0 ? "−" : "";
  return `× ${sign}${text} ${absolute >= 2 ? "pts" : "pt"}`;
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

export function MonthlyReportView({
  readings,
  purchases,
  wishes,
  objectivesByMonth,
  picks,
  revealedMonths,
  inCircle,
  cardName,
  avatarUrl,
  initialMonth,
  renderedToday,
}: MonthlyReportViewProps) {
  // Le jour de l'APPAREIL, attendu après l'hydratation (review #375) : au réveillon,
  // le serveur (UTC) et l'appareil ne sont pas dans la même année.
  const deviceToday = useDeviceToday();
  // Le mois courant est celui de l'APPAREIL (#408) ; au rendu serveur et à
  // l'hydratation, celui du jour que la page a rendu — la même valeur des deux
  // côtés, plus de désaccord le 1ᵉʳ du mois.
  const currentMonth = (deviceToday ?? renderedToday).slice(0, 7);
  // Le mois AFFICHÉ se fixe UNE fois, quand l'appareil a parlé (review #409,
  // B1) : un appareil hors de Paris à la frontière s'ouvre sur SON mois, mais un
  // minuit franchi en pleine session ne fait plus sauter la vue (ni fermer la
  // feuille de partage, ni perdre un brouillon) — le mois qu'on regardait reste
  // affiché et devient, simplement, un mois clos. Ajustement pendant le rendu
  // (pas d'effet) : React rejoue le rendu avant de peindre.
  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  if (chosenMonth === null && deviceToday !== null) setChosenMonth(openingBilanMonth(initialMonth, currentMonth));
  const month = chosenMonth ?? openingBilanMonth(initialMonth, currentMonth);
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
  const report = useMemo(
    () => computeMonthlyReport(month, { readings, purchases, objective }),
    [month, readings, purchases, objective],
  );
  // « Ton année en direct » (#368) : sur le mois en cours seulement, et sur les
  // objectifs OPTIMISTES — la ligne bouge avec le score du mois, au même instant.
  const yearToDate = useMemo(
    () => (month === currentMonth ? computeYearToDate(currentMonth, { readings, purchases }, shownObjectives) : null),
    [month, currentMonth, readings, purchases, shownObjectives],
  );

  // Hors barème (#384) : à côté du bilan, jamais dedans — le moteur ne voit pas les envies.
  const resistedCount = useMemo(() => countResisted(wishes, purchases, month), [wishes, purchases, month]);
  // La section naît avec la première envie qui compte (review #395, N2) : ni avant, ni pour une liste importée seule.
  const resistSince = useMemo(() => firstResistMonth(wishes), [wishes]);

  const categoryLines = (Object.entries(report.finishedByCategory) as [BookCategory, number][]).filter(
    ([, count]) => count > 0,
  );

  // Les candidates aux distinctions : les lectures TERMINÉES du mois affiché.
  const finishedReadingsOfMonth = useMemo(
    () =>
      readings
        .filter((reading) => reading.finishedAt !== null && reading.finishedAt.slice(0, 7) === month)
        .map((reading) => ({ readingId: reading.readingId, title: reading.title }))
        .sort((left, right) => compareText(left.title, right.title)),
    [readings, month],
  );
  const monthPicks = useMemo(() => picks.filter((pick) => pick.month === month), [picks, month]);

  // Les distinctions du texte copiable, dans l'ordre éditorial. Une lecture
  // devenue introuvable (supprimée depuis) est passée sous silence dans le
  // texte — pas de « (lecture introuvable) » à l'antenne.
  const pickLines: PickLine[] = useMemo(
    () =>
      ALL_PICK_KINDS.flatMap((kind) => {
        const pick = monthPicks.find((candidate) => candidate.kind === kind);
        if (!pick) return [];
        const reading = readings.find((candidate) => candidate.readingId === pick.readingId);
        if (!reading) return [];
        return [{ kind, title: reading.title, comment: pick.comment }];
      }),
    [monthPicks, readings],
  );

  // Le partage NATIF d'abord (#245), repli copie puis zone sélectionnable —
  // le geste commun avec la rétrospective (`useShareText`, #371).
  const shareReport = () => shareText(reportToText(report, pickLines, { resistedCount }), "Bilan copié ✓");

  // La rétrospective s'annonce en tête du volet (#370, §4.19) : une ligne du
  // 15 au 31 décembre, la bannière tout janvier — seulement s'il y a des
  // lectures datées à raconter (`readings` = les terminées, tous mois).
  const announcement = useMemo(
    () => (deviceToday === null ? null : yearReviewAnnouncement(deviceToday, readings.map((reading) => reading.finishedAt))),
    [deviceToday, readings],
  );

  const unreadCount = report.unreadPurchaseCount;
  // « pt » sous 2, « pts » à partir de 2 — 0 et 1 restent singuliers en français.
  const heroUnit = Math.abs(report.total) >= 2 ? "pts" : "pt";

  return (
    <div className="mt-4 flex flex-col gap-5">
      {announcement !== null && <YearReviewAnnouncementCard announcement={announcement} />}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setChosenMonth(addMonths(month, -1))}
          aria-label="Mois précédent"
          className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <h2 className="text-[17px] font-extrabold capitalize text-ink">{formatMonthFrench(month)}</h2>
        <button
          type="button"
          onClick={() => setChosenMonth(addMonths(month, 1))}
          disabled={month >= currentMonth}
          aria-label="Mois suivant"
          className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-30 disabled:active:scale-100"
        >
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>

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
            label={`${unreadCount} achat${unreadCount > 1 ? "s" : ""} non lu${unreadCount > 1 ? "s" : ""}`}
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
        <RevealSection
          month={month}
          currentMonth={currentMonth}
          revealedMonths={revealedMonths}
          onDone={(message) => setToastMessage(message)}
        />
      )}

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </div>
  );
}
