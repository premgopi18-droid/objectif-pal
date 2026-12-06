-- La date de parution (#357) — trier la PAL, la Biblio et le Journal par
-- date de sortie.
--
-- La date est celle de l'ÉDITION scannée, au plus près de sa mise en vente
-- (specs §5, ordre de préférence GCD on_sale_date → Metron store_date →
-- Google Books → GCD key_date → BnF). Stockée en ISO PARTIEL — `2023`,
-- `2023-10` ou `2023-10-18` selon ce que la source sait — jamais de jour
-- fabriqué. Le format se trie tel quel, lexicalement : c'est ce qui permet un
-- `order by` sans colonne de précision à côté.

-- 1. Le livre. Nullable : un livre sans date reste un livre (il trie en bas).
alter table public.books
  add column published_date text
  constraint books_published_date_format check (published_date ~ '^\d{4}(-\d{2}(-\d{2})?)?$');

-- 2. Le cache partagé : sans elle, un scan servi par le cache arrive sans date.
alter table public.barcode_cache
  add column published_date text
  constraint barcode_cache_published_date_format check (published_date ~ '^\d{4}(-\d{2}(-\d{2})?)?$');

-- 3. La date de MISE EN VENTE de GCD (la `key_date` déjà importée est une clé
--    de tri souvent calée sur la date de couverture, ~2 mois plus tard pour un
--    comics US). Texte brut du dump (`2025-05-00` possible) : la lecture côté
--    app réduit la précision. Remplie au prochain `npm run gcd:load` — le
--    staging naît par CREATE TABLE LIKE, il hérite de la colonne.
alter table public.gcd_issues add column on_sale_date text;

-- 4. Le Journal trie en SQL (paginé, #32 lot C) : la vue expose la date.
--    `create or replace view` n'ajoute de colonne qu'EN FIN de liste.
create or replace view journal_entries
with (security_invoker = true) as
select
  r.id,
  r.user_id,
  r.status,
  r.started_at,
  r.finished_at,
  r.rating,
  r.comment,
  r.created_at,
  case
    when r.status = 'reading' then 0
    when r.status = 'finished' and r.finished_at is not null then 1
    when r.status = 'abandoned' then 2
    else 3
  end as journal_rank,
  case when r.status = 'finished' then r.finished_at else r.started_at end as journal_date,
  to_char(coalesce(r.finished_at, r.started_at), 'YYYY-MM') as journal_month,
  b.id as book_id,
  b.title,
  b.series_name,
  b.issue_number,
  b.category,
  b.cover_url,
  b.page_count,
  -- Le texte cherchable (#222) — titre + série, normalisés comme l'aiguille.
  extensions.unaccent('extensions.unaccent'::regdictionary, lower(b.title || ' ' || coalesce(b.series_name, ''))) as search_text,
  b.published_date
from readings r
join books b on b.id = r.book_id
where r.deleted_at is null
  and b.deleted_at is null;

-- 5. La fusion de doublons (#100) : le livre conservé garde sa date, sinon
--    prend celle du fusionné — même règle `coalesce` que les autres faits.
--    Corps identique à 20260914100000_series.sql, une ligne en plus.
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
