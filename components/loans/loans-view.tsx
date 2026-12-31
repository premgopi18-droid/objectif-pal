"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { ErrorAlert } from "@/components/error-alert";
import { Badge } from "@/components/ui/badge";
import { BookRow } from "@/components/ui/book-row";
import { Button } from "@/components/ui/button";
import { InlineDateForm } from "@/components/ui/inline-date-form";
import { Toast } from "@/components/ui/toast";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { FUTURE_DATE_MESSAGE } from "@/lib/books/errors";
import { formatBookSubtitle } from "@/lib/books/format";
import { startReadingForBook } from "@/lib/books/journal-actions";
import { extendLoan, restoreLoan, returnLoan, updateLoanDetails, type LoanEditInput } from "@/lib/books/loan-actions";
import { settleAction } from "@/lib/books/settle-action";
import { recordWishFromBook } from "@/lib/books/wishlist-actions";
import { WISHLIST_COPY } from "@/lib/wishlist/copy";
import { localToday } from "@/lib/dates";
import {
  borrowedOnLabel,
  dueStatusLabel,
  lenderLabel,
  LOAN_COPY,
  loanCountLabel,
  loanEditHint,
  loanExtendAriaLabel,
  loanReturnAriaLabel,
  loanStartAriaLabel,
} from "@/lib/loans/copy";
import type { LoanEntry } from "@/lib/loans/derive-loans";
import { dueStatusOf, extendedDueDateOf, type LoanDueStatus } from "@/lib/loans/lender";
import { useDeviceToday } from "@/lib/hooks/use-device-today";
import { useIdSet } from "@/lib/hooks/use-id-set";

/**
 * Le segment « Emprunts » de la Biblio (#164, specs §4.13) : les livres
 * empruntés pas encore commencés, hors pile, hors barème. Deux gestes par
 * emprunt — « Je commence » (la lecture se crée, l'emprunt se ferme) et
 * « Rendu sans le lire » (avec « Annuler »).
 *
 * OPTIMISTE, comme le reste de l'app (#330) : la ligne disparaît au tap et
 * revient si le serveur refuse ; l'action revalide la page, la liste serveur
 * prend ensuite le relais.
 *
 * À qui, et jusqu'à quand (#439) : la source sous le titre, le badge relatif de
 * l'échéance (calculé sur le jour de l'APPAREIL, donc après l'hydratation),
 * « Prolonger » pour une médiathèque datée, et la petite feuille d'édition.
 */

type ToastAction = { label: string; onClick: () => void };
/** Le toast du rendu porte deux gestes (Annuler, ♡) : on lui laisse le temps d'être lu. */
const TWO_ACTION_TOAST_MS = 10_000;
type ListToast = { message: string; action?: ToastAction; secondaryAction?: ToastAction };

/**
 * La petite feuille d'édition (#439) en import DYNAMIQUE, comme la feuille de
 * couverture (fluidité #332, item 11) : un geste rare, qui faisait passer la
 * Biblio au-dessus de son budget de premier chargement. Le chunk ne part qu'au
 * premier tap sur la ligne de détails.
 */
const LoanEditForm = dynamic(() => import("@/components/loans/loan-edit-form").then((module) => module.LoanEditForm), {
  ssr: false,
});

/** Le ton du badge : l'alerte en retard et le jour même, l'ambre quand ça approche. */
const DUE_BADGE_STATE = { overdue: "penalty", today: "penalty", soon: "idle", later: "abandoned" } as const satisfies Record<
  LoanDueStatus["kind"],
  string
>;

