"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import { ErrorAlert } from "@/components/error-alert";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { saveMonthlyObjective } from "@/lib/goals/actions";
import { carriedFromLabel, carriedToastMessage, OBJECTIVE_CARRY_COPY } from "@/lib/goals/copy";
import { listActiveTargets, type CarriedObjective } from "@/lib/goals/previous-objective";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { ALL_CATEGORIES } from "@/lib/scoring/types";
import type { BookCategory, Month, MonthlyObjective, MonthlyReport } from "@/lib/scoring/types";

/**
 * L'objectif du mois (specs §4.11) : la cible par catégorie, la jauge par
 * catégorie, l'état global. Éditable UNIQUEMENT sur le mois en cours — les
 * mois passés sont figés (le bonus est acquis ou perdu, on ne réécrit pas
 * l'histoire). Les jauges viennent du moteur (`report.objective`), jamais
 * recalculées ici. Rhabillage refonte #71 : jauges en dégradé, tokens.
 *
 * Reprise (#363, variante B du proto `docs/protos/proto-objective-copy.html`) :
 * tant que le mois en cours n'a pas d'objectif, l'état vide montre les cibles
 * du dernier objectif déclaré, et UN tap les reprend — optimiste, avec un toast
 * « Annuler ». « Autre objectif » ouvre l'éditeur vide comme avant.
 */

type ObjectiveSectionProps = {
  month: Month;
  isCurrentMonth: boolean;
  /** Les cibles déclarées du mois (pour pré-remplir l'éditeur), ou null. */
  objective: MonthlyObjective | null;
  /** La progression dérivée par le moteur — null si aucun objectif déclaré. */
  progress: MonthlyReport["objective"];
  /** Le dernier objectif d'avant le mois courant, à reprendre (#363) — null sinon. */
  previousObjective: CarriedObjective | null;
  /** Pose (ou retire, `null`) l'objectif du mois à l'écran, dans la transition. */
  onOptimisticObjective: (objective: MonthlyObjective | null) => void;
};

/** L'état des saisies : une chaîne par catégorie (vide = 0 = non visée). */
type DraftTargets = Record<BookCategory, string>;

/** Le toast de reprise porte « Annuler » : il reste plus longtemps qu'une simple confirmation. */
const CARRY_UNDO_TOAST_DURATION_MS = 5000;

const draftFromObjective = (objective: MonthlyObjective | null): DraftTargets =>
  Object.fromEntries(
    ALL_CATEGORIES.map((category) => [category, objective?.[category] ? String(objective[category]) : ""]),
  ) as DraftTargets;

