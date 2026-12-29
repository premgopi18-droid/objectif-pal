"use client";

import { useSyncExternalStore } from "react";
import { appCurrentMonth, appToday, localToday } from "@/lib/dates";

/** La date ne « change » pas pendant l'écran : rien à écouter. */
const subscribe = () => () => {};
const serverSnapshot = () => null;

/**
 * La date du jour de l'APPAREIL, `null` au rendu serveur ET au premier rendu
 * d'hydratation — puis la vraie date juste après. Le serveur (UTC) et
 * l'appareil (Paris) ne sont pas d'accord autour de minuit : au réveillon, le
 * serveur rendrait encore « décembre » quand l'appareil est déjà en janvier, et
 * React lèverait un désaccord d'hydratation pile à l'ouverture de la
 * rétrospective (review #375). Tout ce qui dépend du jour attend donc l'appareil.
 */
export function useDeviceToday(): string | null {
  return useSyncExternalStore(subscribe, localToday, serverSnapshot);
}

/**
 * Le mois courant d'une vue (#408) — celui de l'APPAREIL dès qu'il est connu.
 * Au rendu serveur et à l'hydratation, le mois du fuseau de l'app
 * (`appCurrentMonth`) : le même des deux côtés, donc aucun désaccord
 * d'hydratation, et le bon mois pour un appareil à Paris dès le premier rendu
 * (l'horloge du serveur, en UTC, a une heure de retard le 1ᵉʳ à minuit). Un
 * appareil ailleurs bascule sur son propre mois juste après l'hydratation.
 */
export function useCurrentMonth(): string {
  return useDeviceToday()?.slice(0, 7) ?? appCurrentMonth();
}

/** Le jour courant d'une vue (#408) — même règle que `useCurrentMonth`. */
export function useToday(): string {
  return useDeviceToday() ?? appToday();
}
