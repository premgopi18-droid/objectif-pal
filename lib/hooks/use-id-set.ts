"use client";

import { useState } from "react";

/** L'ensemble, avec ou sans cet id — jamais muté, comme React l'attend. */
export function withId(ids: ReadonlySet<string>, id: string, isIn: boolean): ReadonlySet<string> {
  if (ids.has(id) === isIn) return ids;
  const next = new Set(ids);
  if (isIn) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Un ensemble d'ids pour les listes optimistes : les lignes sorties de l'écran
 * au tap (envies, emprunts), les gestes en vol (« Prolonger »). `add` et
 * `remove` se rejouent sans dommage.
 */
export function useIdSet(): readonly [ReadonlySet<string>, (id: string) => void, (id: string) => void] {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const add = (id: string) => setIds((previous) => withId(previous, id, true));
  const remove = (id: string) => setIds((previous) => withId(previous, id, false));
  return [ids, add, remove] as const;
}
