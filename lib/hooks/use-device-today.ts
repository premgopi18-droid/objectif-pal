"use client";

import { useSyncExternalStore } from "react";
import { localToday } from "@/lib/dates";

/**
 * Le jour se relit quand l'app redevient visible (review #409, S1) : une PWA
 * laissée en arrière-plan et reprise le lendemain affiche le bon jour sans
 * attendre un autre re-rendu. Un minuit franchi écran allumé n'est pas guetté
 * — la prochaine reprise ou le prochain rendu le rattrape.
 */
function subscribe(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
const serverSnapshot = () => null;

/**
 * La date du jour de l'APPAREIL, `null` au rendu serveur ET au premier rendu
 * d'hydratation — puis la vraie date juste après. Le serveur (UTC) et
 * l'appareil (Paris) ne sont pas d'accord autour de minuit : au réveillon, le
 * serveur rendrait encore « décembre » quand l'appareil est déjà en janvier, et
 * React lèverait un désaccord d'hydratation pile à l'ouverture de la
 * rétrospective (review #375). Ce qui n'a rien à afficher sans l'appareil
 * attend donc ici ; ce qui doit rendre un jour tout de suite prend `useToday`.
 */
export function useDeviceToday(): string | null {
  return useSyncExternalStore(subscribe, localToday, serverSnapshot);
}

/**
 * Le jour courant d'une vue (#408), `YYYY-MM-DD` — celui de l'APPAREIL dès
 * qu'il est connu. Avant (rendu serveur, hydratation), `renderedToday` : le
 * jour que la PAGE a calculé au rendu (`appToday()`, fuseau de l'app) et
 * transmis en prop. Le client hydrate donc avec la valeur EXACTE du serveur —
 * aucun désaccord possible, même rendu à 23 h 59 59 et hydraté à minuit
 * (review #409, S2) —, et le bon jour pour un appareil à Paris dès le premier
 * rendu (l'horloge du serveur, en UTC, a une heure de retard à minuit).
 */
export function useToday(renderedToday: string): string {
  return useDeviceToday() ?? renderedToday;
}

/** Le mois courant d'une vue (#408), `YYYY-MM` — même règle que `useToday`. */
export function useCurrentMonth(renderedToday: string): string {
  return useToday(renderedToday).slice(0, 7);
}