export function ObjectiveSection({
  month,
  isCurrentMonth,
  objective,
  progress,
  previousObjective,
  onOptimisticObjective,
}: ObjectiveSectionProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<DraftTargets>(() => draftFromObjective(objective));
  const [error, setError] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const dismissUndoToast = useCallback(() => setUndoToast(null), []);
  // Le bouton « Reprendre » disparaît au tap : le focus se pose sur le titre
  // plutôt que de retomber sur <body> (review #364, a11y).
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Rien à montrer sur un mois passé sans objectif : on n'invite pas à
  // réécrire l'histoire.
  if (!isCurrentMonth && progress === null) return null;

  // La reprise ne se propose que sur le mois en cours encore vierge.
  const carryCandidate = isCurrentMonth && progress === null ? previousObjective : null;

  function openEditor(initial: MonthlyObjective | null) {
    setDraft(draftFromObjective(initial));
    setError(null);
    setUndoToast(null); // éditer ferme la fenêtre d'annulation : « Annuler » n'effacerait plus la bonne chose
    setIsEditing(true);
  }

  function save() {
    const targets: Partial<Record<BookCategory, number>> = {};
    for (const category of ALL_CATEGORIES) {
      const raw = draft[category].trim();
      const value = raw === "" ? 0 : Number(raw);
      if (!Number.isInteger(value) || value < 0 || value > 99) {
        setError("Chaque cible est un nombre entier entre 0 et 99.");
        return;
      }
      targets[category] = value;
    }
    setError(null);
    startTransition(async () => {
      const result = await saveMonthlyObjective(month, targets);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setIsEditing(false);
    });
  }

  function carryOver(carried: CarriedObjective) {
    setError(null);
    headingRef.current?.focus();
    startTransition(async () => {
      onOptimisticObjective(carried.objective);
      const result = await saveMonthlyObjective(month, carried.objective);
      if (!result.ok) {
        setError(result.error); // l'optimiste retombe tout seul à la fin de la transition
        return;
      }
      setUndoToast(carriedToastMessage(carried.month));
    });
  }

  function undoCarryOver() {
    setError(null);
    startTransition(async () => {
      onOptimisticObjective(null);
      // Toutes les cibles à 0 = plus d'objectif (la ligne disparaît, §4.11).
      const result = await saveMonthlyObjective(month, {});
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <section className="rounded-card border border-line bg-card p-4">
      <div className="flex items-center justify-between">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-xs font-extrabold uppercase tracking-[0.1em] text-ink3 focus:outline-none"
        >
          Objectif du mois
        </h2>
        {isCurrentMonth && !isEditing && !carryCandidate && (
          <button
            type="button"
            onClick={() => openEditor(objective)}
            // Pas d'éditeur tant qu'une écriture est en vol (review #364) : sinon le
            // toast « Annuler » d'une reprise arriverait APRÈS l'ouverture et
            // effacerait l'objectif saisi entre-temps.
            disabled={isPending}
            className="text-sm font-bold text-cyan disabled:opacity-50"
          >
            {progress ? "Modifier" : "Définir"}
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="mt-3 flex flex-col gap-2">
          {ALL_CATEGORIES.map((category) => (
            <label key={category} className="flex items-center justify-between gap-3">
              <span className="text-sm text-ink">{CATEGORY_LABELS[category]}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={99}
                value={draft[category]}
                onChange={(event) => setDraft({ ...draft, [category]: event.target.value })}
                placeholder="0"
                className="w-16 rounded-xl border border-line bg-card2 p-2 text-center text-sm text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
              />
            </label>
          ))}
          <p className="text-xs text-ink3">0 = catégorie non visée. Tout à 0 = pas d&apos;objectif.</p>
          {error && <ErrorAlert message={error} />}
          <div className="mt-1 flex gap-2">
            <Button variant="grad" onClick={save} disabled={isPending} className="flex-1">
              {isPending ? "Enregistrement…" : "Enregistrer"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setError(null); // l'erreur de saisie ne survit pas à l'éditeur (review #364)
                setIsEditing(false);
              }}
              disabled={isPending}
              className="flex-1"
            >
              Annuler
            </Button>
          </div>
        </div>
      ) : progress ? (
        <div className="mt-3 flex flex-col gap-3">
          {progress.progress.map(({ category, target, finished }) => {
            const ratio = Math.min(1, finished / target);
            const reached = finished >= target;
            return (
              <div key={category}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-ink">{CATEGORY_LABELS[category]}</span>
                  <span className="tabular-nums text-ink2">
                    {finished} / {target}
                  </span>
                </div>
                {/* La jauge en dégradé (design-specs §5) : décorative, le ratio est déjà en texte. */}
                <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-card2">
                  <div
                    className={`h-full rounded-full bg-grad ${reached ? "" : "opacity-60"}`}
                    style={{ width: `${ratio * 100}%` }}
                  />
                </div>
              </div>
            );
          })}
          <p className={`text-sm font-bold ${progress.achieved ? "text-green" : "text-ink2"}`}>
            {progress.achieved
              ? `Objectif atteint : bonus +${SCORING_SCALE.objectiveBonus} !`
              : isCurrentMonth
                ? `En cours — bonus +${SCORING_SCALE.objectiveBonus} si toutes les cibles sont atteintes.`
                : "Objectif manqué — pas de bonus."}
          </p>
        </div>
      ) : carryCandidate ? (
        <div className="mt-2">
          <p className="text-sm text-ink2">{OBJECTIVE_CARRY_COPY.empty}</p>
          <div className="mt-3 rounded-2xl border border-line bg-card2 p-3">
            <p className="text-xs font-bold text-ink3">{carriedFromLabel(carryCandidate.month)}</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {listActiveTargets(carryCandidate.objective).map(({ category, target }) => (
                <li
                  key={category}
                  className="rounded-full border border-line bg-card px-2.5 py-1 text-sm font-bold text-ink tabular-nums"
                >
                  {CATEGORY_LABELS[category]} <span className="ml-0.5 font-extrabold text-cyan">{target}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-3 flex gap-2">
            <Button variant="grad" onClick={() => carryOver(carryCandidate)} disabled={isPending} className="flex-1">
              {OBJECTIVE_CARRY_COPY.carry}
            </Button>
            <Button variant="ghost" onClick={() => openEditor(null)} disabled={isPending}>
              {OBJECTIVE_CARRY_COPY.other}
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink2">
          Pas d&apos;objectif ce mois-ci. Une cible par catégorie, un bonus +{SCORING_SCALE.objectiveBonus} si tout
          est atteint.
        </p>
      )}

      {/* Hors éditeur, l'échec d'une reprise (ou de son annulation) se dit ici. */}
      {!isEditing && error && (
        <div className="mt-3">
          <ErrorAlert message={error} />
        </div>
      )}

      <Toast
        // Ceinture et bretelles : jamais de « Annuler » par-dessus l'éditeur.
        message={isEditing ? null : undoToast}
        onDismiss={dismissUndoToast}
        duration={CARRY_UNDO_TOAST_DURATION_MS}
        action={{ label: OBJECTIVE_CARRY_COPY.undo, onClick: undoCarryOver }}
      />
    </section>
  );
}
