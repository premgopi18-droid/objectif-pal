-- L'emprunt en cours en rafale et dans la boîte de finition (#164, PR B).
--
-- Le retour de médiathèque, c'est cinq livres d'un coup, aucun commencé : la
-- rafale a besoin de l'intention « Emprunté — à lire » (la 5ᵉ, après own,
-- own_read, read, purchase), et la boîte de finition doit pouvoir la rejouer
-- (`recordLoan`) quand le scan ne s'est pas résolu — livre photographié sans
-- code-barres compris (#108).
--
-- La date d'emprunt a SA colonne : ce n'est ni une acquisition (`owned_since`,
-- que l'achat réutilise parce qu'un achat en est une) ni une fin de lecture
-- (`finished_at`). Facultative, comme dans `loans` (§4.13 : on n'invente pas
-- une date inconnue).
--
-- Pas de contrainte « borrowed_at seulement pour loan » : une valeur d'enum ne
-- s'utilise pas dans la transaction qui la crée. La capture serveur
-- (`addToScanInbox`) ne pose la date que pour l'intention qui la lit.
alter type scan_intent add value 'loan';

alter table public.scan_inbox add column borrowed_at date;

comment on column public.scan_inbox.borrowed_at is
  'La date d''emprunt d''une capture « Emprunté — à lire » (#164) — facultative, rejouée par recordLoan à la finition.';
