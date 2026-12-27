-- Les envies (#384) — correctif de la review #394 (M1).
--
-- Dans les with check de 20261228130000, « l'achat est du MÊME livre » s'écrivait
-- `p.book_id = book_id` : dans la sous-requête sur `purchases`, le `book_id` non
-- qualifié se résout sur `purchases` elle-même (la portée la plus proche), et le
-- prédicat devenait `p.book_id = p.book_id` — toujours vrai. On pouvait relier à
-- l'envie du livre Y son propre achat du livre X. Pas de fuite entre comptes
-- (« l'achat est à moi » tenait : `purchase_id` n'existe pas dans `purchases`),
-- mais l'invariant écrit était faux.
--
-- Toute colonne de la ligne protégée est désormais qualifiée par sa table
-- (`wishlist_items.…`) : la résolution ne dépend plus des colonnes des tables
-- interrogées. Couvert par le test d'isolation (achat d'un autre livre refusé).

drop policy "wishlist_items_insert_own" on public.wishlist_items;
drop policy "wishlist_items_update_own" on public.wishlist_items;

create policy "wishlist_items_insert_own" on public.wishlist_items
  for insert to authenticated with check (
    (select auth.uid()) = wishlist_items.user_id
    and exists (
      select 1 from public.books b
      where b.id = wishlist_items.book_id and b.user_id = (select auth.uid())
    )
    and (wishlist_items.purchase_id is null or exists (
      select 1 from public.purchases p
      where p.id = wishlist_items.purchase_id
        and p.user_id = (select auth.uid())
        and p.book_id = wishlist_items.book_id
    ))
  );

create policy "wishlist_items_update_own" on public.wishlist_items
  for update to authenticated using ((select auth.uid()) = wishlist_items.user_id) with check (
    (select auth.uid()) = wishlist_items.user_id
    and exists (
      select 1 from public.books b
      where b.id = wishlist_items.book_id and b.user_id = (select auth.uid())
    )
    and (wishlist_items.purchase_id is null or exists (
      select 1 from public.purchases p
      where p.id = wishlist_items.purchase_id
        and p.user_id = (select auth.uid())
        and p.book_id = wishlist_items.book_id
    ))
  );
