"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { BILAN_MONTH_PARAM, deviceDayQuery } from "@/lib/bilan/routes";
import { useDeviceToday } from "@/lib/hooks/use-device-today";

/**
 * Le jour de l'APPAREIL rejoint le serveur (#333, item 11). Une vue calculée
 * côté serveur l'est au jour de l'app (Paris) : c'est déjà celui de l'appareil
 * presque toujours. Quand l'appareil est ailleurs (un autre fuseau autour de
 * minuit), ou quand minuit passe pendant que l'app dort en arrière-plan, ce
 * composant repose `?jour=` et le serveur recalcule — un aller-retour, rare.
 *
 * `displayedMonth` (le Bilan) : le mois à épingler quand minuit passe en session.
 *
 * Si le serveur refuse le jour (une horloge déréglée, hors de tout fuseau),
 * l'URL le porte déjà et on n'insiste pas (`deviceDayQuery`) — pas de boucle,
 * la vue reste au jour de l'app.
 */
export function DeviceDaySync({ viewToday, displayedMonth }: { viewToday: string; displayedMonth?: string }) {
  const deviceToday = useDeviceToday();
  const router = useRouter();
  const pathname = usePathname();
  // Le PREMIER jour lu par l'appareil depuis le montage : le distinguer d'un
  // minuit franchi ensuite. Une valeur, pas un drapeau : le double effet du mode
  // strict relit le même jour et reste « premier ».
  const firstDeviceDay = useRef<string | null>(null);

  useEffect(() => {
    if (deviceToday === null) return;
    firstDeviceDay.current ??= deviceToday;
    // À l'ouverture, l'appareil hors de Paris s'ouvre sur SON mois ; un minuit
    // franchi ensuite épingle le mois affiché (#409, B1) — la vue ne saute pas.
    const pinned: Record<string, string> =
      displayedMonth !== undefined && deviceToday !== firstDeviceDay.current ? { [BILAN_MONTH_PARAM]: displayedMonth } : {};
    // La query du moment (pas celle du rendu) : un paramètre posé entre-temps est gardé.
    const query = deviceDayQuery(window.location.search, deviceToday, viewToday, pinned);
    if (query === null) return;
    router.replace(`${pathname}?${query}`, { scroll: false });
  }, [deviceToday, viewToday, displayedMonth, pathname, router]);

  return null;
}
