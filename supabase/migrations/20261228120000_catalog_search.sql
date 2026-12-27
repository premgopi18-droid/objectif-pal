-- La recherche catalogue (#383, epic #381, specs §4.20) : trouver un livre
-- sans code-barres. Cette migration pose la partie BASE :
--   1. la clé de recherche normalisée (minuscules, sans accents) ;
--   2. l'index trigramme sur les noms de séries GCD + la RPC de recherche ;
--   3. la RPC « connu dans l'app » sur le cache partagé des résolutions ;
--   4. les quotas : `catalog_search` par compte, `google_books_search_daily`
--      global (le sous-plafond de la recherche Google, pris sur les 900/j).
-- La valeur `open_library` de l'enum `metadata_source` vit dans la migration
-- suivante : ALTER TYPE … ADD VALUE ne s'utilise pas dans sa transaction.

create extension if not exists pg_trgm with schema extensions;

-- 1. La clé de recherche. unaccent est STABLE (son dictionnaire peut changer) ;
--    on l'enveloppe en IMMUTABLE, le patron documenté pour l'indexer — forme à
--    deux arguments, dictionnaire qualifié (même règle que journal_entries,
--    migration 20260815180000). Le dictionnaire ne change pas sans migration.
create or replace function public.catalog_search_key(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(value, '')));
$$;

