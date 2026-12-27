"use client";

import { useSyncExternalStore } from "react";
import { localToday } from "@/lib/dates";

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
