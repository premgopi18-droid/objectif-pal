"use client";

import { ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import { useMemo, useOptimistic, useState } from "react";
import { ObjectiveSection } from "@/components/bilan/objective-section";
import { PicksSection } from "@/components/bilan/picks-section";
import { RevealSection } from "@/components/bilan/reveal-section";
import { ShareSheet } from "@/components/bilan/share-sheet";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toast } from "@/components/ui/toast";
import { useDeviceToday } from "@/components/year-review/use-device-today";
import { YearReviewAnnouncementCard } from "@/components/year-review/year-review-entry";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { ALL_PICK_KINDS, type PickKind } from "@/lib/books/pick-kinds";
import { addMonths, formatMonthFrench, localCurrentMonth } from "@/lib/dates";
import { applyObjectiveUpdate, findLatestObjectiveBefore } from "@/lib/goals/previous-objective";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import { formatPoints, reportToText, type PickLine } from "@/lib/scoring/report-text";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import type { BilanReadingFact } from "@/lib/scoring/closed-months";
import type { BookCategory, MonthlyObjective, PurchaseFact } from "@/lib/scoring/types";
import { yearReviewAnnouncement } from "@/lib/year-review/availability";
import { countResisted, firstResistMonth, type ResistWish } from "@/lib/wishlist/derive-resisted";
import { RESISTED_COPY, resistedLabel } from "@/lib/wishlist/resisted-copy";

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
  /** Le pseudo et la photo — la carte de partage en image (§4.15) les dessine. */
  displayName: string;
  avatarUrl: string | null;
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
  displayName,
  avatarUrl,
}: MonthlyReportViewProps) {
  const currentMonth = localCurrentMonth();
  const [month, setMonth] = useState(currentMonth);
  // Le jour de l'APPAREIL, attendu après l'hydratation (review #375) : au réveillon,
  // le serveur (UTC) et l'appareil ne sont pas dans la même année.
  const deviceToday = useDeviceToday();
  const [isShareSheetOpen, setIsShareSheetOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copyFallbackText, setCopyFallbackText] = useState<string | null>(null);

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
        .sort((left, right) => left.title.localeCompare(right.title)),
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

  async function shareReport() {
    const text = reportToText(report, pickLines, { resistedCount });
    // Le partage NATIF d'abord (#245) : la feuille iOS/Android — qui contient
    // déjà « Copier » parmi ses cibles — sur les plateformes réelles de la
    // PWA. « Pour l'antenne » était le vocabulaire du duo fondateur ; à 100
    // comptes, le bilan se partage.
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        return; // Partagé — ou copié via la feuille native, c'est son affaire.
      } catch (error) {
        // Refermer la feuille n'est PAS une erreur : silence total.
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Autre refus (permission, contexte) : on retombe sur la copie.
      }
    }
    // Le repli copie (desktop, ou partage refusé). Le presse-papiers peut
    // rejeter (permission, focus) : pour LE bouton du livrable, un échec muet
    // est interdit — le texte s'affiche alors dans une zone sélectionnable.
    try {
      await navigator.clipboard.writeText(text);
      setCopyFallbackText(null);
      setToastMessage("Bilan copié ✓");
    } catch {
      setCopyFallbackText(text);
    }
  }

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
          onClick={() => setMonth(addMonths(month, -1))}
          aria-label="Mois précédent"
          className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <h2 className="text-[17px] font-extrabold capitalize text-ink">{formatMonthFrench(month)}</h2>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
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
          displayName={displayName}
          avatarUrl={avatarUrl}
          onShareText={shareReport}
          onClose={() => setIsShareSheetOpen(false)}
          onToast={setToastMessage}
        />
      )}

      {copyFallbackText && (
        <div className="flex flex-col gap-1.5">
          <p role="alert" className="text-sm text-ink2">
            La copie automatique a été bloquée — sélectionne le texte ci-dessous :
          </p>
          <textarea
            readOnly
            value={copyFallbackText}
            rows={copyFallbackText.split("\n").length}
            onFocus={(event) => event.target.select()}
            className="rounded-xl border border-line bg-card2 p-3 font-mono text-sm text-ink"
          />
        </div>
      )}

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
