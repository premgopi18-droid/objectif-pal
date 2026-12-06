import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "@/lib/resolution/types";
import { createRateLimiter, isRateLimitRefusal } from "./rate-limiter";

/** Une horloge factice : `sleep` avance le temps au lieu d'attendre. */
function fakeClock() {
  let time = 0;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: vi.fn(async (milliseconds: number) => {
      sleeps.push(milliseconds);
      time += milliseconds;
    }),
    advance: (milliseconds: number) => {
      time += milliseconds;
    },
    sleeps,
  };
}

const tooManyRequests = (retryAfterMs: number | null = null) =>
  new ProviderUnavailableError("Google Books", "HTTP 429", { status: 429, retryAfterMs });

describe("createRateLimiter — l'intervalle minimal", () => {
  it("le premier appel part tout de suite, les suivants attendent l'écart minimal", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 1000, retryDelaysMs: [], ...clock });
    await limiter.run(async () => "a");
    await limiter.run(async () => "b");
    await limiter.run(async () => "c");
    expect(clock.sleeps).toEqual([1000, 1000]);
  });

  it("un appel lent compte dans l'écart : pas d'attente en plus", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 1000, retryDelaysMs: [], ...clock });
    await limiter.run(async () => clock.advance(1500));
    await limiter.run(async () => "b");
    expect(clock.sleeps).toEqual([]);
  });
});

describe("createRateLimiter — le 429", () => {
  it("attend puis reprend, et rend le résultat de la reprise", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [5000, 30000], ...clock });
    const operation = vi.fn().mockRejectedValueOnce(tooManyRequests()).mockResolvedValueOnce("ok");
    expect(await limiter.run(operation)).toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
    expect(clock.sleeps).toEqual([5000]);
  });

  it("respecte un Retry-After plus long que notre attente", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [5000], ...clock });
    const operation = vi.fn().mockRejectedValueOnce(tooManyRequests(20_000)).mockResolvedValueOnce("ok");
    await limiter.run(operation);
    expect(clock.sleeps).toEqual([20_000]);
  });

  it("un Retry-After démesuré : l'erreur remonte sans attendre", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [5000], maxRetryAfterMs: 60_000, ...clock });
    await expect(limiter.run(async () => Promise.reject(tooManyRequests(3_600_000)))).rejects.toMatchObject({ status: 429 });
    expect(clock.sleeps).toEqual([]);
  });

  it("les reprises épuisées : l'erreur remonte", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [5000, 30000], ...clock });
    const operation = vi.fn(async () => Promise.reject(tooManyRequests()));
    await expect(limiter.run(operation)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(operation).toHaveBeenCalledTimes(3);
    expect(clock.sleeps).toEqual([5000, 30000]);
  });

  it("un quota épuisé chez nous (sans statut HTTP) ou un 5xx ne se reprend pas", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [5000], ...clock });
    const quota = vi.fn(async () => Promise.reject(new ProviderUnavailableError("Google Books", "quota global quotidien épuisé")));
    await expect(limiter.run(quota)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(quota).toHaveBeenCalledTimes(1);
    const serverError = vi.fn(async () => Promise.reject(new ProviderUnavailableError("BnF", "HTTP 503", { status: 503 })));
    await expect(limiter.run(serverError)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(serverError).toHaveBeenCalledTimes(1);
    expect(clock.sleeps).toEqual([]);
  });
});

describe("createRateLimiter — statuts repris et compte des tentatives (review #362)", () => {
  it("la BnF reprend ses 5xx passagers quand on le demande", async () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [2000], retryStatuses: [429, 503], ...clock });
    const operation = vi
      .fn()
      .mockRejectedValueOnce(new ProviderUnavailableError("BnF", "HTTP 503", { status: 503 }))
      .mockResolvedValueOnce("ok");
    expect(await limiter.run(operation)).toBe("ok");
    expect(clock.sleeps).toEqual([2000]);
  });

  it("onAttempt compte chaque tentative, reprises comprises — un tick de quota chacune", async () => {
    const clock = fakeClock();
    let attempts = 0;
    const limiter = createRateLimiter({ minIntervalMs: 0, retryDelaysMs: [1000, 1000], onAttempt: () => (attempts += 1), ...clock });
    const operation = vi.fn().mockRejectedValueOnce(tooManyRequests()).mockRejectedValueOnce(tooManyRequests()).mockResolvedValueOnce("ok");
    await limiter.run(operation);
    expect(attempts).toBe(3);
  });
});

describe("isRateLimitRefusal", () => {
  it("vrai sur un 429 typé seulement", () => {
    expect(isRateLimitRefusal(tooManyRequests())).toBe(true);
    expect(isRateLimitRefusal(new ProviderUnavailableError("X", "quota"))).toBe(false);
    expect(isRateLimitRefusal(new Error("HTTP 429"))).toBe(false);
  });
});
