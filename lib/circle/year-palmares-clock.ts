import { appToday } from "@/lib/dates";
import { isInMonthClosingWindow } from "@/lib/scoring/closed-months";
import type { Month } from "@/lib/scoring/types";

/**
 * L'horloge de la page de la RÉTROSPECTIVE (#410) — côté serveur seulement.
 * Séparée de `year-palmares.ts`, que la page du cercle (composant client)
 * importe : la fenêtre de clôture tire le moteur des bilans, qui n'a rien à
 * faire dans son bundle (review #411).
 *
 * La story s'ouvre au jour de l'appareil (bannière de janvier, « Mes années »,
 * #408) : le 1ᵉʳ janvier à 00 h 30 à Paris, l'année est écoulée, alors que le
 * serveur (UTC) est encore le 31 décembre. Pendant ce trou, l'année se juge
 * écoulée et le palmarès se dérive au mois de PARIS dans l'état de la fenêtre
 * de clôture — décembre « en cours », jamais un classement sur onze mois ni un
 * écran absent —, mais le reveal reste jugé au mois UTC du SQL : on n'affiche
 * révélé aucun mois que le serveur ne sert pas. Hors du trou, les deux mois
 * coïncident et la fenêtre est celle du serveur. La page du cercle, elle,
 * reste toute en UTC (#214).
 *
 * Paris, pas l'appareil : un appareil plus à l'est (La Réunion, Nouméa) voit
 * la bannière quelques heures plus tôt, et l'écran « cercle » le rejoint à
 * minuit à Paris. Juger au fuseau le plus avancé (UTC+14) déclarerait l'année
 * écoulée dès le 31 à 11 h à Paris, pour tout le monde.
 */
export type YearPalmaresClock = {
  /** Le mois courant au fuseau de l'app (Paris) — l'année écoulée, le mois qui se clôt. */
  currentMonth: Month;
  /** Le mois courant du reveal SQL (UTC). Jamais en avance sur l'heure SQL : pris AVANT les requêtes (review #367). */
  revealCurrentMonth: Month;
  closingWindow: boolean;
};

export function yearPalmaresClock(now: Date): YearPalmaresClock {
  const currentMonth = appToday(now).slice(0, 7);
  const revealCurrentMonth = now.toISOString().slice(0, 7);
  // Paris n'est jamais en retard sur UTC : un écart, c'est le trou du 1ᵉʳ.
  return {
    currentMonth,
    revealCurrentMonth,
    closingWindow: currentMonth !== revealCurrentMonth || isInMonthClosingWindow(now),
  };
}

/** L'année est-elle écoulée pour la rétrospective — au jour de Paris, comme la bannière qui y mène ? */
export const isElapsedYear = (year: string, clock: YearPalmaresClock): boolean =>
  year < clock.currentMonth.slice(0, 4);
