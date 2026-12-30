"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { deviceDayQuery } from "@/lib/bilan/routes";
import { useDeviceToday } from "@/lib/hooks/use-device-today";

/**
 * Le jour de l'APPAREIL rejoint le serveur (#333, item 11). Une vue calculée
 * côté serveur l'est au jour de l'app (Paris) : c'est déjà celui de l'appareil
 * presque toujours. Quand l'appareil est ailleurs (un autre fuseau autour de
 * minuit), ou quand minuit passe pendant que l'app dort en arrière-plan, ce
 * composant repose `?jour=` et le serveur recalcule — un aller-retour, rare.
 *
 * UNE tentative par jour d'appareil : si le serveur refuse le jour (une horloge
 * déréglée, hors de tout fuseau), on n'insiste pas — pas de boucle de
 * navigations, la vue reste au jour de l'app.
 */
export function DeviceDaySync({ viewToday }: { viewToday: string }) {
  const deviceToday = useDeviceToday();
  const router = useRouter();
  const pathname = usePathname();
  const attemptedDay = useRef<string | null>(null);

  useEffect(() => {
    // La query du moment (pas celle du rendu) : un paramètre posé entre-temps est gardé.
    const query = deviceDayQuery(window.location.search, deviceToday, viewToday, attemptedDay.current);
    if (query === null) return;
    attemptedDay.current = deviceToday;
    router.replace(`${pathname}?${query}`, { scroll: false });
  }, [deviceToday, viewToday, pathname, router]);

  return null;
}
