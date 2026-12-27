-- #397 — Un code, une forme stockée : celle du routeur (`canonicalBarcode`).
--
-- zxing-cpp rend l'UPC-A sous sa forme EAN-13, avec un zéro de tête. Le routeur
-- (`classifyScannedCode`) le retire à la LECTURE (bibliothèque au scan, cache de
-- résolutions, GCD, pool de couvertures), mais les écritures stockaient le code
-- brut du scanner : le même livre vivait sous deux codes, et « déjà dans ta
-- bibliothèque » ratait les BD VO. Le code écrit désormais la forme du routeur ;
-- cette migration réécrit l'existant.
--
-- La règle du routeur, en SQL : 13 chiffres ou plus commençant par 0 (un ISBN,
-- 978/979, n'en commence jamais par là) → le premier chiffre tombe. Le motif
-- `'^0[0-9]{12,}$'` est répété dans chaque instruction : une fonction temporaire
-- dépendrait de la session du runner de migrations. Mesuré en prod le
-- 27/12/2026 : longueurs 13 et 18 seulement — 29 fiches, 14 lignes de boîte
-- (toutes supprimées), 2 entrées du cache partagé, 0 jumelle nulle part.
--
-- `cover_contributions` n'est PAS ici : sa contrainte lie le code au chemin du
-- fichier (`…/covers/shared/{barcode}/…`), la copie Storage se fait par le
-- script `covers:canonical-barcodes` (même PR).
--
-- Une jumelle (la forme imprimée déjà présente pour le même compte, supprimées
-- comprises : l'index unique les couvre) FAIT ÉCHOUER la migration plutôt que de
-- deviner laquelle garder — la fusion se fait alors à la main (§4.12).

do $$
begin
  if exists (
    select 1 from books b
    where b.barcode_raw ~ '^0[0-9]{12,}$'
      and exists (select 1 from books t where t.user_id = b.user_id and t.barcode_raw = substr(b.barcode_raw, 2))
  ) then
    raise exception 'books : un livre existe déjà sous la forme imprimée du code — fusion manuelle requise (#397)';
  end if;
  if exists (
    select 1 from barcode_cache c
    where c.barcode ~ '^0[0-9]{12,}$'
      and exists (select 1 from barcode_cache t where t.barcode = substr(c.barcode, 2))
  ) then
    raise exception 'barcode_cache : une entrée existe déjà sous la forme imprimée du code (#397)';
  end if;
end;
$$;

-- Le préfixe (12 chiffres, la série d'un UPC) suit le code : il portait le zéro.
update books
set barcode_raw = substr(barcode_raw, 2),
    barcode_prefix = left(substr(barcode_raw, 2), 12)
where barcode_raw ~ '^0[0-9]{12,}$';

-- La boîte de finition n'a pas d'index unique sur le code : rien à garder.
update scan_inbox
set barcode_raw = substr(barcode_raw, 2)
where barcode_raw ~ '^0[0-9]{12,}$';

-- Le cache partagé : la cascade le sonde sous la forme du routeur, ces entrées
-- (des saisies manuelles) n'étaient jamais relues.
update barcode_cache
set barcode = substr(barcode, 2)
where barcode ~ '^0[0-9]{12,}$';
