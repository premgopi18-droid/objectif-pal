import { describe, expect, it } from "vitest";
import { ALL_CATEGORIES, type BookCategory } from "@/lib/scoring/types";
import { topCategoryOf } from "./top-category";

const countsOf = (partial: Partial<Record<BookCategory, number>>) =>
  Object.fromEntries(ALL_CATEGORIES.map((category) => [category, partial[category] ?? 0])) as Record<BookCategory, number>;

describe("topCategoryOf — la catégorie reine (§4.19, partagée avec le palmarès #372)", () => {
  it("aucune lecture → pas de catégorie reine", () => {
    expect(topCategoryOf(countsOf({}))).toBeNull();
  });

  it("la plus lue l'emporte, même si elle rapporte moins", () => {
    expect(topCategoryOf(countsOf({ roman: 2, manga: 5 }))).toEqual({ category: "manga", count: 5, points: 5 });
  });

  it("à égalité de lectures, celle qui rapporte le plus au barème", () => {
    expect(topCategoryOf(countsOf({ manga: 3, bd: 3 }))?.category).toBe("bd");
  });

  it("à égalité de lectures ET de points, l'ordre du barème", () => {
    // omnibus et roman valent 5 : omnibus vient avant dans ALL_CATEGORIES.
    expect(topCategoryOf(countsOf({ roman: 2, omnibus: 2 }))?.category).toBe("omnibus");
  });
});
