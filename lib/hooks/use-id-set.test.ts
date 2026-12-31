import { describe, expect, it } from "vitest";
import { withId } from "./use-id-set";

describe("withId", () => {
  it("ajoute et retire sans muter l'ensemble d'origine", () => {
    const empty: ReadonlySet<string> = new Set();
    const withA = withId(empty, "a", true);
    expect([...withA]).toEqual(["a"]);
    expect(empty.size).toBe(0);
    expect([...withId(withA, "a", false)]).toEqual([]);
    expect(withA.has("a")).toBe(true);
  });

  it("rend le même ensemble quand rien ne change : React ne re-rend pas", () => {
    const withA: ReadonlySet<string> = new Set(["a"]);
    expect(withId(withA, "a", true)).toBe(withA);
    expect(withId(withA, "b", false)).toBe(withA);
  });
});
