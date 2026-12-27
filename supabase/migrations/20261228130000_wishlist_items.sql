-- Les envies (#384, epic #381, lot 3 — specs §4.22).
--
-- Ce qu'on convoite, face à ce qu'on achète et à ce qu'on lit. Arbitré par
-- Prem le 27/12/2026 (specs §12) : UNE ENVIE EST UNE FICHE LIVRE — `book_id`
-- NOT NULL pointe sur une fiche créée par `findOrCreateBook`, jamais une envie
-- sans fiche. Elle est HORS INVENTAIRE : la fiche n'a ni achat, ni possession,
-- ni lecture, et `isInInventory` l'écarte de la Pile et de « Tous » sans
-- changement. Elle est HORS BARÈME : lib/scoring ne lit jamais cette table
-- (pas de trigger de version de faits, pas de rematérialisation du cercle —
-- « J'ai résisté » n'entre pas dans l'agrégat en v1, décision du 27/12/2026).
--
-- Une envie active par livre. Elle se CLÔT de trois façons, et la raison
-- compte : `purchased` (l'achat la fait entrer dans la pile, malus inchangé),
-- `owned` (« je le possède déjà », le cadeau reçu), `dropped` (« Retirer »,
-- que « Annuler » rouvre). `deleted_at` est la suppression douce d'une erreur
-- (fiche retirée, doublon fusionné), jamais un geste de liste.
--
-- Le compteur « J'ai résisté » (repérée dans le mois, pas achetée à la clôture)
-- se dérive des achats du livre, pas de la raison de clôture : un achat fait
-- hors de la liste, ou annulé ensuite, compte pour ce qu'il est.

create type public.wishlist_origin as enum ('scan', 'title_search', 'manual', 'release', 'import');
create type public.wishlist_close_reason as enum ('purchased', 'owned', 'dropped');

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Cascade aussi par le livre : la suppression RGPD du compte emporte tout,
  -- dans n'importe quel ordre de cascade.
  book_id uuid not null references public.books (id) on delete cascade,
  origin public.wishlist_origin not null,
  -- Le jour du geste, en date locale de l'appareil (comme tout fait daté, §7).
  wished_at date not null,
  closed_at timestamptz,
  close_reason public.wishlist_close_reason,
  -- L'achat qui l'a close, quand c'en est un.
  purchase_id uuid references public.purchases (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint wishlist_items_closure_coherent check ((closed_at is null) = (close_reason is null)),
  -- coalesce : une raison NULLE (envie ouverte) doit refuser l'achat — un check NULL passe.
  constraint wishlist_items_purchase_closes check (purchase_id is null or coalesce(close_reason = 'purchased', false))
);

-- UNE envie active par livre (ouverte et non supprimée) : rouvrir une envie
-- retirée ou en noter une nouvelle après un achat reste possible.
create unique index wishlist_items_active_book_idx
  on public.wishlist_items (user_id, book_id)
  where closed_at is null and deleted_at is null;

-- Le compteur du mois et le segment « Envies ».
create index wishlist_items_user_wished_idx on public.wishlist_items (user_id, wished_at);
create index wishlist_items_book_id_idx on public.wishlist_items (book_id);

alter table public.wishlist_items enable row level security;

create policy "wishlist_items_select_own" on public.wishlist_items
  for select to authenticated using ((select auth.uid()) = user_id);
-- Le with check vérifie aussi que le livre (et l'achat) référencés
-- APPARTIENNENT à l'utilisateur — même garde que readings/purchases/ownerships :
-- sans ça, un authentifié connaissant un UUID d'autrui pourrait s'y accrocher.
create policy "wishlist_items_insert_own" on public.wishlist_items
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
    and (purchase_id is null or exists (
      select 1 from public.purchases p where p.id = purchase_id and p.user_id = (select auth.uid()) and p.book_id = book_id
    ))
  );
create policy "wishlist_items_update_own" on public.wishlist_items
  for update to authenticated using ((select auth.uid()) = user_id) with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
    and (purchase_id is null or exists (
      select 1 from public.purchases p where p.id = purchase_id and p.user_id = (select auth.uid()) and p.book_id = book_id
    ))
  );
-- Pas de policy DELETE : suppression douce uniquement (§7).

-- La fusion de doublons (§4.12) emporte les envies. Corps identique à
-- 20261227120000_ownerships_declared_at.sql, plus le bloc « envies » :
--   - deux envies actives : la plus ANCIENNE survit (le repérage le plus tôt
--     fait foi pour « J'ai résisté »), l'autre est supprimée en douceur ;
--   - toutes les envies du livre fusionné passent au livre gardé ;
--   - le livre gardé possédé (achat ou possession ouverte) : son envie
--     active est close `owned` — c'est le cas du doublon au scan (S1, lot 3 bis).
--     « Possédé » suit la règle d'`isInInventory` : possession ouverte, ou achat
--     sans cession.
create or replace function public.merge_books(keep_book_id uuid, merge_book_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  keep_book public.books;
  merged_book public.books;
  merged_cover_wins boolean;
begin
  if keep_book_id = merge_book_id then
    raise exception 'UX: Un livre ne se fusionne pas avec lui-même';
  end if;

  select * into keep_book from public.books
    where id = keep_book_id and user_id = caller and deleted_at is null for update;
  if not found then
    raise exception 'UX: Livre conservé introuvable';
  end if;

  select * into merged_book from public.books
    where id = merge_book_id and user_id = caller and deleted_at is null for update;
  if not found then
    raise exception 'UX: Livre à fusionner introuvable';
  end if;

  if keep_book.barcode_raw is not null
     and merged_book.barcode_raw is not null
     and keep_book.barcode_raw <> merged_book.barcode_raw then
    raise exception 'UX: Ces deux livres ont des codes-barres différents : ce sont deux éditions, pas un doublon';
  end if;

  merged_cover_wins := keep_book.cover_chosen_at is null and merged_book.cover_chosen_at is not null;

  update public.readings set book_id = keep_book_id
    where book_id = merge_book_id and user_id = caller;
  update public.purchases set book_id = keep_book_id
    where book_id = merge_book_id and user_id = caller;

  update public.readings r set deleted_at = now()
  where r.user_id = caller
    and r.book_id = keep_book_id
    and r.status = 'finished'
    and r.deleted_at is null
    and exists (
      select 1 from public.readings survivor
      where survivor.user_id = caller
        and survivor.book_id = keep_book_id
        and survivor.status = 'finished'
        and survivor.deleted_at is null
        and survivor.finished_at is not distinct from r.finished_at
        and (survivor.created_at, survivor.id) < (r.created_at, r.id)
    );

  update public.ownerships k
  set owned_since = least(k.owned_since, m.owned_since),
      -- #378 : la déclaration la plus ancienne des deux fiches fait foi.
      declared_at = least(k.declared_at, m.declared_at),
      disposed_at = case
        when k.disposed_at is null or m.disposed_at is null then null
        else greatest(k.disposed_at, m.disposed_at)
      end
  from public.ownerships m
  where k.book_id = keep_book_id and k.user_id = caller and k.deleted_at is null
    and m.book_id = merge_book_id and m.user_id = caller and m.deleted_at is null;

  update public.ownerships set deleted_at = now()
  where book_id = merge_book_id and user_id = caller and deleted_at is null
    and exists (
      select 1 from public.ownerships
      where book_id = keep_book_id and user_id = caller and deleted_at is null
    );

  update public.ownerships set book_id = keep_book_id
    where book_id = merge_book_id and user_id = caller;

  -- Les envies (#384).
  update public.wishlist_items k
  set wished_at = least(k.wished_at, m.wished_at)
  from public.wishlist_items m
  where k.book_id = keep_book_id and k.user_id = caller and k.closed_at is null and k.deleted_at is null
    and m.book_id = merge_book_id and m.user_id = caller and m.closed_at is null and m.deleted_at is null;

  update public.wishlist_items set deleted_at = now()
  where book_id = merge_book_id and user_id = caller and closed_at is null and deleted_at is null
    and exists (
      select 1 from public.wishlist_items
      where book_id = keep_book_id and user_id = caller and closed_at is null and deleted_at is null
    );

  update public.wishlist_items set book_id = keep_book_id
    where book_id = merge_book_id and user_id = caller;

  update public.wishlist_items set closed_at = now(), close_reason = 'owned'
  where book_id = keep_book_id and user_id = caller and closed_at is null and deleted_at is null
    and (
      exists (
        select 1 from public.ownerships o
        where o.book_id = keep_book_id and o.user_id = caller and o.deleted_at is null and o.disposed_at is null
      )
      -- Acheté et pas cédé : la règle de possession d'isInInventory (lib/library).
      or (
        exists (
          select 1 from public.purchases p
          where p.book_id = keep_book_id and p.user_id = caller and p.deleted_at is null
        )
        and not exists (
          select 1 from public.ownerships o
          where o.book_id = keep_book_id and o.user_id = caller and o.deleted_at is null and o.disposed_at is not null
        )
      )
    );

  if keep_book.barcode_raw is null and merged_book.barcode_raw is not null then
    update public.books
      set barcode_raw = null, barcode_type = null, barcode_prefix = null
      where id = merge_book_id;
    update public.books
      set barcode_raw = merged_book.barcode_raw,
          barcode_type = merged_book.barcode_type,
          barcode_prefix = merged_book.barcode_prefix
      where id = keep_book_id;
  end if;

  update public.books
  set series_name  = coalesce(keep_book.series_name,  merged_book.series_name),
      series_id    = coalesce(keep_book.series_id,    merged_book.series_id),
      issue_number = coalesce(keep_book.issue_number, merged_book.issue_number),
      authors      = coalesce(keep_book.authors,      merged_book.authors),
      publisher    = coalesce(keep_book.publisher,    merged_book.publisher),
      page_count   = coalesce(keep_book.page_count,   merged_book.page_count),
      isbn         = coalesce(keep_book.isbn,         merged_book.isbn),
      published_date = coalesce(keep_book.published_date, merged_book.published_date),
      cover_url    = case when merged_cover_wins then merged_book.cover_url
                          else coalesce(keep_book.cover_url, merged_book.cover_url) end,
      cover_chosen_at = case when merged_cover_wins then merged_book.cover_chosen_at
                             else keep_book.cover_chosen_at end
  where id = keep_book_id;

  update public.books set deleted_at = now() where id = merge_book_id;
end;
$$;
