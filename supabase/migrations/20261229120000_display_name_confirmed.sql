-- #403 — Le pseudo CONFIRMÉ, distinct de l'entrée au cercle (specs §4.14, §4.15, §4.19).
--
-- À l'inscription, `display_name` vaut le nom Google complet ou le début de
-- l'email (trigger `handle_new_user`) : un nom SUBI. Le cercle le fait déjà
-- confirmer à son entrée (`circle_joined_at`), mais entrer au cercle rend aussi
-- le compte cherchable : ce n'est pas le prix à payer pour partager une carte.
-- `display_name_confirmed_at` dit seulement « ce nom, je l'ai choisi » — c'est
-- la condition pour qu'une carte image l'écrive.
--
-- Posé par les deux gestes qui CHOISISSENT un nom : l'entrée au cercle
-- (`joinCircle`) et l'enregistrement du pseudo (`updateDisplayName`, Profil et
-- feuille de partage). Jamais remis à nul : un nom choisi le reste.

alter table public.profiles add column display_name_confirmed_at timestamptz;

comment on column public.profiles.display_name_confirmed_at is
  'Jour où le titulaire a choisi ou confirmé son pseudo (#403). Nul = nom par défaut, jamais écrit sur une carte image.';

-- Rattrapage : entrer au cercle a toujours exigé de confirmer son pseudo.
-- Mesuré le 29/12/2026 : aucun compte hors cercle n'a modifié son nom par défaut.
update public.profiles
set display_name_confirmed_at = circle_joined_at
where circle_joined_at is not null
  and display_name_confirmed_at is null;
