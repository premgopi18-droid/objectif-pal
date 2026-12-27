-- La recherche catalogue (#383) : OpenLibrary devient une SOURCE de fiche —
-- un résultat de recherche que ni la BnF ni Google Books ne connaissent garde
-- sa provenance au lieu de passer pour une saisie manuelle. Migration à part :
-- ALTER TYPE … ADD VALUE ne s'utilise pas dans la transaction qui l'ajoute.
alter type public.metadata_source add value if not exists 'open_library';
