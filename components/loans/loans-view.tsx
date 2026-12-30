"use client";

import { useCallback, useState } from "react";
import { ErrorAlert } from "@/components/error-alert";
import { BookRow } from "@/components/ui/book-row";
import { Button } from "@/components/ui/button";
import { InlineDateForm } from "@/components/ui/inline-date-form";
import { Toast } from "@/components/ui/toast";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { FUTURE_DATE_MESSAGE } from "@/lib/books/errors";
import { formatBookSubtitle } from "@/lib/books/format";
import { startReadingForBook } from "@/lib/books/journal-actions";
import { restoreLoan, returnLoan } from "@/lib/books/loan-actions";
import { settleAction } from "@/lib/books/settle-action";
import { localToday } from "@/lib/dates";
import { borrowedOnLabel, LOAN_COPY, loanCountLabel, loanReturnAriaLabel, loanStartAriaLabel } from "@/lib/loans/copy";
import type { LoanEntry } from "@/lib/loans/derive-loans";

/**
 * Le segment « Emprunts » de la Biblio (#164, specs §4.13) : les livres
 * empruntés pas encore commencés, hors pile, hors barème. Deux gestes par
 * emprunt — « Je commence » (la lecture se crée, l'emprunt se ferme) et
 * « Rendu sans le lire » (avec « Annuler »).
 *
 * OPTIMISTE, comme le reste de l'app (#330) : la ligne disparaît au tap et
 * revient si le serveur refuse ; l'action revalide la page, la liste serveur
 * prend ensuite le relais.
 */

type ListToast = { message: string; action?: { label: string; onClick: () => void } };

export function LoansView({ entries }: { entries: LoanEntry[] }) {
  /** Les emprunts sortis de l'écran au tap, en attendant la liste du serveur. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ListToast | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);

  const hide = (loanId: string) => setHidden((previous) => new Set(previous).add(loanId));
  const show = (loanId: string) =>
    setHidden((previous) => {
      const next = new Set(previous);
      next.delete(loanId);
      return next;
    });

  const restore = async (loanId: string) => {
    show(loanId);
    setToast(null);
    const result = await settleAction(() => restoreLoan(loanId));
    if (!result.ok) {
      hide(loanId);
      setError(result.error);
    }
  };

  const giveBack = async (loanId: string) => {
    setError(null);
    hide(loanId);
    setToast({ message: LOAN_COPY.returned, action: { label: LOAN_COPY.undo, onClick: () => void restore(loanId) } });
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

  const visible = entries.filter((entry) => !hidden.has(entry.loanId));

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
                      <button
                        type="button"
                        onClick={() => void giveBack(entry.loanId)}
                        aria-label={loanReturnAriaLabel(entry.title)}
                        className="min-h-11 px-2 text-xs text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
                      >
                        {LOAN_COPY.returnCta}
                      </button>
                    </>
                  }
                />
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
      <Toast message={toast?.message ?? null} action={toast?.action} duration={toast?.action ? 5000 : 2600} onDismiss={dismissToast} />
    </div>
  );
}