-- Le motif LIKE d'un fragment : `\`, `%` et `_` échappés (l'échappement par
-- défaut de LIKE est `\`). Fait ICI et pas chez l'appelant : la RPC est
-- appelable par tout authentifié, elle ne fait confiance à personne.
create or replace function public.catalog_like_fragment(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select '%' || replace(replace(replace(value, '\', '\\'), '%', '\%'), '_', '\_') || '%';
$$;

-- 2. GCD : 124 950 séries, aucun index sur le nom — un parcours complet par
--    frappe (mesuré le 28/12/2026 : 33 à 288 ms limité à 10, 962 ms sans
--    limite). L'index trigramme sert le LIKE '%…%' sur la clé. Le chargement
--    mensuel (scripts/gcd-load.mjs) le recrée sur le staging (LIKE … INCLUDING
--    ALL) et lui rend ce nom canonique à la bascule.
create index if not exists gcd_series_search_key_trgm_idx
  on public.gcd_series using gin (public.catalog_search_key(name) extensions.gin_trgm_ops);

-- La recherche de séries GCD. Bornes ICI : 3 à 100 caractères après
-- normalisation, sinon rien. Les candidates sont classées sur le texte seul
-- (exact, puis préfixe, puis similarité trigramme), bornées à 50, PUIS
-- comptées : compter les fascicules de centaines de « Batman » coûterait.
create or replace function public.search_gcd_series(p_query text)
returns table (
  id bigint,
  name text,
  publisher text,
  year_began integer,
  language_id integer,
  issue_count integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  -- La clé et ses motifs, calculés UNE fois : des valeurs connues à
  -- l'exécution, que l'index trigramme sait servir (un motif recalculé par
  -- ligne ne le serait pas).
  needle text := public.catalog_search_key(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  contains_pattern text;
  prefix_pattern text;
begin
  if char_length(needle) not between 3 and 100 then
    return;
  end if;
  contains_pattern := public.catalog_like_fragment(needle);
  prefix_pattern := substr(contains_pattern, 2); -- « needle% » : le même échappement, sans le % de tête
  return query
    with candidates as (
      select s.id, s.name, s.publisher, s.year_began, s.language_id,
             public.catalog_search_key(s.name) as name_key
      from public.gcd_series s
      where public.catalog_search_key(s.name) like contains_pattern
      order by (public.catalog_search_key(s.name) = needle) desc,
               (public.catalog_search_key(s.name) like prefix_pattern) desc,
               extensions.similarity(public.catalog_search_key(s.name), needle) desc,
               s.id
      limit 50
    )
    select c.id, c.name, c.publisher, c.year_began, c.language_id,
           (select count(*)::integer from public.gcd_issues i where i.series_id = c.id)
    from candidates c
    -- Une série sans fascicule n'ouvrirait qu'une liste vide : elle ne prend pas de place.
    where exists (select 1 from public.gcd_issues i where i.series_id = c.id)
    order by (c.name_key = needle) desc,
             (c.name_key like prefix_pattern) desc,
             extensions.similarity(c.name_key, needle) desc,
             6 desc, -- le nombre de fascicules : la série principale avant ses dérivés
             c.id
    limit 10;
end;
$$;

revoke all on function public.search_gcd_series(text) from public, anon;
grant execute on function public.search_gcd_series(text) to authenticated;

-- 3. « Connu dans l'app » (fondu dans « Catalogue », décision de Prem du
--    28/12/2026) : le cache partagé des résolutions de sources (BnF, Google
--    Books, Metron, GCD enrichi) — 1 532 lignes, un parcours est négligeable.
--    Les SAISIES MANUELLES sont exclues : partagées pour qu'un rescan du même
--    code en profite (#55), elles ne doivent pas devenir découvrables par
--    titre — un membre a pu y taper n'importe quoi. Plusieurs mots = tous
--    requis, chacun dans le titre, la série ou les auteurs.
--
--    Cette exclusion ne vaut que si la table elle-même est fermée : la policy
--    de lecture d'origine (`barcode_cache_read`, `using (true)`) laissait tout
--    authentifié lire les saisies manuelles ET leur `created_by` par
--    PostgREST. Personne ne s'en sert — l'app lit et écrit le cache en
--    service-role seulement (lib/resolution/providers/cache.ts, scripts) — :
--    elle tombe, et la RPC n'est servie qu'au serveur, après session + quota.
drop policy if exists "barcode_cache_read" on public.barcode_cache;

create or replace function public.search_barcode_cache(p_query text)
returns table (
  barcode text,
  title text,
  series_name text,
  issue_number text,
  authors text,
  publisher text,
  page_count integer,
  published_date text,
  cover_url text,
  source public.metadata_source
)
language sql
stable
security invoker
set search_path = ''
as $$
  with needle as (
    select public.catalog_search_key(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'))) as key
  ),
  words as (
    select array_agg(public.catalog_like_fragment(word)) as patterns
    from needle, unnest(string_to_array(needle.key, ' ')) as word
    where word <> ''
  )
  select c.barcode, c.title, c.series_name, c.issue_number, c.authors, c.publisher,
         c.page_count, c.published_date, c.cover_url, c.source
  from public.barcode_cache c, needle, words
  where char_length(needle.key) between 3 and 100
    and c.source <> 'manual'
    and public.catalog_search_key(concat_ws(' ', c.title, c.series_name, c.authors)) like all (words.patterns)
  order by (public.catalog_search_key(c.title) = needle.key) desc, c.resolved_at desc
  limit 10;
$$;

revoke all on function public.search_barcode_cache(text) from public, anon, authenticated;
grant execute on function public.search_barcode_cache(text) to service_role;

-- 4a. Le quota PAR COMPTE de la recherche catalogue : une frappe (après le
--     debounce de 300 ms) ou un tap « Chercher plus loin » = un tick. 30/min :
--     la frappe d'un titre tient en quelques ticks ; une boucle, non. Patron
--     #174 : le seuil vit ICI. Fonction reprise telle quelle de
--     20260914100000_series.sql (section 6) + le nouveau kind.
alter table public.lookup_rate_limits drop constraint lookup_rate_limits_kind_check;
alter table public.lookup_rate_limits add constraint lookup_rate_limits_kind_check
  check (kind in ('lookup', 'cover_repair', 'friend_search', 'friend_request', 'cover_candidates', 'cover_share', 'series_write', 'catalog_search'));

create or replace function public.consume_action_quota(action_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  max_actions integer;
  window_seconds integer;
  current_count integer;
begin
  if caller is null then
    return false;
  end if;
  case action_kind
    when 'lookup' then
      max_actions := 60;
      window_seconds := 60;
    when 'cover_repair' then
      max_actions := 5;
      window_seconds := 60;
    when 'friend_search' then
      max_actions := 30;
      window_seconds := 60;
    when 'friend_request' then
      max_actions := 10;
      window_seconds := 60;
    when 'cover_candidates' then
      max_actions := 10;
      window_seconds := 60;
    when 'cover_share' then
      max_actions := 5;
      window_seconds := 60;
    when 'series_write' then
      max_actions := 30;
      window_seconds := 60;
    when 'catalog_search' then
      max_actions := 30;
      window_seconds := 60;
    else
      raise exception 'objectif-pal: quota inconnu "%"', action_kind;
  end case;
  insert into public.lookup_rate_limits as limits (user_id, kind, window_started_at, lookup_count)
  values (caller, action_kind, now(), 1)
  on conflict (user_id, kind) do update set
    lookup_count = case
      when now() - limits.window_started_at >= make_interval(secs => window_seconds) then 1
      else limits.lookup_count + 1
    end,
    window_started_at = case
      when now() - limits.window_started_at >= make_interval(secs => window_seconds) then now()
      else limits.window_started_at
    end
  returning limits.lookup_count into current_count;
  return current_count <= max_actions;
end;
$$;

-- 4b. Le sous-plafond GLOBAL de la recherche Google Books (review #376, I1) :
--     100 appels par jour pour toute l'app, CONSOMMÉ AVANT google_books_daily
--     (900/j) — la recherche ne peut jamais affamer le scan. Fonction reprise
--     telle quelle de 20260913120000_comic_vine_quota.sql + le nouveau kind.
create or replace function public.consume_global_quota(action_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_actions integer;
  window_seconds integer;
  current_count integer;
begin
  case action_kind
    when 'google_books_daily' then
      max_actions := 900;
      window_seconds := 86400;
    when 'metron' then
      max_actions := 15;
      window_seconds := 60;
    when 'comic_vine_hourly' then
      max_actions := 150;
      window_seconds := 3600;
    when 'google_books_search_daily' then
      max_actions := 100;
      window_seconds := 86400;
    else
      raise exception 'objectif-pal: quota global inconnu "%"', action_kind;
  end case;

  insert into public.global_action_quotas as quotas (kind, window_started_at, action_count)
  values (action_kind, now(), 1)
  on conflict (kind) do update set
    action_count = case
      when now() - quotas.window_started_at >= make_interval(secs => window_seconds) then 1
      else quotas.action_count + 1
    end,
    window_started_at = case
      when now() - quotas.window_started_at >= make_interval(secs => window_seconds) then now()
      else quotas.window_started_at
    end
  returning quotas.action_count into current_count;

  return current_count <= max_actions;
end;
$$;

revoke all on function public.consume_global_quota(text) from public, anon, authenticated;
grant execute on function public.consume_global_quota(text) to service_role;
