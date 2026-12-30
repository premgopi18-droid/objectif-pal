"use client";

import { useEffect, useRef } from "react";

/**
 * Le contrôle segmenté (design-specs §4) : une pill, le segment actif en dégradé.
 * Porte les vues Biblio (Pile/Tous) et Bilan (Bilan/Stats). Interactif → "use client".
 *
 * `aria-pressed` marque le segment actif ; le texte du segment actif est en `--bg0`
 * (encre sombre sur le dégradé — décision d'audit #66, cf. Button).
 *
 * Un libellé ne passe jamais à la ligne : quand les segments ne tiennent plus
 * (cinq à la Biblio depuis les emprunts, #164, sur un écran de 360 px), la
 * pill défile horizontalement au lieu de casser un « Pile (PAL) » en deux —
 * et amène le segment actif dans le champ : arrivé sur `?vue=emprunts` depuis
 * la loupe, on voit quel volet est ouvert (review #425, S4).
 */

type SegmentedOption<T extends string> = {
  value: T;
  label: string;
};

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Décrit le groupe pour les lecteurs d'écran (ex. « Vue de la bibliothèque »). */
  label: string;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: SegmentedControlProps<T>) {
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const button = activeRef.current;
    const container = button?.parentElement;
    if (!button || !container || container.scrollWidth <= container.clientWidth) return;
    // Le défilement du SEUL conteneur : `scrollIntoView` ferait aussi bouger la page.
    const buttonBox = button.getBoundingClientRect();
    const containerBox = container.getBoundingClientRect();
    if (buttonBox.left < containerBox.left) container.scrollLeft -= containerBox.left - buttonBox.left;
    else if (buttonBox.right > containerBox.right) container.scrollLeft += buttonBox.right - containerBox.right;
  }, [value]);

  return (
    <div role="group" aria-label={label} className="flex gap-1 overflow-x-auto rounded-full border border-line bg-card p-1">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            ref={active ? activeRef : undefined}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`flex-1 whitespace-nowrap rounded-full px-2 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan ${
              active ? "bg-grad text-bg0 shadow-grad" : "text-ink2"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
