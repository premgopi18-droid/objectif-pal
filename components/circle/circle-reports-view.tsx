"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MonthReportCard } from "@/components/circle/month-report-card";
import { ParticipantAvatar, RankBadge } from "@/components/circle/ranking-parts";
import { YearPalmaresList } from "@/components/circle/year-palmares-list";
import { Card } from "@/components/ui/card";
import { PALMARES_COPY } from "@/lib/circle/copy";
import { circleMonths, rankParticipants, yearTotal, type RankedEntry } from "@/lib/circle/ranking";
import type { CircleParticipant } from "@/lib/circle/report-queries";
import { isRevealedToCircle, isYearFullyRevealed } from "@/lib/circle/reveal";
import { deriveYearPalmares, isShowingRow, type YearPalmares } from "@/lib/circle/year-palmares";
import { bilanMonthHref } from "@/lib/bilan/routes";
import { formatMonthFrench } from "@/lib/dates";
import type { Month } from "@/lib/scoring/types";
import { formatPointsLabel } from "@/lib/scoring/report-text";

/**
 * Les bilans comparés du cercle (§4.14, lot B) — moi + mes amis, mois clos
 * par mois clos, et le cumul de l'année civile — devenu, pour l'année ÉCOULÉE
 * (janvier et février), le palmarès de l'année (#372). Deux règles de spec rendues
 * ici : ex-aequo = même rang, et « — » hors rang quand un membre n'a pas de
 * ligne pour la période (jamais un zéro inventé). Tout est dérivé des props
 * serveur — aucune requête côté client.
 */

const SECTION_LABEL = "text-xs font-extrabold uppercase tracking-[0.1em] text-ink3";

type CircleReportsViewProps = {
  participants: CircleParticipant[];
  /**
   * Les années de cumul — `YYYY`, la plus récente d'abord, celles des deux derniers mois clos
   * (`cumulativeYearsOf`, #366 : janvier → l'année écoulée ; février → l'année nouvelle ET l'année
   * écoulée, complète), calculées côté serveur (UTC, même convention que la synchro).
   */
  cumulativeYears: string[];
  /** Le mois courant (`YYYY-MM`, UTC) — l'état de MON reveal (#243). */
  currentMonth: Month;
  /** Mes reveals manuels — le badge 🔒 sur ma propre ligne (#243). */
  myManualReveals: string[];
  /**
   * La nuit du 1ᵉʳ, avant le job des agrégats (`isInMonthClosingWindow`, review #405) : le dernier
   * mois clos peut encore manquer de lignes — le palmarès ne classe pas sur un mois de moins.
   */
  closingWindow: boolean;
};

