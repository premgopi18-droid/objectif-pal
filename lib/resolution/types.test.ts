import { describe, expect, it } from "vitest";
import { parseRetryAfter, sanitizePageCount } from "./types";

/**
 * Le zéro du monde réel (#154, vu en prod) : « 0 pages » d'une source n'est
 * pas un nombre de pages, c'est un inconnu — et il ne doit JAMAIS bloquer un
 * geste ni se figer dans le cache.
 */
describe("sanitizePageCount", () => {
  it("un entier positif passe tel quel", () => {
    expect(sanitizePageCount(368)).toBe(368);
  });

  it("0, négatif, décimal, null, undefined → inconnu (null)", () => {
    expect(sanitizePageCount(0)).toBeNull();
    expect(sanitizePageCount(-5)).toBeNull();
    expect(sanitizePageCount(12.5)).toBeNull();
    expect(sanitizePageCount(null)).toBeNull();
    expect(sanitizePageCount(undefined)).toBeNull();
  });
});

describe("parseRetryAfter (#361)", () => {
  it("des secondes, une date HTTP, ou rien", () => {
    expect(parseRetryAfter("30")).toBe(30_000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:30 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(30_000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT", Date.parse("Wed, 21 Oct 2026 07:29:00 GMT"))).toBe(0);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("bientôt")).toBeNull();
  });
});
