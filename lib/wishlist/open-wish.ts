/**
 * Une envie OUVERTE parmi les envies embarquées d'un livre (#384) — ni close,
 * ni supprimée. LE prédicat des embeds `wishlist_items (closed_at, deleted_at)`,
 * écrit une fois : le scan, les séries et la loupe posent la même question.
 */
export type WishEmbedRow = { closed_at: string | null; deleted_at: string | null };

export const isWishOpen = (wishes: readonly WishEmbedRow[] | null | undefined): boolean =>
  (wishes ?? []).some((wish) => wish.closed_at === null && wish.deleted_at === null);
