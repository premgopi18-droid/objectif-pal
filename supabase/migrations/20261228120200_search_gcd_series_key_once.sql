-- La recherche de séries GCD (#383), réécrite après mesure en prod le
-- 27/12/2026 : la version de 20261228120000 recalculait la clé normalisée
-- (unaccent) plusieurs fois par ligne candidate — au filtre, puis à chaque
-- critère du tri. Sur les noms très partagés, c'était l'essentiel du temps
-- (« batman » : 2 416 séries trouvées par l'index en 3,5 ms, 179 ms au total).
-- Ici la clé est calculée UNE fois par ligne trouvée (CTE matérialisée), le tri
-- relit la colonne : batman 179 → 57 ms, spider-man 122 → 36 ms, asterix 76 →
-- 5 ms (EXPLAIN ANALYZE sur la prod). Même signature, mêmes résultats, mêmes
-- droits : un CREATE OR REPLACE.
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
  -- l'exécution, que l'index trigramme sait servir.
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
    with matches as materialized (
      select s.id, s.name, s.publisher, s.year_began, s.language_id,
             public.catalog_search_key(s.name) as name_key
      from public.gcd_series s
      where public.catalog_search_key(s.name) like contains_pattern
    ),
    candidates as (
      select m.*
      from matches m
      order by (m.name_key = needle) desc,
               (m.name_key like prefix_pattern) desc,
               extensions.similarity(m.name_key, needle) desc,
               m.id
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
