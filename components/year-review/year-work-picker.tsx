"use client";

import { type KeyboardEvent, useId, useRef, useState } from "react";
import { formatMonthName } from "@/lib/locale";
import { YEAR_REVIEW_COPY } from "@/lib/year-review/copy";
import { YEAR_WORK_COMMENT_MAX_LENGTH, type YearReviewPick, type YearWork } from "@/lib/year-review/derive-year-review";

const COPY = YEAR_REVIEW_COPY.yearWork;

type YearWorkPickerProps = {
  /** Les coups de cœur de l'année, mois par mois — les seules candidates (§4.4). */
  candidates: YearReviewPick[];
  /** L'œuvre élue, OPTIMISTE (le tap s'affiche avant la réponse du serveur). */
  elected: YearWork | null;
  /** Élire la candidate, ou la retirer si elle est déjà l'élue. */
  onToggle: (candidate: YearReviewPick) => void;
  /** Enregistrer le mot facultatif de l'élue (vide = pas de mot). */
  onSaveComment: (comment: string) => void;
};

/**
 * L'élection de l'œuvre de l'année (#373, specs §4.19) — sur l'écran des
 * distinctions de la story, à la place de la liste des coups de cœur : la
 * maquette (`docs/protos/proto-year-review.html`) y pose le geste. Un tap élit,
 * un tap sur l'élue la retire (un bouton bascule, `aria-pressed`) ; un mot
 * facultatif l'accompagne. Le retrait se rattrape au toast (« Annuler »).
 *
 * `data-no-tap` : dans la story, un tap avance d'écran — sauf ici, où l'on
 * choisit et où l'on écrit.
 */
export function YearWorkPicker({ candidates, elected, onToggle, onSaveComment }: YearWorkPickerProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const commentId = useId();
  // Le bouton « Ajouter / Modifier le mot » : le focus y revient à la fermeture
  // du formulaire, au lieu de tomber sur `<body>` (review #423).
  const editButtonRef = useRef<HTMLButtonElement>(null);

  const startEditing = () => {
    setDraft(elected?.comment ?? "");
    setIsEditing(true);
  };
  const stopEditing = () => {
    setIsEditing(false);
    // Après le rendu qui remet le bouton en place.
    requestAnimationFrame(() => editButtonRef.current?.focus());
  };
  const save = () => {
    onSaveComment(draft);
    stopEditing();
  };
  // Échap referme le formulaire, pas toute la story : la story écoute Échap sur
  // `window`, l'arrêter ici le lui cache (le brouillon ne se perd plus).
  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    stopEditing();
  };

  return (
    <div data-no-tap>
      <ul className="mt-1.5 flex flex-col gap-1">
        {candidates.map((candidate) => {
          const isElected = elected?.readingId === candidate.readingId;
          return (
            <li key={candidate.readingId}>
              <button
                type="button"
                aria-pressed={isElected}
                aria-label={COPY.electLabel(candidate.title)}
                onClick={() => {
                  setIsEditing(false);
                  onToggle(candidate);
                }}
                className={`grid min-h-11 w-full grid-cols-[5.5rem_1fr] items-center gap-2 rounded-lg px-1.5 py-1 text-left text-sm transition active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-cyan ${
                  isElected ? "bg-magenta/20 text-ink" : "hover:bg-ink/5"
                }`}
              >
                <span className="capitalize text-ink3">{formatMonthName(candidate.month)}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{candidate.title}</span>
                  {isElected && <span className="block text-xs font-extrabold text-magenta">{COPY.badge}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {elected === null && <p className="mt-2 text-xs text-ink3">{COPY.hint}</p>}

      {elected !== null && !isEditing && (
        <div className="mt-2 flex flex-col items-start gap-1">
          {elected.comment && <p className="text-[13px] text-ink2">{COPY.quotedComment(elected.comment)}</p>}
          <button
            ref={editButtonRef}
            type="button"
            onClick={startEditing}
            className="min-h-11 rounded-lg px-1.5 py-1 text-xs font-bold text-cyan focus-visible:outline-2 focus-visible:outline-cyan"
          >
            {elected.comment ? COPY.editComment : COPY.addComment}
          </button>
        </div>
      )}

      {elected !== null && isEditing && (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label htmlFor={commentId} className="text-xs font-bold text-ink3">
            {COPY.commentLabel}
          </label>
          <textarea
            id={commentId}
            value={draft}
            maxLength={YEAR_WORK_COMMENT_MAX_LENGTH}
            rows={2}
            autoFocus
            onKeyDown={onTextareaKeyDown}
            onChange={(event) => setDraft(event.target.value)}
            className="w-full rounded-lg border border-line bg-card2 px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-cyan"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="min-h-11 rounded-lg bg-grad px-3 py-2 text-sm font-bold text-bg0 focus-visible:outline-2 focus-visible:outline-cyan"
            >
              {COPY.save}
            </button>
            <button
              type="button"
              onClick={stopEditing}
              className="min-h-11 rounded-lg border border-line bg-card2 px-3 py-2 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-cyan"
            >
              {COPY.cancel}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
