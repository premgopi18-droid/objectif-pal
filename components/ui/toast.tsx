"use client";

import { useEffect } from "react";

/**
 * Le toast (design-specs §4) : pill flottante en bas d'écran (confirmation de
 * copie, lecture terminée). S'auto-efface après `duration`. Interactif (timer)
 * → "use client".
 *
 * Contrôlé : `message` vide/null = rien à l'écran. `role="status"` +
 * `aria-live="polite"` pour que les lecteurs d'écran l'annoncent sans voler le focus.
 */

type ToastProps = {
  message: string | null;
  onDismiss: () => void;
  /** Durée d'affichage en ms avant auto-effacement. */
  duration?: number;
  /**
   * L'action du toast (fluidité #332, item 6) : UN bouton, ex. « Changer la
   * couverture » après un scan enregistré — le toast remplace l'écran de
   * confirmation, il doit porter le geste qui y vivait.
   */
  action?: { label: string; onClick: () => void };
  /**
   * Un second geste, plus discret (#439) : « ♡ Je veux l'avoir » à côté
   * d'« Annuler » quand un emprunt est rendu. Seulement avec `action`.
   */
  secondaryAction?: { label: string; onClick: () => void };
};

export function Toast({ message, onDismiss, duration = 2200, action, secondaryAction }: ToastProps) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [message, duration, onDismiss]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 border border-line bg-card2 px-4.5 py-2.5 text-sm font-semibold text-ink shadow-float ${
        // Avec une action, le toast porte une phrase : deux lignes valent mieux
        // qu'une coupure (review #346). Sans, la pill d'une ligne historique.
        // `w-max` : centré par left-1/2, le toast n'aurait sinon que la moitié
        // de l'écran pour s'étaler et passerait à la ligne trop tôt (review #441).
        action ? "w-max rounded-2xl" : "whitespace-nowrap rounded-full"
      }${secondaryAction ? " flex-wrap justify-end" : ""}`}
    >
      <span className={action ? "min-w-0" : "truncate"}>{message}</span>
      {action && secondaryAction && (
        <button
          type="button"
          onClick={() => {
            onDismiss();
            secondaryAction.onClick();
          }}
          className="shrink-0 whitespace-nowrap rounded-full border border-line px-3 py-1 text-xs font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          {secondaryAction.label}
        </button>
      )}
      {action && (
        <button
          type="button"
          onClick={() => {
            onDismiss();
            action.onClick();
          }}
          className="shrink-0 whitespace-nowrap rounded-full bg-grad px-3 py-1 text-xs font-bold text-bg0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
