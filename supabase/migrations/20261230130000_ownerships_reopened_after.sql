-- La frontière d'épisode d'une possession rouverte (#413, specs §4.13).
--
-- Les trois portes qui ROUVRENT une possession close (le rachat, « possédé,
-- déjà lu », la redéclaration) remettent `disposed_at` à null : la règle de
-- pile (`derivePileStatus`) ne voyait plus la frontière de l'épisode clos. Ses
-- acquisitions (les anciens achats, l'`owned_since` gardé par le rachat)
-- redevenaient celles de l'épisode courant : un livre acheté en 2020, donné en
-- 2025, emprunté et lu en mars 2026 puis racheté en septembre faisait de la
-- lecture d'emprunt une sortie de pile — alors qu'il n'était pas à soi.
--
-- `reopened_after` garde la DERNIÈRE cession refermée par une réouverture :
-- les acquisitions datées au plus tard ce jour-là appartiennent à l'épisode
-- clos (à date égale, la cession l'emporte — #162). Rien d'autre ne la lit.
--
-- Pas de rattrapage : l'ancien `disposed_at` des réouvertures passées est
-- écrasé, l'épisode d'origine ne se reconstruit pas (assumé, comme #387 —
-- cas rare, appartenance du jour intacte, seul l'historique des flux bouge).

alter table public.ownerships add column reopened_after date;

comment on column public.ownerships.reopened_after is
  'La dernière cession refermée par une réouverture (#413) : les acquisitions datées au plus tard ce jour-là appartiennent à l''épisode clos.';

-- merge_books : corps identique à 20261229130000_merge_books_current_declaration.sql,
-- à la frontière près. Une possession close fusionnée dans une ouverte, c'est
-- un épisode clos puis un épisode courant : la cession de la close devient
-- la frontière de l'ouverte (la plus tardive des deux si elle en avait une).
-- Deux ouvertes ou deux closes : la plus tardive des frontières existantes
-- (`greatest` ignore les NULL). `create or replace` garde le propriétaire et
-- les droits existants (revoke public/anon, grant authenticated — 20260720180000).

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
  -- #387 : l'acquisition et la déclaration de l'ÉPISODE COURANT, comme les
  -- portes de réouverture (#378) — une possession close ne prête ni sa vieille
  -- date d'acquisition ni son vieux jour de déclaration à l'ouverte : une
  -- lecture faite entre les deux, quand le livre n'était pas à soi, deviendrait
  -- une sortie de pile. `least` ignorant les NULL, une ouverte SANS date
  -- héritait aussi de la date de la close. Deux ouvertes (ou deux closes) : la
  -- plus ancienne fait foi. `disposed_at` est null dans les deux premières
  -- branches : la contrainte `ownerships_disposed_after_owned` tient.
  set owned_since = case
        when k.disposed_at is null and m.disposed_at is not null then k.owned_since
        when m.disposed_at is null and k.disposed_at is not null then m.owned_since
        else least(k.owned_since, m.owned_since)
      end,
      declared_at = case
        when k.disposed_at is null and m.disposed_at is not null then k.declared_at
        when m.disposed_at is null and k.disposed_at is not null then m.declared_at
        else least(k.declared_at, m.declared_at)
      end,
      -- La PREMIÈRE trace de la possession (review #412) : la rétrospective
      -- borne son stock à min(created_at, declared_at) (#388, review #406). La
      -- ligne conservée prend la création la plus ancienne des deux, sinon le
      -- résultat dépendrait de la fiche gardée — comme une réouverture ordinaire,
      -- qui garde la ligne (et son created_at) en remettant la déclaration à neuf.
      created_at = least(k.created_at, m.created_at),
      -- #413 : la frontière de l'épisode courant — la cession de la close
      -- quand l'autre est ouverte, sinon la plus tardive des existantes.
      reopened_after = case
        when k.disposed_at is null and m.disposed_at is not null then greatest(k.reopened_after, m.disposed_at)
        when m.disposed_at is null and k.disposed_at is not null then greatest(m.reopened_after, k.disposed_at)
        else greatest(k.reopened_after, m.reopened_after)
      end,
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
