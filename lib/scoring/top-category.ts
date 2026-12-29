import { SCORING_SCALE } from "@/lib/scoring/scale";
import { ALL_CATEGORIES, type BookCategory } from "@/lib/scoring/types";

/**
 * La catégorie reine (§4.19) — UNE règle pour la rétrospective et le palmarès
 * du cercle (#372) : la plus lue ; à égalité, celle qui rapporte le plus au
 * barème ; puis l'ordre du barème. `null` sans aucune lecture.
 */
export type TopCategory = { category: BookCategory; count: number; points: number };

export function topCategoryOf(counts: Record<BookCategory, number>): TopCategory | null {
  let top: TopCategory | null = null;
  for (const category of ALL_CATEGORIES) {
    const count = counts[category];
    if (count === 0) continue;
    const points = count * SCORING_SCALE.pointsByCategory[category];
    // L'ordre du barème départage en dernier : `>` sur un parcours ordonné le garantit.
    if (top === null || count > top.count || (count === top.count && points > top.points)) {
      top = { category, count, points };
    }
  }
  return top;
}
