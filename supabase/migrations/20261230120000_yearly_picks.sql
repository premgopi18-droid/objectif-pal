-- L'œuvre de l'année (#373, epic #369, specs §4.19) — la seule donnée
-- nouvelle de toute la rétrospective : un choix éditorial, facultatif,
-- modifiable, UN par année, parmi les coups de cœur des mois de l'année (la
-- candidature se vérifie dans l'action serveur, `lib/year-review/actions.ts`,
-- avec un message clair — comme la fin du mois d'une distinction mensuelle).
-- Privée en v1 : aucune RPC du cercle ne la sert.

create table yearly_picks (
  id uuid primary key default gen_random_uuid(),
  -- `on delete cascade` : la suppression de compte RGPD emporte l'élection.
  user_id uuid not null references profiles (id) on delete cascade,
  year smallint not null check (year between 2000 and 2100),
  reading_id uuid not null references readings (id),
  -- Le commentaire facultatif, borné comme tout texte libre (≤ 500 caractères).
  comment text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  -- Une œuvre de l'année par année, au maximum.
  unique (user_id, year)
);

-- La FK vers readings, indexée (même raison que monthly_picks_reading_idx).
create index yearly_picks_reading_idx on yearly_picks (reading_id);

alter table yearly_picks enable row level security;

-- Chacun ses lignes ; la lecture élue doit être À MOI (la garde de monthly_picks).
create policy "yearly_picks_select_own" on yearly_picks
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "yearly_picks_insert_own" on yearly_picks
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from readings r where r.id = reading_id and r.user_id = (select auth.uid()))
  );

create policy "yearly_picks_update_own" on yearly_picks
  for update to authenticated using ((select auth.uid()) = user_id) with check (
    (select auth.uid()) = user_id
    and exists (select 1 from readings r where r.id = reading_id and r.user_id = (select auth.uid()))
  );

-- Retirer l'œuvre de l'année : un choix éditorial se dédit sans trace (§4.4),
-- ce n'est pas de l'historique de lecture (la suppression douce de §7 protège
-- celui-là). Le DELETE est donc permis — sur ses propres lignes.
create policy "yearly_picks_delete_own" on yearly_picks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Le même geste manquait aux distinctions du MOIS : depuis 20260815100000
-- (FOR ALL scindé « sans delete »), `removeMonthlyPick` faisait un DELETE que
-- la RLS filtrait à 0 ligne — « Retirer » répondait « Distinction
-- introuvable ». Même règle que ci-dessus : une distinction se dédit (§4.4).
create policy "monthly_picks_delete_own" on monthly_picks
  for delete to authenticated using ((select auth.uid()) = user_id);
