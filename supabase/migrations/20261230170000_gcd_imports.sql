-- #360 — la trace des chargements du dump GCD : le « dernier dump chargé »
-- du contrôle de fraîcheur (`npm run gcd:refresh`) et du rappel trimestriel
-- (gcd-dump-reminder.yml).
--
-- Une table À PART, jamais une colonne de gcd_issues : le staging de
-- gcd-load.mjs naît par CREATE TABLE LIKE et la bascule remplace gcd_issues —
-- une trace dedans disparaîtrait à chaque chargement.

create table public.gcd_imports (
  id bigint generated always as identity primary key,
  -- La date du dump, lue dans le nom du fichier (AAAA-MM-JJ.db).
  dump_date date not null,
  loaded_at timestamptz not null default now(),
  -- Les comptes et le plus grand gcd_id DU DUMP (ses CSV), pas de la prod :
  -- au-delà de max_gcd_id, ce sont les fascicules insérés en direct (#308),
  -- que le dump suivant doit contenir.
  issue_count integer not null check (issue_count > 0),
  series_count integer not null check (series_count > 0),
  max_gcd_id integer not null check (max_gcd_id > 0)
);

comment on table public.gcd_imports is
  'Les chargements du dump GCD (#360), en ajout seul : le dernier donne la fraîcheur et le seuil des insertions en direct.';

create index gcd_imports_dump_date_idx on public.gcd_imports (dump_date desc, loaded_at desc);

-- Serveur seul : aucune policy, comme barcode_misses. Le script local et le
-- job lisent et écrivent en service role.
alter table public.gcd_imports enable row level security;

-- L'ajout seul, structurel : une trace ne se réécrit ni ne s'efface.
revoke update, delete, truncate on public.gcd_imports from anon, authenticated, service_role;

-- Le dump déjà en prod, chargé à la main le 06/12/2026 (l'heure n'a pas été
-- tracée) — chiffres relus dans ses CSV.
insert into public.gcd_imports (dump_date, loaded_at, issue_count, series_count, max_gcd_id)
values ('2026-12-01', '2026-12-06 12:00:00+01', 584222, 124950, 2889100);
