import type { Database } from "@/lib/supabase/database.types";

type Tables = Database["public"]["Tables"];

/**
 * « Je possède » sur un livre qui a déjà une déclaration active (#378, review
 * #386) — pur, testé ; `recordOwnership` ne fait que l'exécuter.
 *
 *  - Déclaration CLOSE (don, revente) : « je l'avais donné, je le reprends ».
 *    Un nouvel épisode — l'épisode courant l'emporte, et la cession refermée
 *    devient sa frontière (`reopened_after`, #413). Déclaré maintenant s'il
 *    est SANS date (l'étagère d'avant : la règle #378 lit ce jour-là) ; daté
 *    après la cession, c'est la date qui l'ouvre, et le jour de déclaration
 *    reste celui de l'étagère close, qui le raconte encore (review #424).
 *  - Déclaration OUVERTE (le livre est lu, sinon le garde de doublon aurait
 *    refusé) : la déclaration d'origine RESTE. La remettre à maintenant
 *    effacerait la sortie de pile datée de chaque livre de l'étagère lu — un
 *    rescan en rafale de son étagère suffirait. La date d'acquisition n'est
 *    réécrite que si une nouvelle est donnée (jamais effacée par un `null`).
 */
type ExistingOwnership = Pick<Tables["ownerships"]["Row"], "owned_since" | "disposed_at">;
type OwnershipUpdate = Partial<Pick<Tables["ownerships"]["Row"], "owned_since" | "disposed_at" | "declared_at" | "reopened_after">>;

export type OwnershipRedeclarationPlan = { kind: "unchanged" } | { kind: "update"; values: OwnershipUpdate };

export function planOwnershipRedeclaration(
  existing: ExistingOwnership,
  ownedSince: string | null,
  nowTimestamp: string,
): OwnershipRedeclarationPlan {
  if (existing.disposed_at !== null) {
    const reopening = { owned_since: ownedSince, disposed_at: null, reopened_after: existing.disposed_at };
    const opensOnItsDate = ownedSince !== null && ownedSince > existing.disposed_at;
    return { kind: "update", values: opensOnItsDate ? reopening : { ...reopening, declared_at: nowTimestamp } };
  }
  if (ownedSince === null || ownedSince === existing.owned_since) return { kind: "unchanged" };
  return { kind: "update", values: { owned_since: ownedSince } };
}
