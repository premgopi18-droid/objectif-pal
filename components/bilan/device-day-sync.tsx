"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { deviceDayQuery } from "@/lib/bilan/routes";
import { useDeviceToday } from "@/lib/hooks/use-device-today";

/**
 * Le jour de l'APPAREIL rejoint le serveur (#333, item 11). Une vue calculée
 * côté serveur l'est au jour de l'app (Paris) : c'est déjà celui de l'appareil
 * presque toujours. Quand l'appareil est ailleurs (un autre fuseau autour de
 * minuit), ou quand minuit passe pendant que l'app dort en arrière-plan, ce
 * composant repose `?jour=` et le serveur recalcule — un aller-retour, rare.
 *
 * Si le serveur refuse le jour (une horloge déréglée, hors de tout fuseau),
 * l'URL le porte déjà et on n'insiste pas (`deviceDayQuery`) — pas de boucle,
 * la vue reste au jour de l'app.
 */
export function DeviceDaySync({ viewToday }: { viewToday: string }) {
  const deviceToday = useDeviceToday();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // La query du moment (pas celle du rendu) : un paramètre posé entre-temps est gardé.
    const query = deviceDayQuery(window.location.search, deviceToday, viewToday);
    if (query === null) return;
    router.replace(`${pathname}?${query}`, { scroll: false });
  }, [deviceToday, viewToday, pathname, router]);

  return null;
}
