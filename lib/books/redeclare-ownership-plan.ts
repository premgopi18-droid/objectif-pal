import type { Database } from "@/lib/supabase/database.types";

type Tables = Database["public"]["Tables"];

/**
 * « Je possède » sur un livre qui a déjà une déclaration active (#378, review
 * #386) — pur, testé ; `recordOwnership` ne fait que l'exécuter.
 *
 *  - Déclaration CLOSE (don, revente) : « je l'avais donné, je le reprends ».
 *    Un nouvel épisode, déclaré maintenant — l'épisode courant l'emporte, et
 *    la cession refermée devient sa frontière (`reopened_after`, #413).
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
    return {
      kind: "update",
      values: { owned_since: ownedSince, disposed_at: null, declared_at: nowTimestamp, reopened_after: existing.disposed_at },
    };
  }
  if (ownedSince === null || ownedSince === existing.owned_since) return { kind: "unchanged" };
  return { kind: "update", values: { owned_since: ownedSince } };
}
