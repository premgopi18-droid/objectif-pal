"use client";

import { useMemo, useState } from "react";

/**
 * Le rendu PROGRESSIF des longues listes de livres (#333, item 5). Les données
 * restent entières sur l'appareil — la recherche, le tri, la roulette et la
 * sélection groupée travaillent sur toute la liste, sans aller-retour serveur
 * (#382) — et seul le RENDU s'arrête aux premières lignes : à 400 livres, la
 * Biblio hydratait des milliers de nœuds sur un téléphone. La troncature
 * PostgREST, elle, est réglée à la source (`fetchAllRowsOrError`, #178).
 */
export const LIST_WINDOW_SIZE = 50;

export type ListWindowState = { resetKey: string; limit: number };

/** Le nombre de lignes à rendre pour que la ligne `index` le soit — par pas entiers ; aucune ligne visée : un pas. */
export function windowLimitFor(index: number): number {
  return index < 0 ? LIST_WINDOW_SIZE : (Math.floor(index / LIST_WINDOW_SIZE) + 1) * LIST_WINDOW_SIZE;
}

/** L'état au montage : assez de lignes pour la ligne visée (un lien `?livre=` qui défile jusqu'à elle). */
export const initialListWindow = (resetKey: string, mustShowIndex: number): ListWindowState => ({
  resetKey,
  limit: windowLimitFor(mustShowIndex),
});

/**
 * La fenêtre au rendu : une NOUVELLE recherche, un nouveau tri ou un nouveau
 * filtre (la clé change) repart d'un pas — on regarde le haut des nouveaux
 * résultats. Sinon, l'état tel quel (identité gardée : pas de rendu en plus).
 */
export const listWindowFor = (state: ListWindowState, resetKey: string): ListWindowState =>
  state.resetKey === resetKey ? state : { resetKey, limit: LIST_WINDOW_SIZE };

/** « Afficher plus » : un pas de plus. */
export const extendListWindow = (state: ListWindowState): ListWindowState => ({
  ...state,
  limit: state.limit + LIST_WINDOW_SIZE,
});

export function useListWindow<T>(
  items: readonly T[],
  {
    resetKey,
    mustShowIndex = -1,
  }: {
    /** Ce qui définit la liste affichée (recherche, tri, filtre) : la fenêtre repart d'un pas quand elle change. */
    resetKey: string;
    /** Une ligne à rendre dès le montage (`-1` : aucune). Lue au montage seulement. */
    mustShowIndex?: number;
  },
): { shown: readonly T[]; hiddenCount: number; showMore: () => void } {
  const [storedState, setState] = useState(() => initialListWindow(resetKey, mustShowIndex));
  // Ajustement pendant le rendu, pas d'effet : React rejoue le rendu avant de
  // peindre, aucune image de l'ancienne fenêtre sur les nouveaux résultats.
  const state = listWindowFor(storedState, resetKey);
  if (state !== storedState) setState(state);

  const shown = useMemo(() => (items.length > state.limit ? items.slice(0, state.limit) : items), [items, state.limit]);
  return {
    shown,
    hiddenCount: items.length - shown.length,
    showMore: () => setState(extendListWindow),
  };
}
