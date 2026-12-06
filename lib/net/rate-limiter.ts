/**
 * Le débit d'un script de masse vers UNE source externe (#361).
 *
 * L'app fait un appel par geste ; un script en enchaîne des centaines. Le
 * 06/12/2026, le rattrapage des dates ne marquait de pause qu'après la BnF :
 * Google Books, appelé en rafale, coupait en 429 au bout de 100 à 180 appels.
 * Règle (consigne de Prem) : tout script qui martèle une source passe par ce
 * limiteur, une instance PAR source.
 *
 *  - un intervalle MINIMAL entre deux appels (mesuré du début de l'un au
 *    début du suivant : un appel lent ne retarde pas inutilement le suivant) ;
 *  - sur un refus de débit (429), une attente puis une reprise — l'attente
 *    demandée par la source (`Retry-After`) si elle la dit, sinon la nôtre,
 *    croissante ; au-delà, l'erreur remonte et le script décide (s'arrêter
 *    sur cette source, continuer sur les autres).
 *
 * L'horloge et l'attente sont injectées : testé sans attendre pour de vrai.
 */

import { setTimeout as defaultSleep } from "node:timers/promises";
import { HTTP_TOO_MANY_REQUESTS, ProviderUnavailableError } from "@/lib/resolution/types";

export type RateLimiterOptions = {
  /** L'écart minimal entre le début de deux appels, en millisecondes. */
  minIntervalMs: number;
  /** Les attentes successives après un 429 ; leur nombre = le nombre de reprises. */
  retryDelaysMs: readonly number[];
  /** Plafond d'un `Retry-After` : une source qui demande une heure, on la laisse tomber pour ce run. */
  maxRetryAfterMs?: number;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<unknown>;
};

const DEFAULT_MAX_RETRY_AFTER_MS = 120_000;

/** Un refus de DÉBIT (429) — l'attente le rattrape. Un quota épuisé chez nous ou un 5xx, non. */
export function isRateLimitRefusal(error: unknown): error is ProviderUnavailableError {
  return error instanceof ProviderUnavailableError && error.status === HTTP_TOO_MANY_REQUESTS;
}

export type RateLimiter = {
  /** Lance `operation` à son tour, et la reprend après un 429 tant que les attentes le permettent. */
  run<T>(operation: () => Promise<T>): Promise<T>;
};

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;
  let lastStartMs: number | null = null;

  async function waitForTurn(): Promise<void> {
    if (lastStartMs !== null) {
      const waitMs = lastStartMs + options.minIntervalMs - now();
      if (waitMs > 0) await sleep(waitMs);
    }
    lastStartMs = now();
  }

  return {
    async run<T>(operation: () => Promise<T>): Promise<T> {
      for (let attempt = 0; ; attempt += 1) {
        await waitForTurn();
        try {
          return await operation();
        } catch (error) {
          const ownDelayMs = options.retryDelaysMs[attempt];
          if (!isRateLimitRefusal(error) || ownDelayMs === undefined) throw error;
          const askedMs = error.retryAfterMs;
          if (askedMs !== null && askedMs > maxRetryAfterMs) throw error;
          await sleep(Math.max(ownDelayMs, askedMs ?? 0));
        }
      }
    },
  };
}
