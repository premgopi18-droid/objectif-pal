"use client";

import { useMemo, useState } from "react";

/**
 * Le rendu PROGRESSIF des longues listes de livres (#333, item 5). Les données
 * restent entières sur l'appareil — la recherche, le tri, la roulette et la
 * sélection groupée travaillent sur toute la liste, sans aller-retour serveur
 * (#382) — et seul le RENDU s'arrête aux premières lignes : à 788 livres, la
 * Biblio rendait 11 833 éléments. La troncature PostgREST, elle, est réglée à
 * la source (`fetchAllRowsOrError`, #178).
 */
export const LIST_WINDOW_SIZE = 50;

export type ListWindowState = { resetKey: string; limit: number };

/** Le nombre de lignes à rendre pour que la ligne `index` le soit — par pas entiers ; aucune ligne visée (`-1`) : un pas. */
export function windowLimitFor(index: number): number {
  return index < 0 ? LIST_WINDOW_SIZE : (Math.floor(index / LIST_WINDOW_SIZE) + 1) * LIST_WINDOW_SIZE;
}

/** L'état au montage : assez de lignes pour la ligne épinglée (le livre d'un lien `?livre=`, ouvert en édition). */
export const initialListWindow = (resetKey: string, pinnedIndex: number): ListWindowState => ({
  resetKey,
  limit: windowLimitFor(pinnedIndex),
});

/**
 * La fenêtre au rendu. Une NOUVELLE recherche, un nouveau tri ou un nouveau
 * filtre (la clé change) repart d'un pas — on regarde le haut des nouveaux
 * résultats. La ligne ÉPINGLÉE (une fiche ouverte en édition ou en fusion)
 * reste toujours rendue, même déplacée par un tri ou une frappe : sinon son
 * formulaire se démonterait et la saisie partirait sans prévenir (review #414).
 * Rien à changer : l'état tel quel (même identité, pas de rendu en plus).
 */
export function listWindowFor(state: ListWindowState, resetKey: string, pinnedIndex = -1): ListWindowState {
  const base = state.resetKey === resetKey ? state : { resetKey, limit: LIST_WINDOW_SIZE };
  return pinnedIndex >= base.limit ? { ...base, limit: windowLimitFor(pinnedIndex) } : base;
}

/** « Voir plus » : un pas de plus. */
export const extendListWindow = (state: ListWindowState): ListWindowState => ({
  ...state,
  limit: state.limit + LIST_WINDOW_SIZE,
});

export function useListWindow<T>(
  items: readonly T[],
  {
    resetKey,
    pinnedIndex = -1,
  }: {
    /** Ce qui définit la liste affichée (recherche, tri, filtre) : la fenêtre repart d'un pas quand elle change. */
    resetKey: string;
    /** Une ligne à garder rendue (`-1` : aucune) — suivie à chaque rendu. */
    pinnedIndex?: number;
  },
): { shown: readonly T[]; totalCount: number; showMore: () => void } {
  const [storedState, setState] = useState(() => initialListWindow(resetKey, pinnedIndex));
  // Ajustement pendant le rendu, pas d'effet : React rejoue le rendu avant de
  // peindre, aucune image de l'ancienne fenêtre sur les nouveaux résultats. Il
  // converge en une passe (le nouvel état redonne le même).
  const state = listWindowFor(storedState, resetKey, pinnedIndex);
  if (state !== storedState) setState(state);

  const shown = useMemo(() => (items.length > state.limit ? items.slice(0, state.limit) : items), [items, state.limit]);
  return { shown, totalCount: items.length, showMore: () => setState(extendListWindow) };
}