export function CircleReportsView({
  participants,
  cumulativeYears,
  currentMonth,
  myManualReveals,
  closingWindow,
}: CircleReportsViewProps) {
  // Les mois verrouillés (#243) participent à la navigation : un mois où tout
  // le cercle attend son émission existe quand même.
  const months = useMemo(
    () =>
      circleMonths(
        participants.map((participant) => [
          ...Object.keys(participant.reportsByMonth),
          ...participant.lockedMonths,
        ]),
      ),
    [participants],
  );
  const [monthIndex, setMonthIndex] = useState(0); // 0 = le plus récent
  const [openParticipantId, setOpenParticipantId] = useState<string | null>(null);
  // Clamp : si la liste des mois rétrécit entre deux revalidations, l'index
  // retombe sur un mois existant plutôt que sur un trou.
  const selectedMonth = months[Math.min(monthIndex, months.length - 1)] ?? null;

  // Trois groupes, dans l'ordre d'affichage décidé (#243) : les révélés
  // classés, puis les « 🔒 à révéler », puis les « — »/« indisponible ».
  // L'ordre d'entrée (par pseudo) départage les ex-aequo, déterministe.
  const monthRanking = useMemo(() => {
    if (selectedMonth === null) return { scored: [] as RankedEntry[], locked: [] as string[], rest: [] as RankedEntry[] };
    const entries = participants
      .filter((participant) => !participant.lockedMonths.includes(selectedMonth))
      .map((participant) => ({
        participantId: participant.id,
        score: participant.reportsByMonth[selectedMonth]?.report.total ?? null,
      }));
    const ranked = rankParticipants(entries);
    return {
      scored: ranked.filter((entry) => entry.rank !== null),
      locked: participants.filter((p) => p.lockedMonths.includes(selectedMonth)).map((p) => p.id),
      rest: ranked.filter((entry) => entry.rank === null),
    };
  }, [participants, selectedMonth]);

  // Deux sections possibles par année de cumul (#372) : l'année écoulée devient
  // le PALMARÈS (🔒 hors classement, jamais un total sur onze mois) ; l'année en
  // cours garde le cumul simple. « Écoulée » = antérieure au mois courant (UTC).
  const currentYear = currentMonth.slice(0, 4);
  const yearSections = useMemo(
    () =>
      cumulativeYears
        .map((year): YearSection =>
          year < currentYear
            ? {
                kind: "palmares",
                year,
                palmares: deriveYearPalmares(participants, year, currentMonth, myManualReveals, { closingWindow }),
              }
            : { kind: "cumulative", year, ranking: rankParticipants(
            participants.map((participant) => ({
              participantId: participant.id,
              score: yearTotal(
                Object.values(participant.reportsByMonth).map(({ report }) => ({
                  month: report.month,
                  total: report.total,
                })),
                year,
              ),
            })),
          ) },
        )
        // La première section reste toujours (comportement d'avant #366) ; une section
        // d'appoint où personne n'a joué l'année ne serait que des « — » (review #367).
        .filter(
          (section, index) =>
            index === 0 ||
            (section.kind === "palmares"
              ? section.palmares.rows.some(isShowingRow)
              : section.ranking.some((entry) => entry.score !== null)),
        ),
    [participants, cumulativeYears, currentYear, currentMonth, myManualReveals, closingWindow],
  );

  const participantById = useMemo(
    () => new Map(participants.map((participant) => [participant.id, participant])),
    [participants],
  );

  const renderRankedRow = (entry: RankedEntry) => {
    const participant = participantById.get(entry.participantId);
    if (participant === undefined) return null;
    const stored = selectedMonth !== null ? participant.reportsByMonth[selectedMonth] : undefined;
    const isUnreadable =
      selectedMonth !== null && stored === undefined && participant.unreadableMonths.includes(selectedMonth);
    const isOpen = openParticipantId === participant.id;
    // Ma ligne me montre MES chiffres — le badge 🔒 dit ce que le cercle,
    // lui, ne voit pas encore (#243).
    const isMyLockedMonth =
      participant.isMe &&
      selectedMonth !== null &&
      !isRevealedToCircle(selectedMonth, myManualReveals, currentMonth);
    return (
      <Card key={participant.id} className="p-0">
        <button
          type="button"
          onClick={() => setOpenParticipantId(isOpen ? null : participant.id)}
          disabled={stored === undefined}
          aria-expanded={isOpen}
          className="flex w-full items-center gap-3 rounded-card p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:cursor-default"
        >
          <RankBadge rank={entry.rank} />
          <ParticipantAvatar displayName={participant.displayName} avatarUrl={participant.avatarUrl} />
          <span className="min-w-0 flex-1 truncate text-sm font-bold">
            {participant.displayName}
            {participant.isMe && <span className="font-semibold text-ink3"> (moi)</span>}
            {isMyLockedMonth && (
              <span role="img" aria-label="Pas encore révélé au cercle" title="Pas encore révélé au cercle">
                {" "}
                🔒
              </span>
            )}
          </span>
          <span className="shrink-0 text-sm font-black">
            {stored !== undefined ? (
              formatPointsLabel(stored.report.total)
            ) : (
              <span className="text-ink3">{isUnreadable ? "indisponible" : "—"}</span>
            )}
          </span>
          {stored !== undefined && (
            <ChevronDown
              aria-hidden
              className={`size-4 shrink-0 text-ink3 transition-transform ${isOpen ? "rotate-180" : ""}`}
            />
          )}
        </button>
        {isOpen && stored !== undefined && selectedMonth !== null && (
          <div className="border-t border-line p-3">
            <MonthReportCard
              stored={stored}
              picks={participant.picksByMonth[selectedMonth] ?? []}
              ownerDisplayName={participant.displayName}
            />
          </div>
        )}
      </Card>
    );
  };

  if (months.length === 0) {
    return (
      <Card>
        <p className="text-sm text-ink2">
          Aucun mois clos dans le cercle pour l&apos;instant — les bilans comparés commencent au premier mois
          terminé. Le mois en cours, lui, reste secret jusqu&apos;au bilan.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        {/* La navigation de mois — même geste qu'au Bilan. */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setMonthIndex((index) => Math.min(index + 1, months.length - 1));
              setOpenParticipantId(null);
            }}
            disabled={monthIndex >= months.length - 1}
            aria-label="Mois précédent"
            className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-30 disabled:active:scale-100"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <h2 className="text-[17px] font-extrabold capitalize text-ink">
            {selectedMonth !== null && formatMonthFrench(selectedMonth)}
          </h2>
          <button
            type="button"
            onClick={() => {
              setMonthIndex((index) => Math.max(index - 1, 0));
              setOpenParticipantId(null);
            }}
            disabled={monthIndex === 0}
            aria-label="Mois suivant"
            className="grid size-11 place-items-center rounded-xl border border-line bg-card text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-30 disabled:active:scale-100"
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
        </div>

        {/* Trois blocs, l'ordre décidé (#243) : classés → 🔒 à révéler → sans bilan. */}
        <div className="flex flex-col gap-2">
          {monthRanking.scored.map(renderRankedRow)}
          {monthRanking.locked.map((lockedId) => {
            const lockedParticipant = participantById.get(lockedId);
            if (lockedParticipant === undefined) return null;
            return <LockedRow key={lockedId} participant={lockedParticipant} />;
          })}
          {monthRanking.rest.map(renderRankedRow)}
        </div>
        <p className="text-xs text-ink3">
          « 🔒 à révéler » : le bilan existe, son propriétaire ne l&apos;a pas encore révélé (bascule automatique
          le 1ᵉʳ du mois qui suit sa clôture). « — » : pas de bilan ce mois-là. Les deux restent hors classement.
        </p>
      </section>

      {yearSections.map((section) =>
        section.kind === "palmares" ? (
          <PalmaresSection key={section.year} palmares={section.palmares} />
        ) : (
        <section key={section.year} className="flex flex-col gap-3">
          <h2 className={SECTION_LABEL}>Cumul {section.year}</h2>
          <Card className="flex flex-col gap-2 p-3">
            {section.ranking.map((entry) => {
              const participant = participantById.get(entry.participantId);
              if (participant === undefined) return null;
              return (
                <div key={participant.id} className="flex items-center gap-3">
                  <RankBadge rank={entry.rank} />
                  <ParticipantAvatar displayName={participant.displayName} avatarUrl={participant.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">
                    {participant.displayName}
                    {participant.isMe && <span className="font-semibold text-ink3"> (moi)</span>}
                  </span>
                  <span className="shrink-0 text-sm font-black">
                    {entry.score !== null ? formatPointsLabel(entry.score) : <span className="text-ink3">—</span>}
                  </span>
                </div>
              );
            })}
          </Card>
          {/* L'année dont décembre s'est auto-révélé chez tout le cercle (#243) : complète
              — pas figée, une édition rétroactive peut encore la recalculer. La condition
              vient de la règle de reveal elle-même, pas de la position de la section. */}
          {isYearFullyRevealed(section.year, currentMonth) && (
            <p className="text-xs text-ink3">{PALMARES_COPY.complete(section.year)}</p>
          )}
        </section>
        ),
      )}
    </div>
  );
}

type YearSection =
  | { kind: "palmares"; year: string; palmares: YearPalmares }
  | { kind: "cumulative"; year: string; ranking: RankedEntry[] };

/**
 * Le palmarès de l'année écoulée (#372) — même place que le cumul qu'il
 * remplace. Ma ligne garde mes chiffres ; tant que le cercle ne voit pas mon
 * dernier mois, un encart mène droit au geste de reveal du Bilan.
 */
function PalmaresSection({ palmares }: { palmares: YearPalmares }) {
  const pendingMonth = palmares.rows.find((row) => row.isMe)?.pendingRevealMonth ?? null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className={SECTION_LABEL}>{PALMARES_COPY.title(palmares.year)}</h2>
      <YearPalmaresList palmares={palmares} />
      {pendingMonth !== null && (
        <Card className="flex flex-col gap-2.5 p-3 text-sm text-ink2">
          <p>
            <b className="text-ink">{PALMARES_COPY.myPending.title(pendingMonth)}</b> {PALMARES_COPY.myPending.body}
          </p>
          <Link
            href={bilanMonthHref(pendingMonth, { toReveal: true })}
            className="self-start rounded-xl border border-line px-3 py-2 text-sm font-bold text-cyan transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          >
            {PALMARES_COPY.myPending.action(pendingMonth)}
          </Link>
        </Card>
      )}
      <p className="text-xs text-ink3">
        {PALMARES_COPY.legend(palmares.year, palmares.isComplete ? null : palmares.autoRevealMonth)}
      </p>
      {palmares.isComplete && <p className="text-xs text-ink3">{PALMARES_COPY.complete(palmares.year)}</p>}
    </section>
  );
}

/** La ligne d'un mois pas encore révélé (#243) — l'existence sans la donnée : le teasing. */
function LockedRow({ participant }: { participant: CircleParticipant }) {
  return (
    <Card className="flex items-center gap-3 p-3">
      <RankBadge rank={null} locked />
      <ParticipantAvatar displayName={participant.displayName} avatarUrl={participant.avatarUrl} />
      <span className="min-w-0 flex-1 truncate text-sm font-bold">{participant.displayName}</span>
      <span className="shrink-0 text-sm font-semibold text-ink3">à révéler</span>
    </Card>
  );
}
