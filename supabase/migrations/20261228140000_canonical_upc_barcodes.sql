-- #397 — Un code, une forme stockée : celle du routeur (`canonicalBarcode`).
--
-- zxing-cpp rend l'UPC-A sous sa forme EAN-13, avec un zéro de tête. Le routeur
-- (`classifyScannedCode`) le retire à la LECTURE (bibliothèque au scan, cache de
-- résolutions, GCD, pool de couvertures), mais les écritures stockaient le code
-- brut du scanner : le même livre vivait sous deux codes, et « déjà dans ta
-- bibliothèque » ratait les BD VO. Le code écrit désormais la forme du routeur ;
-- cette migration réécrit l'existant.
--
-- La règle du routeur, en SQL : un code aux longueurs de zxing (13, 15 ou 18
-- chiffres : l'EAN-13, nu ou suivi d'un supplément de 2 ou 5) qui commence par 0
-- perd ce zéro. Une forme imprimée peut elle-même commencer par 0 (12, 14 ou 17
-- chiffres) : elle n'est jamais touchée (review #398, M1). Le motif est répété
-- dans chaque instruction : une fonction temporaire dépendrait de la session du
-- runner de migrations.
--
-- Mesuré en prod le 27/12/2026 : longueurs 13 et 18 seulement — 29 fiches, 14
-- lignes de boîte (toutes supprimées), 0 jumelle.
--
-- Pas ici :
--  - `barcode_cache` : ses 2 entrées à zéro de tête sont des saisies manuelles
--    SANS supplément. Rendues canoniques, leurs 12 chiffres désigneraient la
--    série (§5.1) et répondraient ce numéro-là pour tous les autres, au scan de
--    tout le monde. Elles restent mortes (jamais relues), et le cache d'une
--    saisie manuelle ne garde plus d'UPC sans supplément (review #398) ;
--  - `cover_contributions` : sa contrainte lie le code au chemin du fichier
--    (`…/covers/shared/{barcode}/…`), la copie Storage se fait par le script
--    `covers:canonical-barcodes` (même PR).
--
-- Une jumelle (la forme imprimée déjà présente pour le même compte, supprimées
-- comprises : l'index unique les couvre) FAIT ÉCHOUER la migration plutôt que de
-- deviner laquelle garder — la fusion se fait alors à la main (§4.12).

do $$
begin
  if exists (
    select 1 from books b
    where b.barcode_raw ~ '^0([0-9]{12}|[0-9]{14}|[0-9]{17})$'
      and exists (select 1 from books t where t.user_id = b.user_id and t.barcode_raw = substr(b.barcode_raw, 2))
  ) then
    raise exception 'books : un livre existe déjà sous la forme imprimée du code — fusion manuelle requise (#397)';
  end if;
end;
$$;

-- Le préfixe (12 chiffres, la série d'un UPC) suit le code : il portait le zéro.
update books
set barcode_raw = substr(barcode_raw, 2),
    barcode_prefix = left(substr(barcode_raw, 2), 12)
where barcode_raw ~ '^0([0-9]{12}|[0-9]{14}|[0-9]{17})$';

-- La boîte de finition n'a pas d'index unique sur le code : rien à garder.
update scan_inbox
set barcode_raw = substr(barcode_raw, 2)
where barcode_raw ~ '^0([0-9]{12}|[0-9]{14}|[0-9]{17})$';
