-- À qui j'emprunte, et jusqu'à quand (#439, lot A de l'epic #438, specs §4.13).
--
-- Un emprunt ne disait ni À QUI ni JUSQU'À QUAND. Et « Lu — emprunt » ne
-- laissait aucune ligne d'emprunt : la source n'aurait pas eu où vivre. Désormais
-- TOUT emprunt est une ligne de `loans`, ouverte ou close :
--  - `lender_kind` + `lender_name` : la médiathèque ou la personne, et un nom
--    libre facultatif. Le cercle attend le lot C (consentement, #438) ;
--  - `due_at` : la date de retour prévue, facultative ;
--  - `reading_id` : la lecture que l'emprunt est devenu (« Je commence », la
--    reprise, « Lu — emprunt »). C'est ce lien que liront les Stats et la
--    rétrospective. Les anciens « Lu — emprunt » n'en ont pas : leur source
--    reste « non précisée », aucun rattrapage n'invente rien.
--
-- Rien de tout cela n'est un fait de pile : lib/scoring et lib/pal ne lisent
-- toujours pas cette table.

create type public.loan_lender_kind as enum ('library', 'person');

alter table public.loans
  add column lender_kind public.loan_lender_kind,
  add column lender_name text,
  add column due_at date,
  add column reading_id uuid references public.readings (id) on delete set null,
  -- Un nom sans source, non ; une source sans nom (« une médiathèque »), oui.
  -- Le nom est nettoyé et borné côté serveur, et ici.
  add constraint loans_lender_name_coherent check (
    lender_name is null
    or (lender_kind is not null and char_length(btrim(lender_name)) between 1 and 80)
  ),
  add constraint loans_due_after_borrowed check (due_at is null or borrowed_at is null or due_at >= borrowed_at),
  -- Seul un emprunt devenu lecture porte une lecture.
  add constraint loans_reading_when_started check (reading_id is null or end_reason = 'started');

create index loans_reading_id_idx on public.loans (reading_id) where reading_id is not null;

comment on column public.loans.lender_kind is 'La source de l''emprunt (#439) : médiathèque ou personne ; null = non précisé.';
comment on column public.loans.lender_name is 'Le nom libre de la source (#439), 1 à 80 caractères, jamais sans lender_kind.';
comment on column public.loans.due_at is 'La date de retour prévue (#439), facultative — de l''information, aucun flux ne la lit.';
comment on column public.loans.reading_id is 'La lecture que l''emprunt est devenu (#439) — end_reason = started.';

-- La lecture rattachée est une lecture DU MÊME LIVRE et DU MÊME COMPTE : la
-- clé étrangère seule laisserait un compte pointer vers la lecture d'un autre.
-- Les deux policies d'écriture sont recréées à l'identique, plus cette garde.
drop policy "loans_insert_own" on public.loans;
drop policy "loans_update_own" on public.loans;

create policy "loans_insert_own" on public.loans
  for insert to authenticated with check (
    (select auth.uid()) = loans.user_id
    and exists (
      select 1 from public.books b
      where b.id = loans.book_id and b.user_id = (select auth.uid()) and b.deleted_at is null
    )
    and (
      loans.reading_id is null
      or exists (
        select 1 from public.readings r
        where r.id = loans.reading_id and r.user_id = (select auth.uid()) and r.book_id = loans.book_id
      )
    )
  );
create policy "loans_update_own" on public.loans
  for update to authenticated using ((select auth.uid()) = loans.user_id) with check (
    (select auth.uid()) = loans.user_id
    and exists (
      select 1 from public.books b
      where b.id = loans.book_id and b.user_id = (select auth.uid())
    )
    and (
      loans.reading_id is null
      or exists (
        select 1 from public.readings r
        where r.id = loans.reading_id and r.user_id = (select auth.uid()) and r.book_id = loans.book_id
      )
    )
  );

-- La rafale pose la source et l'échéance une fois pour la session, et la boîte
-- de finition les rejoue (précédent : `borrowed_at`, 20261230160000).
alter table public.scan_inbox
  add column lender_kind public.loan_lender_kind,
  add column lender_name text,
  add column due_at date,
  add constraint scan_inbox_lender_name_coherent check (
    lender_name is null
    or (lender_kind is not null and char_length(btrim(lender_name)) between 1 and 80)
  );

-- « ♡ Je veux l'avoir » après un emprunt (#439) : l'envie dit d'où elle vient.
alter type public.wishlist_origin add value 'loan';

-- La fusion de doublons (§4.12) emporte la source et l'échéance. Corps identique
-- à 20261230150000_loans.sql, sauf la mise à jour des deux emprunts ouverts.
-- `create or replace` garde le propriétaire et les droits existants.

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
  merged_boundary date;
  keep_owned boolean;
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

  -- #413 (review #424) : la frontière de la ligne fusionnée, AVANT le transfert
  -- des achats (le début d'un épisode lit les achats de SA fiche). Le début de
  -- l'épisode courant d'une ligne : sa première acquisition après sa propre
  -- frontière — date déclarée ou achat actif. Une frontière candidate ne vaut
  -- que si elle PRÉCÈDE le début des épisodes qui deviennent l'épisode courant
  -- fusionné : sinon une acquisition connue basculerait dans l'épisode clos, et
  -- une entrée datée deviendrait une entrée sans date. Deux épisodes qui se
  -- chevauchent (l'ouverte commencée avant la cession de la close) forment une
  -- possession continue : pas de nouvelle frontière.
  --  - close + ouverte : la cession de la close, sinon la frontière de l'ouverte ;
  --  - deux ouvertes (ou deux closes) : la plus tardive des frontières qui
  --    précède les deux débuts, sinon la plus ancienne, sinon aucune.
  select case
      when k.disposed_at is null and m.disposed_at is not null then
        case when keep_episode.start is null or m.disposed_at < keep_episode.start
          then greatest(k.reopened_after, m.disposed_at) else k.reopened_after end
      when m.disposed_at is null and k.disposed_at is not null then
        case when merged_episode.start is null or k.disposed_at < merged_episode.start
          then greatest(m.reopened_after, k.disposed_at) else m.reopened_after end
      when least(keep_episode.start, merged_episode.start) is null
        or greatest(k.reopened_after, m.reopened_after) < least(keep_episode.start, merged_episode.start)
        then greatest(k.reopened_after, m.reopened_after)
      when least(k.reopened_after, m.reopened_after) < least(keep_episode.start, merged_episode.start)
        then least(k.reopened_after, m.reopened_after)
    end
    into merged_boundary
  from public.ownerships k
  cross join public.ownerships m
  cross join lateral (
    select least(
      case when k.owned_since > coalesce(k.reopened_after, '-infinity'::date) then k.owned_since end,
      (select min(p.purchased_at) from public.purchases p
        where p.book_id = keep_book_id and p.user_id = caller and p.deleted_at is null
          and p.purchased_at > coalesce(k.reopened_after, '-infinity'::date))
    ) as start
  ) keep_episode
  cross join lateral (
    select least(
      case when m.owned_since > coalesce(m.reopened_after, '-infinity'::date) then m.owned_since end,
      (select min(p.purchased_at) from public.purchases p
        where p.book_id = merge_book_id and p.user_id = caller and p.deleted_at is null
          and p.purchased_at > coalesce(m.reopened_after, '-infinity'::date))
    ) as start
  ) merged_episode
  where k.book_id = keep_book_id and k.user_id = caller and k.deleted_at is null
    and m.book_id = merge_book_id and m.user_id = caller and m.deleted_at is null;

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
  -- plus ancienne fait foi — parmi celles de l'épisode courant fusionné, après
  -- sa frontière (review #424) : une vieille date d'un épisode clos ne masque
  -- pas l'acquisition connue de l'autre ligne. `disposed_at` est null dans les
  -- deux premières branches : la contrainte `ownerships_disposed_after_owned`
  -- tient ; dans la dernière, chaque date retenue précède sa propre cession.
  set owned_since = case
        when k.disposed_at is null and m.disposed_at is not null then k.owned_since
        when m.disposed_at is null and k.disposed_at is not null then m.owned_since
        else coalesce(
          least(
            case when k.owned_since > coalesce(merged_boundary, '-infinity'::date) then k.owned_since end,
            case when m.owned_since > coalesce(merged_boundary, '-infinity'::date) then m.owned_since end
          ),
          least(k.owned_since, m.owned_since)
        )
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
      -- #413 : la frontière de l'épisode courant, calculée plus haut.
      reopened_after = merged_boundary,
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

  -- Le livre gardé est-il à soi, après le transfert des possessions et des
  -- achats ? La règle d'isInInventory (lib/library), écrite UNE fois ici pour
  -- les envies et les emprunts (#164).
  keep_owned := (
    exists (
      select 1 from public.ownerships o
      where o.book_id = keep_book_id and o.user_id = caller and o.deleted_at is null and o.disposed_at is null
    )
    -- Racheté après sa cession, ligne encore close : le filet #117, comme
    -- isInInventory (review #424).
    or exists (
      select 1 from public.ownerships o
      where o.book_id = keep_book_id and o.user_id = caller and o.deleted_at is null and o.disposed_at is not null
        and exists (
          select 1 from public.purchases p
          where p.book_id = keep_book_id and p.user_id = caller and p.deleted_at is null and p.purchased_at > o.disposed_at
        )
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

  update public.wishlist_items set closed_at = now(), close_reason = 'owned'
  where book_id = keep_book_id and user_id = caller and closed_at is null and deleted_at is null
    and keep_owned;

  -- Les emprunts en cours (#164) — même schéma que les envies :
  --   - deux emprunts ouverts : celui du livre gardé survit, avec la date
  --     d'emprunt la plus ancienne connue ; l'autre est supprimé en douceur ;
  --   - tous les emprunts du livre fusionné passent au livre gardé ;
  --   - le livre gardé à soi ferme l'emprunt ouvert (`acquired`) ; une lecture
  --     en cours le ferme aussi (`started`) : l'app suit la lecture.
  -- #439 : la source et l'échéance du survivant, complétées par celles du
  -- fusionné. La source se prend EN PAIRE (type + nom) : un nom de médiathèque
  -- ne passe pas sous une personne. L'échéance reste après la date d'emprunt
  -- retenue (la plus ancienne), contrainte `loans_due_after_borrowed`.
  update public.loans k
  set borrowed_at = least(k.borrowed_at, m.borrowed_at),
      lender_kind = coalesce(k.lender_kind, m.lender_kind),
      lender_name = case
        when k.lender_kind is null then m.lender_name
        else coalesce(k.lender_name, case when m.lender_kind = k.lender_kind then m.lender_name end)
      end,
      due_at = coalesce(k.due_at, m.due_at)
  from public.loans m
  where k.book_id = keep_book_id and k.user_id = caller and k.ended_at is null and k.deleted_at is null
    and m.book_id = merge_book_id and m.user_id = caller and m.ended_at is null and m.deleted_at is null;

  update public.loans set deleted_at = now()
  where book_id = merge_book_id and user_id = caller and ended_at is null and deleted_at is null
    and exists (
      select 1 from public.loans
      where book_id = keep_book_id and user_id = caller and ended_at is null and deleted_at is null
    );

  update public.loans set book_id = keep_book_id
    where book_id = merge_book_id and user_id = caller;

  update public.loans set ended_at = now(), end_reason = case when keep_owned then 'acquired'::public.loan_end_reason else 'started' end
  where book_id = keep_book_id and user_id = caller and ended_at is null and deleted_at is null
    and (
      keep_owned
      or exists (
        select 1 from public.readings r
        where r.book_id = keep_book_id and r.user_id = caller and r.deleted_at is null and r.status = 'reading'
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
