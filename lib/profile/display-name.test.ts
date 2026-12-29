import { describe, expect, it } from "vitest";
import { ANONYMOUS_DISPLAY_NAME, cardNameOf, DISPLAY_NAME_MAX_LENGTH, normalizeDisplayName } from "./display-name";

/** Le pseudo (#224) : montré aux autres — la normalisation est le garde-fou. */

describe("normalizeDisplayName", () => {
  it("trim et espaces internes réduits", () => {
    expect(normalizeDisplayName("  Léna   du plateau  ")).toEqual({ ok: true, value: "Léna du plateau" });
  });

  it("un pseudo ordinaire passe tel quel", () => {
    expect(normalizeDisplayName("Prem")).toEqual({ ok: true, value: "Prem" });
  });

  it("vide (ou blanc) = refusé", () => {
    expect(normalizeDisplayName("").ok).toBe(false);
    expect(normalizeDisplayName("   ").ok).toBe(false);
  });

  it("borné en longueur — la limite exacte passe, au-delà non", () => {
    expect(normalizeDisplayName("x".repeat(DISPLAY_NAME_MAX_LENGTH)).ok).toBe(true);
    expect(normalizeDisplayName("x".repeat(DISPLAY_NAME_MAX_LENGTH + 1)).ok).toBe(false);
  });
});

/** Le nom d'une carte image (#403) : jamais un nom par défaut non confirmé. */
describe("cardNameOf", () => {
  it("un pseudo confirmé s'écrit tel quel", () => {
    expect(cardNameOf({ display_name: "léna23", display_name_confirmed_at: "2026-12-29T10:00:00Z" })).toEqual({
      confirmed: true,
      name: "léna23",
    });
  });

  it("un nom jamais confirmé (le nom Google) n'est qu'une suggestion à confirmer", () => {
    expect(cardNameOf({ display_name: "Jeanne Martin", display_name_confirmed_at: null })).toEqual({
      confirmed: false,
      suggestion: "Jeanne Martin",
    });
  });

  it("profil illisible : le nom neutre, confirmé d'office — rien de personnel, rien à écraser", () => {
    expect(cardNameOf(null)).toEqual({ confirmed: true, name: ANONYMOUS_DISPLAY_NAME });
  });
});