export function LoansView({ entries }: { entries: LoanEntry[] }) {
  /** Les emprunts sortis de l'écran au tap, en attendant la liste du serveur. */
  const [hidden, hide, show] = useIdSet();
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ListToast | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** Les détails changés au tap (édition, prolongation), en attendant la liste du serveur. */
  const [patched, setPatched] = useState<ReadonlyMap<string, Partial<LoanEntry>>>(new Map());
  /** Les « Prolonger » en vol : un second tap attend le premier (review #440, S9). */
  const [extendingIds, startExtending, stopExtending] = useIdSet();
  const today = useDeviceToday();

  const patch = (loanId: string, change: Partial<LoanEntry>) =>
    setPatched((previous) => new Map(previous).set(loanId, { ...previous.get(loanId), ...change }));
  /** Le retour en arrière remet le patch d'AVANT le geste, pas la liste du serveur, peut-être plus vieille. */
  const restorePatch = (loanId: string, before: Partial<LoanEntry> | undefined) =>
    setPatched((previous) => {
      const next = new Map(previous);
      if (before === undefined) next.delete(loanId);
      else next.set(loanId, before);
      return next;
    });

  const saveDetails = async (loanId: string, edit: LoanEditInput) => {
    setError(null);
    setEditingId(null);
    const before = patched.get(loanId);
    patch(loanId, { lender: edit.lender, borrowedAt: edit.borrowedAt, dueAt: edit.dueAt });
    setToast({ message: LOAN_COPY.edited });
    const result = await settleAction(() => updateLoanDetails(loanId, edit));
    if (!result.ok) {
      restorePatch(loanId, before);
      setToast(null);
      setError(result.error);
    }
  };

  const extend = async (entry: LoanEntry) => {
    const shownDueAt = entry.dueAt;
    if (shownDueAt === null || extendingIds.has(entry.loanId)) return;
    setError(null);
    startExtending(entry.loanId);
    const before = patched.get(entry.loanId);
    patch(entry.loanId, { dueAt: extendedDueDateOf(shownDueAt) });
    const result = await settleAction(() => extendLoan(entry.loanId, shownDueAt));
    stopExtending(entry.loanId);
    if (result.ok) return;
    // Conflit : l'écran prend l'échéance réelle de la base, plutôt que de reculer.
    if ("dueAt" in result && result.dueAt !== undefined) patch(entry.loanId, { dueAt: result.dueAt });
    else restorePatch(entry.loanId, before);
    setError(result.error);
  };

  const restore = async (loanId: string) => {
    show(loanId);
    setToast(null);
    const result = await settleAction(() => restoreLoan(loanId));
    if (!result.ok) {
      hide(loanId);
      setError(result.error);
    }
  };

  /**
   * « ♡ Je veux l'avoir » au toast du rendu (#439) : rendu faute de temps, à acheter plus tard.
   * Optimiste (fluidité #330) ; « Annuler » le rendu reste au toast — le ♡ ne le
   * fait pas perdre (review #441). L'envie, elle, reste : c'est un geste à part.
   */
  const wish = async (loanId: string, bookId: string) => {
    const undoReturn: ToastAction = { label: LOAN_COPY.undo, onClick: () => void restore(loanId) };
    setToast({ message: WISHLIST_COPY.saved, action: undoReturn });
    const result = await settleAction(() => recordWishFromBook(bookId, localToday()));
    if (!result.ok) setToast({ message: `⚠️ ${result.error}`, action: undoReturn });
  };

  const giveBack = async ({ loanId, bookId }: LoanEntry) => {
    setError(null);
    hide(loanId);
    setToast({
      message: LOAN_COPY.returned,
      action: { label: LOAN_COPY.undo, onClick: () => void restore(loanId) },
      secondaryAction: { label: LOAN_COPY.wishCta, onClick: () => void wish(loanId, bookId) },
    });
    const result = await settleAction(() => returnLoan(loanId));
    if (!result.ok) {
      show(loanId);
      setToast(null);
      setError(result.error);
    }
  };

  const start = async ({ loanId, bookId, wasFinished }: LoanEntry, date: string) => {
    // Garde « pas de date future » : le max de l'input ne bloque pas une valeur tapée à la main.
    if (date > localToday()) {
      setError(FUTURE_DATE_MESSAGE);
      return;
    }
    setError(null);
    setStartingId(null);
    hide(loanId);
    setToast({ message: wasFinished ? LOAN_COPY.rereadStarted : LOAN_COPY.started });
    const result = await settleAction(() => startReadingForBook(bookId, date));
    if (!result.ok) {
      show(loanId);
      setToast(null);
      setError(result.error);
    }
  };

  const visible = entries
    .filter((entry) => !hidden.has(entry.loanId))
    .map((entry) => ({ ...entry, ...patched.get(entry.loanId) }));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink2">{LOAN_COPY.intro}</p>
      {error && <ErrorAlert message={error} />}
      {visible.length === 0 ? (
        <p className="rounded-card border border-line bg-card p-4 text-sm text-ink2">{LOAN_COPY.empty}</p>
      ) : (
        <>
          <p aria-live="polite" className="text-xs font-bold uppercase tracking-widest text-ink3">
            {loanCountLabel(visible.length)}
          </p>
          <ul className="flex flex-col gap-2.5">
            {visible.map((entry) => (
              <li key={entry.loanId}>
                <BookRow
                  title={entry.title}
                  coverUrl={entry.coverUrl}
                  bookId={entry.bookId}
                  meta={
                    <>
                      <div className="truncate">
                        {formatBookSubtitle(entry.seriesName, entry.issueNumber, CATEGORY_LABELS[entry.category])}
                      </div>
                      {(entry.authors !== null || entry.publisher !== null) && (
                        <div className="truncate">{[entry.authors, entry.publisher].filter(Boolean).join(" · ")}</div>
                      )}
                      <div className="truncate text-ink3">{borrowedOnLabel(entry.borrowedAt)}</div>
                      <LoanDetailsLine entry={entry} today={today} onEdit={() => setEditingId((current) => (current === entry.loanId ? null : entry.loanId))} isEditing={editingId === entry.loanId} />
                    </>
                  }
                  action={
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        aria-expanded={startingId === entry.loanId}
                        aria-label={loanStartAriaLabel(entry.title)}
                        onClick={() => setStartingId((current) => (current === entry.loanId ? null : entry.loanId))}
                      >
                        {LOAN_COPY.startCta}
                      </Button>
                      {entry.lender.kind === "library" && entry.dueAt !== null && (
                        <button
                          type="button"
                          onClick={() => void extend(entry)}
                          disabled={extendingIds.has(entry.loanId)}
                          aria-label={loanExtendAriaLabel(entry.title)}
                          className="min-h-11 px-2 text-xs text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-50"
                        >
                          {LOAN_COPY.extendCta}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void giveBack(entry)}
                        aria-label={loanReturnAriaLabel(entry.title)}
                        className="min-h-11 px-2 text-xs text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
                      >
                        {LOAN_COPY.returnCta}
                      </button>
                    </>
                  }
                />
                {editingId === entry.loanId && (
                  <LoanEditForm entry={entry} onSave={(edit) => void saveDetails(entry.loanId, edit)} onCancel={() => setEditingId(null)} />
                )}
                {startingId === entry.loanId && (
                  <InlineDateForm
                    dateLabel={LOAN_COPY.startDateLabel}
                    confirmLabel={() => LOAN_COPY.startConfirm}
                    cancelLabel={LOAN_COPY.cancel}
                    onConfirm={(date) => void start(entry, date)}
                    onCancel={() => setStartingId(null)}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <Toast
        message={toast?.message ?? null}
        action={toast?.action}
        secondaryAction={toast?.secondaryAction}
        // Deux gestes à lire puis choisir : plus de temps (WCAG 2.2.1, review #441).
        duration={toast?.secondaryAction ? TWO_ACTION_TOAST_MS : toast?.action ? 5000 : 2600}
        onDismiss={dismissToast}
      />
    </div>
  );
}

/**
 * La source et l'échéance d'un emprunt, en un bouton qui ouvre l'édition : la
 * ligne dit ce qu'on sait, et un emprunt noté sans détails invite à les donner.
 */
function LoanDetailsLine({
  entry,
  today,
  isEditing,
  onEdit,
}: {
  entry: LoanEntry;
  today: string | null;
  isEditing: boolean;
  onEdit: () => void;
}) {
  const source = lenderLabel(entry.lender.kind, entry.lender.name);
  const status = today === null ? null : dueStatusOf(entry.dueAt, today);
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-expanded={isEditing}
      className="mt-1 flex min-h-8 max-w-full items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
    >
      {source !== null && <span className="truncate text-ink2">{source}</span>}
      {status !== null && <Badge state={DUE_BADGE_STATE[status.kind]}>{dueStatusLabel(status)}</Badge>}
      {source === null && entry.dueAt === null && <span className="text-xs text-cyan">{LOAN_COPY.editCta}</span>}
      {/* Le nom accessible commence par ce qu'on voit (WCAG 2.5.3) ; le complément dit ce que fait le bouton. */}
      <span className="sr-only">, {loanEditHint(entry.title)}</span>
    </button>
  );
}
