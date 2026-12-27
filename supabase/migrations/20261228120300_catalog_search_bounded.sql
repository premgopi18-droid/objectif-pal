-- La recherche catalogue (#383), suite de la review de la PR #391.
--
-- 1. search_gcd_series à coût BORNÉ. La version 20261228120200 classait TOUTES
--    les séries trouvées : la clé normalisée (unaccent) se calculait sur chacune,
--    et un mot courant coûtait des secondes — mesuré en prod le 27/12/2026 :
--    « the » 1 928 ms (~20 600 séries), « man » 248 ms, « ... » 475 ms (aucun
--    trigramme : l'index GIN était parcouru en entier). Désormais :
--      - les préfixes par un index B-tree ORDONNÉ sur la clé (collation "C",
--        comparaison octet par octet) : le parcours s'arrête à 50 lignes, et
--        l'égalité exacte sort la première (une chaîne précède ses
--        prolongements) ;
--      - les « contient » par l'index trigramme, 200 lignes au plus, sans tri ;
--      - le classement sur ces 250 candidates au plus.
--    Mesuré sur le dump complet (PGlite, 121 308 séries) : the 158 → 4,6 ms,
--    batman 19 → 3,7 ms, « ... » 276 → 0,2 ms, les titres rares inchangés.
-- 2. Le nombre de fascicules est celui de GCD (`gcd_series.issue_count`, #301),
--    plus le compte des lignes de `gcd_issues` : une ligne par code-barres,
--    variantes comprises, surcomptait (The Eternals : 51 lignes pour 19 numéros)
--    face à « quel numéro ? », qui replie les variantes.
-- 3. Une requête sans trois lettres ou chiffres ne cherche rien (« ... »,
--    « 📚📚📚 »), dans les deux RPC. La borne haute passe à 200 APRÈS
--    normalisation : unaccent dilate certains caractères (œ → oe, … → ...),
--    une requête de 100 caractères acceptée par l'app ne doit pas rendre vide.
-- 4. Les deux fonctions utilitaires ne servent plus aux anonymes.
-- 5. `catalog_search_minute`, un plafond GLOBAL de politesse envers la BnF et
--    OpenLibrary : 120 recherches externes par minute pour toute l'app (le quota
--    par compte borne chacun, pas la somme).

-- 1. L'index des préfixes. Le chargement mensuel (scripts/gcd-load.mjs) le
--    recrée sur le staging (LIKE … INCLUDING ALL) et lui rend ce nom canonique
--    à la bascule, par correspondance de définition.
create index if not exists gcd_series_search_key_prefix_idx
  on public.gcd_series ((public.catalog_search_key(name) collate "C"));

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
  -- La clé et ses bornes, calculées UNE fois : des valeurs connues à
  -- l'exécution, que les deux index savent servir.
  needle text := public.catalog_search_key(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
  contains_pattern text;
  -- La borne haute des préfixes : la clé suivie du plus grand point de code.
  -- En collation "C", toute chaîne qui commence par la clé est dans
  -- [needle, upper_bound[ — et elle seule.
  upper_bound text;
begin
  if char_length(needle) > 200 or char_length(regexp_replace(needle, '[^[:alnum:]]', '', 'g')) < 3 then
    return;
  end if;
  contains_pattern := public.catalog_like_fragment(needle);
  upper_bound := needle || chr(1114111);
  return query
    with prefixed as (
      select s.id
      from public.gcd_series s
      where public.catalog_search_key(s.name) collate "C" >= needle
        and public.catalog_search_key(s.name) collate "C" < upper_bound
      order by public.catalog_search_key(s.name) collate "C", s.id
      limit 50
    ),
    containing as (
      select s.id
      from public.gcd_series s
      where public.catalog_search_key(s.name) like contains_pattern
      limit 200
    ),
    candidates as materialized (
      select s.id, s.name, s.publisher, s.year_began, s.language_id,
             coalesce(s.issue_count, 0) as issue_count,
             public.catalog_search_key(s.name) as name_key
      from public.gcd_series s
      where s.id in (select p.id from prefixed p union select c.id from containing c)
    )
    select c.id, c.name, c.publisher, c.year_began, c.language_id, c.issue_count
    from candidates c
    -- Une série sans fascicule chez nous n'ouvrirait qu'une liste vide.
    where exists (select 1 from public.gcd_issues i where i.series_id = c.id)
    order by (c.name_key = needle) desc,
             starts_with(c.name_key, needle) desc,
             extensions.similarity(c.name_key, needle) desc,
             c.issue_count desc, -- la série principale avant ses dérivés
             c.id
    limit 10;
end;
$$;

revoke all on function public.search_gcd_series(text) from public, anon;
grant execute on function public.search_gcd_series(text) to authenticated;

-- 3. Les mêmes garde-fous pour le cache partagé. Le reste est inchangé
--    (saisies manuelles exclues, tous les mots requis, service-role seul).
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
  where char_length(needle.key) <= 200
    and char_length(regexp_replace(needle.key, '[^[:alnum:]]', '', 'g')) >= 3
    and c.source <> 'manual'
    and public.catalog_search_key(concat_ws(' ', c.title, c.series_name, c.authors)) like all (words.patterns)
  order by (public.catalog_search_key(c.title) = needle.key) desc, c.resolved_at desc
  limit 10;
$$;

revoke all on function public.search_barcode_cache(text) from public, anon, authenticated;
grant execute on function public.search_barcode_cache(text) to service_role;

-- 4. Les fonctions utilitaires : à ceux qui cherchent (le client de session
--    pour GCD, le service-role pour le cache et les écritures du chargement).
revoke all on function public.catalog_search_key(text) from public, anon;
grant execute on function public.catalog_search_key(text) to authenticated, service_role;
revoke all on function public.catalog_like_fragment(text) from public, anon;
grant execute on function public.catalog_like_fragment(text) to authenticated, service_role;

-- 5. Le plafond global de politesse. Fonction reprise telle quelle de
--    20261228120000 (section 4b) + le nouveau kind.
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
    when 'catalog_search_minute' then
      max_actions := 120;
      window_seconds := 60;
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
