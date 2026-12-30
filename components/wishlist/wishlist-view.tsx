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
import { settleAction } from "@/lib/books/settle-action";
import { dropWish, purchaseWish, restoreWish } from "@/lib/books/wishlist-actions";
import { localToday } from "@/lib/dates";
import type { WishEntry } from "@/lib/wishlist/derive-wishlist";
import {
  WISH_ORIGIN_LABELS,
  WISHLIST_COPY,
  wishCountLabel,
  wishDropAriaLabel,
  wishPurchaseAriaLabel,
  wishPurchaseConfirmLabel,
  wishPurchasedMessage,
} from "@/lib/wishlist/copy";
import { wishPurchaseOutcome } from "@/lib/wishlist/purchase-outcome";

/**
 * Le segment « Envies » de la Biblio (#384, specs §4.22) : ce qu'on convoite,
 * hors pile, hors barème. Deux gestes par envie — « J'achète » (la même fiche,
 * son coût réel annoncé : pile et malus selon ses lectures) et « Retirer »
 * (avec « Annuler »).
 *
 * OPTIMISTE, comme le reste de l'app (#330) : la ligne disparaît au tap et
 * revient si le serveur refuse ; l'action revalide la page, la liste serveur
 * prend ensuite le relais.
 */

type ListToast = { message: string; action?: { label: string; onClick: () => void } };

export function WishlistView({ entries }: { entries: WishEntry[] }) {
  /** Les envies sorties de l'écran au tap, en attendant la liste du serveur. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ListToast | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);

  const hide = (wishId: string) => setHidden((previous) => new Set(previous).add(wishId));
  const show = (wishId: string) =>
    setHidden((previous) => {
      const next = new Set(previous);
      next.delete(wishId);
      return next;
    });

  const restore = async (wishId: string) => {
    show(wishId);
    setToast(null);
    const result = await settleAction(() => restoreWish(wishId));
    if (!result.ok) {
      hide(wishId);
      setError(result.error);
    }
  };

  const drop = async (wishId: string) => {
    setError(null);
    hide(wishId);
    setToast({ message: WISHLIST_COPY.dropped, action: { label: WISHLIST_COPY.undo, onClick: () => void restore(wishId) } });
    const result = await settleAction(() => dropWish(wishId));
    if (!result.ok) {
      show(wishId);
      setToast(null);
      setError(result.error);
    }
  };

  const purchase = async ({ wishId, readings }: WishEntry, date: string) => {
    // Garde « pas de date future » : le max de l'input ne bloque pas une valeur tapée à la main.
    if (date > localToday()) {
      setError(FUTURE_DATE_MESSAGE);
      return;
    }
    setError(null);
    setBuyingId(null);
    hide(wishId);
    setToast({ message: wishPurchasedMessage(wishPurchaseOutcome(readings, date)) });
    const result = await settleAction(() => purchaseWish(wishId, date));
    if (!result.ok) {
      show(wishId);
      setToast(null);
      setError(result.error);
    }
  };

  const visible = entries.filter((entry) => !hidden.has(entry.wishId));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink2">{WISHLIST_COPY.intro}</p>
      {error && <ErrorAlert message={error} />}
      {visible.length === 0 ? (
        <p className="rounded-card border border-line bg-card p-4 text-sm text-ink2">{WISHLIST_COPY.empty}</p>
      ) : (
        <>
          <p aria-live="polite" className="text-xs font-bold uppercase tracking-widest text-ink3">
            {wishCountLabel(visible.length)}
          </p>
          <ul className="flex flex-col gap-2.5">
            {visible.map((entry) => (
              <li key={entry.wishId}>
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
                      <div className="truncate text-ink3">{WISH_ORIGIN_LABELS[entry.origin]}</div>
                    </>
                  }
                  action={
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        aria-expanded={buyingId === entry.wishId}
                        aria-label={wishPurchaseAriaLabel(entry.title)}
                        onClick={() => setBuyingId((current) => (current === entry.wishId ? null : entry.wishId))}
                      >
                        {WISHLIST_COPY.purchaseCta}
                      </Button>
                      <button
                        type="button"
                        onClick={() => void drop(entry.wishId)}
                        aria-label={wishDropAriaLabel(entry.title)}
                        className="min-h-11 px-2 text-xs text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
                      >
                        {WISHLIST_COPY.dropCta}
                      </button>
                    </>
                  }
                />
                {buyingId === entry.wishId && (
                  <InlineDateForm
                    dateLabel={WISHLIST_COPY.purchaseDateLabel}
                    confirmLabel={(date) =>
                      date ? wishPurchaseConfirmLabel(wishPurchaseOutcome(entry.readings, date)) : WISHLIST_COPY.purchaseConfirm
                    }
                    cancelLabel={WISHLIST_COPY.cancel}
                    onConfirm={(date) => void purchase(entry, date)}
                    onCancel={() => setBuyingId(null)}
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
