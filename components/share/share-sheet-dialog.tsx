"use client";

import { useEffect, type ReactNode } from "react";
import { MessageSquareText, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * La feuille de partage Texte / Image (specs §4.15), commune au bilan du mois
 * et à la rétrospective de l'année (#371) : le dialogue, le texte d'antenne à
 * un tap, puis l'image (`children`, le `CardComposer`) quand l'appelant en a une.
 */

type ShareSheetDialogProps = {
  title: string;
  /** Le partage TEXTE (feuille native → repli copie). */
  onShareText: () => void;
  onClose: () => void;
  /** La partie image — absente, la feuille ne propose que le texte. */
  children?: ReactNode;
};

export function ShareSheetDialog({ title, onShareText, onClose, children }: ShareSheetDialogProps) {
  // Échap ferme la feuille d'où que vienne le focus (review #264). Écouté sur
  // `document` et arrêté là : un calque parent qui écoute `window` (la story de
  // l'année, #371) ne se ferme pas avec elle.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-line bg-card p-4 pb-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[17px] font-extrabold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="grid size-11 place-items-center rounded-xl border border-line bg-card2 text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>

        {/* Le texte d'antenne — l'usage historique, toujours à un tap. */}
        <Button
          variant="ghost"
          block
          onClick={() => {
            onShareText();
            onClose();
          }}
        >
          <MessageSquareText aria-hidden className="size-5" />
          En texte — pour le conducteur
        </Button>

        {children !== undefined && (
          <>
            <p className="mb-2 mt-5 text-xs font-bold uppercase tracking-[0.12em] text-ink3">Ou en image</p>
            {children}
          </>
        )}
      </div>
    </div>
  );
}
