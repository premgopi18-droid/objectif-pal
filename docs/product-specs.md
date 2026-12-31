# Objectif PAL — Specs produit

> **Source de vérité du produit.** Toute décision prise en conversation atterrit ici.
> Dernière révision : 27/12/2026 — §4.11 reprise des cibles de l'objectif (#363) ; 17/09/2026 — §4.18
> internationalisation (décisions et lot d'hygiène).

---

## 1. Le produit

PWA mobile-first adossée à l'émission **Objectif PAL** (Prem & Léna), dont le sujet est la réduction de la PAL
(pile à lire).

**Objectif principal : répertorier mes lectures et en tirer des statistiques**, assez propres pour que je puisse
**donner mes chiffres à Léna pour l'émission**. Tout le reste est au service de ça.

Le geste central : je commence un livre → je scanne son code-barres → il entre dans mes lectures, classé dans la
bonne catégorie. À la fin du mois, l'app me sort le bilan que je lis à l'antenne.

- Langue UI : **français**. Langue du code : **anglais**. Internationalisation : décisions en **§4.18** (locale dans le profil, URL gelées, `next-intl`).
- **Solo au lancement**, mais **modèle de données multi-utilisateur dès le départ** (`user_id` partout, RLS
  activée) : brancher la comparaison Prem vs Léna plus tard ne doit demander aucune migration douloureuse.
  Horizon connu : **4-5 utilisateurs**.

### La vision, à terme

> **« Cette app sera le reflet de notre bibliothèque, de notre PAL et de nos stats de lecteurs — clairement,
> notre vie en tant que lecteurs. »**

Ce n'est pas une phrase de brochure : elle **contraint la conception**, et voici comment.

**1. Les données doivent survivre à l'app.** Dans cinq ans, le journal contiendra des années de lecture — il
devient irremplaçable, et le lock-in devient inacceptable. D'où l'export (§4.10) et la portabilité (§10), qui ne
sont pas du confort mais une **exigence de premier rang**. Corollaire : **rien n'est jamais supprimé en dur**.
Un livre retiré, une lecture effacée : on **marque**, on ne détruit pas.

**2. Le journal doit survivre au barème.** Le barème est une règle de jeu de l'émission — il changera peut-être.
Les lectures, elles, sont des **faits**, et ne doivent jamais être polluées par la façon dont on les compte.
C'est pour ça que **le score est toujours dérivé** et qu'aucune colonne `points` n'existe en base : le jour où le
barème change, **des années de lectures restent intactes**.

**3. Il manquera la possession.** On modélise « ce que j'achète » et « ce que je lis ». Une bibliothèque, c'est
plus large :

| Cas | Aujourd'hui |
|---|---|
| Posséder sans avoir lu | ✅ la PAL (`purchases` sans `readings`) |
| Avoir lu sans posséder (emprunt, médiathèque) | ✅ une lecture sans achat |
| **Posséder sans avoir acheté dans l'app** (les étagères d'avant) | ✅ **« je possède »** (§4.13, livré le 20/07/2026) |

Ce dernier cas, c'est **l'essentiel d'une vraie biblio**. L'action « **je possède** » (§4.13) permet de scanner une
étagère entière **sans que ça compte comme un achat du mois** (pas de −1, sinon le score plonge à −80). Livré le
**20/07/2026**, et la prédiction s'est vérifiée — c'est ce qui valide la conception : **une table de plus
(`ownerships`), deux gestes de plus**, rien à réécrire. Parce que `books` existe **indépendamment** de ce qu'on
fait du livre, et parce que la règle de pile n'était écrite qu'à **un seul endroit** (`lib/pal/derive-pal.ts`).

> **La seule précaution à prendre dès maintenant, et elle est gratuite — une question de vocabulaire.**
> La PAL, c'est **« ce que je possède et que je n'ai pas lu »**. Aujourd'hui on la calcule à partir des
> **achats**, faute de mieux. Le jour où la possession existera, **la définition ne changera pas** — seule la
> source s'élargira. Si on écrivait partout « la PAL = les achats non lus », il faudrait corriger **la stat
> centrale de l'émission dans six écrans**.

### Priorités

| Rang | Bloc | Pourquoi |
|---|---|---|
| **P0** | **Journal de lecture** (scan, catégorie, états, dates) + **achats** + **note et avis** + **bilan mensuel au barème** + analyses + **auth**, **PWA**, **export** | C'est le produit. Le bilan est le livrable ; le score n'est qu'une multiplication du décompte, il vient gratuitement avec. |
| **P1** | **Objectifs mensuels** (cible par catégorie, jauge, bonus +3) + **distinctions du mois** | Le jeu de l'émission, et l'habillage éditorial du bilan. Ne servent à rien sans données : on les branche quand P0 tourne. |
| **P2** | **Compétition** Prem vs Léna (comparaison mensuelle, « meilleur paliste » +5) | La **comparaison** arrive par les amis (§4.14, v1 spécifiée le 15/08/2026) ; seul le bonus +5 reste P2 — il touche au barème. |

**Conséquence : la saisie doit être irréprochable avant tout le reste.** Une stat ne vaut que ce que vaut le
journal. Scanner, classer et dater un bouquin doit être rapide et sans friction — c'est là qu'on met l'effort.

---

## 2. Catégories

Six catégories, exclusives. C'est la catégorie qui détermine les points.

| Catégorie | Code | Ce que c'est |
|---|---|---|
| Issue | `issue` | Un fascicule VO à l'unité (~20-30 p., pas d'ISBN, code-barres UPC-A) |
| Manga | `manga` | Un tome de manga |
| BD | `bd` | Un album franco-belge |
| Comics | `comics` | Un recueil VO (TPB) compilant plusieurs issues |
| Omnibus | `omnibus` | Un gros volume compilant plusieurs tomes ou arcs |
| Roman | `roman` | Un roman (texte, sans images) |

---

## 3. Barème

| Événement | Points |
|---|---|
| Issue terminée | **+0,5** |
| Manga terminé | **+1** |
| BD terminée | **+2** |
| Comics terminé | **+3** |
| Omnibus terminé | **+5** |
| Roman terminé | **+5** |
| Livre acheté et pas lu | **−1** |
| Objectif du mois atteint | **+3** |
| _Meilleur paliste du mois_ | _+5 — **parqué**, arrivera avec le mode multi (P2)_ |

> Le barème vit dans **une constante unique** (`lib/scoring/scale.ts`). Jamais recopié en dur ailleurs.

### Règles de calcul

1. **Les points sont crédités à la date de fin de lecture.** Un bouquin commencé en mars et terminé en avril
   rapporte ses points **en avril**. Commencer une lecture ne rapporte rien — c'est ce qui empêche de gonfler
   son score en ouvrant dix bouquins.
2. **Une lecture abandonnée rapporte 0 point.** Si elle est reprise et terminée plus tard, elle rapporte
   normalement, à sa date de fin.
3. **Malus achat : −1 immédiat, effaçable.** Tout livre acheté dans le mois retire 1 point dès l'enregistrement
   de l'achat. S'il est **terminé avant la fin du même mois**, le malus est annulé (et les points de lecture
   s'ajoutent normalement). À la clôture, il reste donc **−1 par livre acheté ce mois-là et non terminé**.
   - Acheté en mars, terminé en avril : le −1 de mars **reste acquis** (le mois est clos), et les points de
     lecture tombent en avril.
   - **Acheté alors qu'il a déjà été terminé un mois précédent** (racheter sa propre copie d'un livre lu en
     médiathèque…) : **pas de malus** — le malus punit ce qui fait grossir la pile à lire, et un livre déjà lu
     n'y entre pas. (Décision prise à l'implémentation du moteur, 13/07/2026.) La pile suit la même règle pour
     une **déclaration** « je possède » d'un livre déjà lu. À date égale, la fin l'emporte (déjà lu), sauf pour une
     lecture **commencée et finie le jour de l'acquisition** : achetée, lue et finie dans la journée, elle est
     passée par la pile (§4.13, #389). Le barème, compté au mois, n'en est pas changé. Une déclaration sans date d'un livre **pas encore
     lu**, terminé ensuite, est l'inverse : il attendait dans la pile, et sa lecture l'en sort (§4.13, #378).
   - **L'annulation est par livre, pas par achat** : deux exemplaires du même livre achetés le même mois, un
     seul lu → les deux malus s'annulent. Assumé (le cas est hors du geste réel) — à reconsidérer s'il se
     présente un jour.
4. **Objectif mensuel = un nombre de bouquins par catégorie.** Ex. « 3 mangas + 1 BD + 2 issues ». Le bonus
   **+3 est all-or-nothing** : toutes les cibles déclarées doivent être atteintes. Seules les lectures
   **terminées dans le mois** comptent.
5. **Score du mois** = points des lectures terminées dans le mois − achats du mois non terminés à la clôture
   + 3 si l'objectif est atteint.
6. **Les demi-points existent** (issue = 0,5) → le score est un **décimal**, jamais un entier. Tous les points
   sont des multiples de 0,5, donc exactement représentables en flottant : pas de piège d'arrondi.

---

## 4. Fonctionnalités

### 4.1 Scanner un bouquin (P0)

Détaillé en §5. En deux mots : un seul bouton, la caméra, et l'app se débrouille — le code-barres dit lui-même
s'il s'agit d'un ISBN ou d'un fascicule VO.

La **catégorie est proposée automatiquement** et reste **corrigeable en un tap**. La correction de l'utilisateur
fait foi, toujours.

#### L'intention du scan : le sélecteur à cinq gestes *(refonte #165, 28/07/2026)*

Un scan ne veut pas dire la même chose selon le moment — et les gestes n'ont **pas le même effet sur le
score**. Donc **l'app demande**, une fois le livre résolu. Depuis la refonte #165, la feuille d'actions est un
**sélecteur d'intention** : la fiche se vérifie d'abord (titre, catégorie, **date au libellé contextuel** —
« Commencé le », « Acheté le », « À moi depuis », « Terminé le »), puis **cinq intentions en cartes radio**, et
**UN bouton de validation dont le libellé répète l'intention choisie**. « Je commence » est pré-sélectionné :
le geste quotidien reste à un tap.

| Intention | Effet |
|---|---|
| **Je commence la lecture** | Crée une **lecture** (`reading`, `started_at` = aujourd'hui, modifiable). 0 point pour l'instant. **Ne fait que ça** : n'ajoute rien à la PAL ni à la Biblio — si le livre y est déjà, rien d'autre ne bouge *(décision du 28/07/2026)*. |
| **J'achète** | Crée un **achat** (`purchased_at` = aujourd'hui). **−1 point** immédiat, effaçable si terminé dans le mois. |
| **Je le possède déjà** | La possession de rattrapage (§4.13) — date facultative, aucun effet sur le score. |
| **Possédé, déjà lu** | Possession + lecture passée (§4.13) — date de fin facultative. |
| **Lu — emprunt** | Lecture seule, aucune possession (§4.13, #113) — **l'ancienne case à cocher est devenue une intention à part entière**. |

**Après le geste — retour immédiat au viseur** *(fluidité #332, 23/09/2026)* : plus d'écran de confirmation.
Le tap ramène au scanner tout de suite (le flux caméra est resté ouvert **en veille** pendant la feuille — la
reprise ne rejoue ni la permission ni l'autofocus), et un **toast** porte la confirmation (« Lecture
commencée ! », « Achat enregistré (−1, effaçable). », la mention de relecture) avec **une action** :
« Changer la couverture » — ou « 📷 Couverture » quand la cascade n'a rien trouvé — qui ouvre la feuille de
#275. Si le serveur refuse, la feuille se rouvre avec l'erreur (ou un toast ⚠️ si un autre scan a déjà pris
la main). **« Annuler » un achat n'est plus proposé au scan** : il vit à la Pile (« Je ne l'ai pas acheté »),
où il était déjà. L'app en arrière-plan coupe le flux caméra et le rouvre au retour.

Les règles d'ergonomie qui fondent la refonte : les cinq gestes sont **des égaux visibles d'un coup d'œil**
(plus de section secondaire, plus de case à effet de bord, plus de bouton au sens variable) ; le vocabulaire
est **celui de la rafale** (mêmes clés `ScanIntent` + `start`, verrouillé par test) ; « Je ne sais plus quand »
est **collée au champ date** et n'apparaît que quand la date est facultative (hauteur réservée : changer
d'intention ne fait jamais bouger la liste sous le doigt) ; chaque intention porte une **note** qui dit son
effet. La logique vit dans `components/scan/sheet-intents.ts` (pure, testée), la feuille ne fait que l'afficher.

**Le défaut de date des gestes de rattrapage** *(#254, 20/08/2026)* : sur les trois intentions à date
facultative (« Je le possède déjà », « Possédé, déjà lu », « Lu — emprunt »), « Je ne sais plus quand » est
**pré-cochée** — même défaut que la rafale (« je connais la date » décochée). Ces gestes racontent l'étagère et
les lectures **d'avant l'app** : leur vraie date est presque toujours inconnue, et le champ pré-rempli à
aujourd'hui fabriquait de fausses données en silence (constaté en prod : un inventaire d'étagère devenu
« +23 livres ce mois-ci », et une lecture passée datée d'aujourd'hui créditerait le mauvais bilan). Le cas
réel daté (cadeau reçu ce mois-ci, terminé hier) reste à un tap : décocher la case rend le champ date. Sur les
gestes à date obligatoire (« Je commence », « J'achète »), aujourd'hui reste le bon défaut.

Explicite, impossible de se tromper, et ça couvre le cas réel : acheter trois bouquins en librairie sans en
commencer aucun. Deviner à la place de l'utilisateur fausserait **la stat la plus importante de l'émission** (la
santé de la PAL).

Un livre acheté puis commencé plus tard : on rescanne, ou on le sort de la PAL en un tap — l'achat et la lecture
pointent le **même `book_id`**.

> **Ce choix n'est pas qu'ergonomique, c'est le découpage de l'app.**
> **Le scan ne fait qu'une chose : résoudre un livre.** Ce qu'on en fait est une **action**, choisie après.
> Aujourd'hui il y en a cinq ; demain la **wishlist** (scanner en librairie ce qu'on ne prend pas), les
> **favoris**, « **Emprunté — à lire** » (#164)… **ne seront qu'une carte de plus dans le même sélecteur** —
> aucune refonte, parce que résolution et intention sont déjà séparées.
> Si le scan signifiait « commencer une lecture », l'intention serait **codée en dur dedans**, et chaque nouvelle
> action demanderait de tout redécouper.
>
> **Règle qui va avec : une table par action** (`readings`, `purchases`, puis `wishlist_items`, `favorites`) —
> **pas** de table `events` générique. Plus verbeux, mais chaque action a ses propres champs (une lecture a des
> dates, un achat aura un prix, une wishlist une priorité) et une table fourre-tout finit toujours en sac de
> nœuds.

#### Terminer une lecture

C'est **le geste qui rapporte les points**, il doit être trivial : depuis la liste des lectures en cours, **un
tap** → `finished`, avec `finished_at` **pré-rempli à aujourd'hui mais modifiable** (on finit souvent un livre le
soir et on le déclare le lendemain).

### 4.2 Mes lectures — le journal (P0)

La liste de tout ce que je lis et ai lu :

- l'**état** : `reading` / `finished` / `abandoned` ;
- la **date de début** et la **date de fin** ;
- la catégorie, la série, le numéro de tome ;
- filtres par état, catégorie, série, mois.

Une lecture est une **entrée distincte du livre** : relire un bouquin crée une **nouvelle lecture** (et rapporte
à nouveau ses points), **sans créer un second livre**.

> **Règle d'unicité — un livre par code-barres et par utilisateur.** Rescanner un bouquin déjà connu ne crée
> **jamais** une deuxième entrée `books` : on réutilise l'existante (contrainte d'unicité sur
> `(user_id, barcode_raw)`). Sans cette règle, une relecture ou un double scan **dédoublerait silencieusement**
> la bibliothèque et fausserait toutes les stats par série et par éditeur.
> L'app doit d'ailleurs le **dire** : « tu l'as déjà — tu le relis ? »
> *(Décision du 19/07/2026, #35)* : la question est posée **avant** de créer la lecture, **inline sur la
> feuille d'actions** (pas un écran dédié) — le bandeau pose la question, le bouton devient « Oui, je le
> relis », « Annuler » est le non. L'info « déjà terminé » arrive avec le lookup bibliothèque (#10) : zéro
> aller-retour ajouté au geste central.

**L'abandon est un état à part entière, et il est réversible.** Une lecture abandonnée n'est **jamais
supprimée** : elle garde sa date de début, passe en `abandoned`, et rapporte 0 point.

| Transition | Effet |
|---|---|
| `reading` → `abandoned` | 0 point. |
| `abandoned` → `reading` | **Reprise** : la lecture repart. |
| `reading` ou `abandoned` → `finished` | Points crédités à `finished_at`. |
| `finished` → `reading` | **Correction d'une mauvaise manip** : la fin s'annule, `finished_at` s'efface (les points repartent avec elle), et l'événement reste journalisé comme les autres. (Ajoutée le 14/07/2026, vécue au premier test du journal.) |

**Chaque changement d'état écrit une ligne datée dans un journal en append-only** (`reading_events`), et **rien
n'est jamais effacé**. C'est la seule façon de tenir la promesse des stats : si la reprise effaçait la date
d'abandon, **on effacerait la preuve qu'il y a eu abandon** — et le « nombre de reprises » vaudrait
éternellement zéro.

Ce journal permet aussi les **cycles multiples** (lâcher un bouquin deux fois avant de le finir, ça arrive) et
donc de raconter : *« celui-là, je l'ai abandonné deux fois avant d'en venir à bout »*.

Deux stats en sortent : **le nombre d'abandons** et **le nombre de reprises** (les bouquins finis après avoir
été lâchés).

**Complétude avant tout** : il doit toujours être possible d'**ajouter une lecture à la main** (bouquin non
scannable) et de **corriger les dates après coup**.

**On démarre le journal à zéro** : pas de reprise des lectures antérieures à l'app (cf. backlog). Corollaire pour
le modèle de données : **aucune date n'est jamais forcée à « maintenant »** — `started_at` et `finished_at` sont
toujours librement saisissables, sinon l'import rétroactif deviendra impossible.

### 4.3 Note et avis (P0 pour la donnée)

Sans ça, l'app sait **ce que** je lis, **quand** et **combien** — mais pas **ce que j'en ai pensé**. Or c'est la
matière même de l'émission.

- **Note sur 5 étoiles**, **demi-étoiles permises** (donc 0,5 → 5). Le standard Babelio / SensCritique : assez
  fin pour classer, assez grossier pour ne pas se torturer sur 200 bouquins par an.
- **Commentaire libre** — la vraie matière : *« lâché deux fois avant de m'accrocher »*, *« le dessin sauve un
  scénario mou »*.
- Les deux sont **facultatifs** et **modifiables à tout moment**. Une lecture terminée sans note reste une
  lecture valide (elle rapporte ses points normalement).

> **La donnée entre dès le jour un, l'écran peut attendre.** Une note non capturée est **perdue pour toujours** —
> personne ne se souvient dans six mois de ce qu'il pensait du tome 4. Les champs existent donc dès la première
> version, même si l'interface qui les exploite arrive plus tard.

Ce que ça ouvre côté stats : **note moyenne** (par mois, par catégorie, par série, par éditeur), **mes meilleures
séries**, **les éditeurs qui me déçoivent**, et le classement de mes lectures.

### 4.4 Les distinctions du mois (P1)

Trois choix, **à la main**, dans le bilan mensuel — parce que ce sont des **choix éditoriaux**, pas des calculs :

| Distinction | Ce que c'est |
|---|---|
| **L'œuvre préférée du mois** | Pas forcément la meilleure note : celle qui a marqué. |
| **La bonne surprise** | Ce qu'on n'attendait pas et qui a retourné. |
| **La mauvaise surprise** | La déception, l'attente trahie. |

Chacune pointe une **lecture du mois** et accepte un **commentaire**. Elles s'affichent dans le bilan, à côté des
chiffres : ce qu'on lit à l'antenne, ce n'est pas qu'un décompte.

> **Pourquoi ça ne peut pas être automatique** : une base de données ne sait pas ce qu'est une *surprise*. Une
> surprise, c'est **l'écart entre ce qu'on attendait et ce qu'on a eu** — et l'attente n'est enregistrée nulle
> part. Un chef-d'œuvre attendu comme un chef-d'œuvre n'est pas une surprise.

> **Retirer une distinction** (30/12/2026, avec #373) : un choix éditorial se dédit **sans trace** — ce n'est pas de
> l'historique de lecture, que la suppression douce de §7 protège. La policy de DELETE manquait depuis le
> découpage du 15/08/2026 (`monthly_picks_delete_own`) : « Retirer » répondait « Distinction introuvable ».

> **Décisions du 18/07/2026** : les distinctions **entrent dans le texte copiable** du bilan, après le score
> (ce qu'on lit à l'antenne n'est pas qu'un décompte) ; et elles restent **posables/modifiables sur un mois
> passé** (le choix éditorial se fait souvent après la clôture, en préparant l'émission). L'objectif du mois,
> lui, reste figé dès le mois clos (§4.11) : il ne change pas le jeu après coup, les distinctions si — ce sont
> des mots, pas des points.

### 4.5 Statistiques & analyses (P0)

#### Le bilan du mois au barème — **l'écran principal, le livrable**

C'est **exactement ce que je donne à Léna**. Rien d'autre n'a cette priorité.

| Ligne | Contenu |
|---|---|
| Une ligne par catégorie | Nombre de bouquins **terminés** dans le mois |
| Achats non lus | Nombre de livres **achetés dans le mois et pas terminés** (le malus) |
| Total | Le score du mois, dérivé des lignes ci-dessus |

Les points ne sont qu'une multiplication de ces comptes par le barème : **le bilan et le score sont le même
écran.** Il doit être **copiable en un tap** (texte propre, lisible tel quel à l'antenne) et consultable pour
**n'importe quel mois passé**.

#### Les analyses (second rideau)

**Santé de la PAL** — *la stat centrale de l'émission*
- Entrées vs sorties : achats du mois contre lectures terminées du mois.
- **Solde de PAL** : elle fond ou elle grossit ? Courbe cumulée dans le temps.
- Taille de la PAL à date (possédés non lus).
- **Lectures hors PAL** : ce que j'ai lu sans le posséder (emprunts, médiathèque). Depuis #439, elles se
  **ventilent par source** : « 5 lectures hors PAL (5 emprunts — livres jamais possédés), dont 2 à la
  médiathèque et 1 prêtée par quelqu'un ». Le non précisé n'est pas nommé, et aucun nom de personne n'y figure.
  La source est celle de l'emprunt **rattaché** à la lecture (`loans.reading_id`, emprunt vivant) : un ancien
  « Lu — emprunt » compte sans source.

> **⚠️ Deux dénominateurs différents, à ne jamais confondre.**
> Un livre **lu mais non possédé** (emprunté à un pote, pris à la médiathèque) **compte pour les points, le
> volume et le rythme** — le barème récompense le fait de **finir** un bouquin, pas de le posséder.
> **Mais il ne compte PAS comme une sortie de PAL** : il n'y a jamais été. Le compter ferait dire à la courbe
> qu'on vide sa pile alors qu'elle n'a pas bougé — **on mentirait à l'antenne**.
>
> | Stat | Périmètre |
> |---|---|
> | Points, volume, rythme | **Toutes** les lectures |
> | Santé de la PAL (solde, courbe) | **Uniquement** les lectures de livres possédés — et **une sortie par livre** : sa **première** fin de lecture. Une relecture re-rapporte ses points (§4.2) mais ne re-vide pas la pile, le livre en était déjà sorti. (Décision du 14/07/2026, review de la vue PAL.) |
>
> **Implémentation aujourd'hui** : « possédé » = le livre a un `purchase`. Quand l'action « je possède »
> arrivera (§12), la source s'élargira **sans changer la définition** — c'est tout l'objet de la précaution de
> vocabulaire du §1.
>
> Bénéfice : ça fait apparaître **« combien je lis en dehors de ma pile »** — précisément le comportement qui
> fait grossir une PAL au lieu de la vider.

**Volume**
- Lectures terminées : ce mois-ci, cette année, au total — et le détail par catégorie.
- Pages lues (via le nombre de pages des métadonnées).
- Moyenne par mois, meilleur mois.

**Rythme**
- Durée moyenne d'une lecture (`finished_at − started_at`), par catégorie.
- Lectures en cours et depuis combien de temps (celles qui traînent).
- Abandons et reprises.

**Répartition**
- Par catégorie, par éditeur, par série.
- Séries en cours : combien de tomes lus, quel est le suivant.

**Goûts** (à partir des notes, §4.3)
- Note moyenne : du mois, de l'année, par catégorie.
- **Mes meilleures séries**, mes meilleurs éditeurs — et ceux qui me déçoivent.
- Classement de mes lectures.

#### Découpage P0 / P1 des analyses (décision du 17/07/2026)

Le **bilan du mois au barème** (ci-dessus) est fait et reste le livrable P0 n°1. Les **analyses second rideau**
n'ont pas toutes la même urgence ni le même coût, et surtout pas la même fiabilité de données — mesuré sur le
dump GCD (559 516 issues) : **éditeur 0 % de valeurs nulles**, **pages 27,6 % nulles** (utilisable, à condition
d'afficher « sur N livres où c'est connu »), catégorie/dates/notes 100 % (l'app les tient). On construit donc
d'abord les analyses **fiables et utiles même à faible volume**, on diffère celles qui ont besoin de volume ou
d'un arbitrage.

**P0 — stats essentielles** (à construire maintenant — dérivations pures sur une base désormais typée et testée,
même patron que le moteur de score) :
- **Santé de la PAL** : solde du mois (entrées/sorties), **courbe cumulée** de la pile dans le temps, taille à
  date, lectures hors PAL. (Réutilise le cœur `derivePileStatus` de `lib/pal/derive-pal.ts` — une sortie par
  livre, deux dénominateurs, cf. l'encadré ci-dessus.)
- **Volume** : lectures terminées (mois / année / total, et par catégorie), pages lues (là où `page_count` est
  connu).
- **Répartition** : par catégorie, par éditeur.
- **Goûts** : note moyenne (globale, du mois, de l'année, par catégorie).

**P1 — analyses avancées** (différées, avec leur raison) :
- **Rythme** : durée moyenne d'une lecture, « lectures qui traînent » (demande un seuil à décider), abandons /
  reprises (dépend de la lecture de `reading_events` et du correctif `occurred_at` — cf. audit #20).

  **Correctif `occurred_at` (étape 1/3 de #30, migration `20260719180000_reading_events_occurred_at.sql`).** Le
  trigger `append_reading_event` datait chaque événement à `now()`, ce qui faussait toute saisie rétroactive.
  `occurred_at` porte désormais la date **sémantique** de la transition :
  - vers `finished` → `finished_at` (la date qui date les points, §3, toujours renseignée) ;
  - **INSERT** vers `reading` → `started_at` (un vrai début, date saisie, rétroactive permise) ;
  - **UPDATE** vers `reading` → `now()` : reprise (abandoned → reading) ou réouverture (finished → reading) ;
    `started_at` n'est pas retouché par ces gestes (il date l'ancien début), et aucune colonne ne date la
    reprise, qui se fait toujours en direct ;
  - vers `abandoned` → `now()` : pas de date d'abandon au schéma (§7), et l'abandon se fait en direct.

  L'ordre **chronologique** des transitions reste porté par la clé `id` (monotone), `occurred_at` ne servant qu'à
  ranger un événement dans son mois. La forme de `reading_events` ne change pas. Accès en lecture :
  `lib/stats/reading-events.ts` (requête filtrée `user_id` + agrégation pure abandons/reprises par mois),
  consommé depuis l'étape 2/3 par `computeStats` (`rythme.eventsByMonth`).

  **Décisions produit du 19/07/2026 (étape 2/3 de #30), livrées avec le lot A et le lot C :**
  - **« Lectures qui traînent » : seuil de 60 jours** sans être terminées (une lecture encore `reading` dont le
    début remonte à plus de 60 jours ; le seuil est strict — pile 60 jours ne traîne pas encore). Affichage en
    **liste calme** (« Commencées il y a un moment »), jamais en alerte : l'app constate, elle ne culpabilise pas.
    Constante `STALLED_READING_DAYS` (`lib/stats/compute-stats.ts`), jamais recopiée dans la vue.
  - **Classement des séries et éditeurs (goûts avancés) : minimum 3 lectures NOTÉES** pour qu'une série ou un
    éditeur soit classé — sous ce seuil, une note isolée fabriquerait une « meilleure série » mensongère. Les
    lectures non notées ne comptent pas dans le seuil. Constante `MIN_RATED_READINGS_TO_RANK`.
  - **Durée d'une lecture** : mesurable seulement si `started_at` est connu ET antérieur ou égal à `finished_at` ;
    une saisie incohérente rejoint le dénominateur « lectures non datées » plutôt que de fabriquer une durée
    négative. Une lecture commencée et finie le même jour vaut 0 jour et compte.
  - **Tomes lus par série** : on compte les **livres** distincts ayant au moins une lecture terminée — une
    relecture ne fait pas apparaître un tome de plus.
  - **Moyenne de lectures par mois** : rapportée à **tous** les mois écoulés depuis la première lecture jusqu'au
    mois de référence, **mois vides compris** (les ignorer gonflerait la moyenne). Meilleur mois : à égalité, le
    plus **ancien**.
- **Répartition par série** + « Mes séries » (§4.17 : états, dette de série, à lire ensuite).

  **Séries en cours — historique (retiré par §4.17-5, lot C de #289, 14/09/2026).** Du 19/07/2026 au 14/09/2026,
  cette section croisait les tomes lus avec la numérotation GCD de notre import (mesuré alors : 82,0 % de numéros
  purement numériques, 11,9 % de `[nn]`, 96,1 % de séries françaises contiguës, 19,1 % avec doublons de variantes)
  et se taisait dans trois cas (numérotation inexploitable, trouée, tomes non tous reliés). Elle ne marchait que
  pour les livres GCD — jamais pour la BnF, donc jamais pour Léna. `lib/stats/series-catalog.ts` et sa requête
  bornée n'existent plus ; l'index `gcd_issues (series_id, number)` sert désormais à l'indice GCD vivant. La
  section **« Mes séries »** (tuiles En cours / À jour / Complètes / Tomes en dette, dette de série, à lire ensuite)
  vient de la dérivation §4.17 (`summarizeSeries`, pur, testé), chaque ligne ouvrant la fiche série.
- **Goûts avancés** : meilleures / pires séries et éditeurs, classement des lectures. (Bruités tant qu'il n'y a
  pas de volume.)
- Moyenne par mois, meilleur mois.

Tickets : moteur `lib/stats/` (P0), vue « Stats » (P0), analyses avancées (P1).

### 4.6 Achats (P0)

Enregistrer un achat (scan ou saisie) avec sa date. Il sert deux fois :
- il alimente la **PAL** (« acheté pas lu »), le solde entrées/sorties et **la ligne « achats non lus » du
  bilan** ;
- il déclenche le **malus −1**.

**Un achat ne se transforme jamais en lecture.** Quand on commence un livre acheté, on **crée une lecture** qui
pointe le **même `book_id`** — l'achat reste, la lecture s'ajoute. C'est ce qui permet de dire *« acheté le 3,
commencé le 17, fini le 24 »*, et de garder la PAL exacte : un livre acheté puis lu **sort** de la pile sans que
son achat disparaisse de l'historique.

Depuis la vue PAL, un tap sur un livre non lu = *« je le commence »*.

**Gestes groupés de la Pile (#256, décisions du 31/08/2026).** « Sélectionner » passe la vue en mode
sélection (cases sur les lignes, barre d'actions au-dessus de la nav). Deux gestes de lot, et une règle
commune : **on continue et on rapporte** — un refus (doublon, lecture en cours) n'annule jamais le reste du
lot, les échecs sont rapportés livre par livre.

- **« Marquer comme lus »** : une **date commune** pour tout le lot — les points tombent dans le bilan du
  mois choisi (§4.2) — ou **« lectures passées, date inconnue »** : sortie de pile sans toucher aucun mois,
  **0 point** (le principe de §4.13 : seuls les mouvements datés alimentent les flux — dater un rattrapage
  d'aujourd'hui fabriquerait un faux pic). Une lecture **en cours** est terminée à la date commune ; en mode
  « date inconnue », elle est refusée (pas de fin inconnue sur une lecture active, décision du 20/07/2026).
  Sur un livre de l'**étagère** (possédé sans date), la date décide (#378) :
  - une date commune postérieure à sa déclaration en fait une **sortie lue**, comptée dans son mois ;
  - une date commune d'avant la déclaration, ou du jour même, dit « déjà lu à la déclaration » : il n'a jamais été
    dans la pile. Les points restent au bilan du mois choisi (le barème ne lit pas la pile), sans sortie de pile
    comptée. C'est voulu : la lecture créée n'a pas de début, et un lot de l'étagère scannée le matin puis
    « lu aujourd'hui » est presque toujours un rattrapage paresseux, qu'une sortie comptée transformerait en
    faux pic. Seule une lecture **en cours** commencée le jour même et terminée ce jour-là est une sortie lue
    (#389). Même chose pour un livre **acheté** le jour même puis marqué lu en lot : ni entrée ni sortie, comme
    avant. Pour le compter, il faudrait inventer un début, qui fabriquerait des lectures « de 0 jour » dans la
    durée moyenne des Stats. Prem a délégué ce choix au plus logique, le 27/12/2026 ; on n'invente pas de date ;
  - « date inconnue » vaut correction (« je l'avais lu autrefois ») : il n'a jamais été dans la pile, et il quitte
    aussi le stock de départ.
- **« Je ne le possède plus »** : clôt la possession du lot, datée du jour (sortie par cession — du stock,
  jamais le flux du mois). **Confirmé avant d'agir**, et l'asymétrie est voulue : le geste **unitaire** reste
  sans confirmation (réversible) — c'est le lot qui multiplie la fausse manip, pas le geste.

Aucun quota sur les gestes groupés : les gestes unitaires équivalents n'en consomment pas (la RPC de quota ne
couvre que les actions coûteuses), le lot est borné et dédupliqué.

### 4.7 Score du mois (P0 — c'est le bilan)

Pas un écran à part : le score **est** le total du bilan. Décomposition visible (points de lecture, malus achats,
et plus tard bonus objectif) + historique des mois précédents. **Entièrement dérivé** du journal et des achats :
aucune saisie spécifique, aucun stockage de score.

**Ton année en direct** (#368, 29/12/2026). Sous le score du **mois en cours**, et là seulement, une ligne pour
moi seul : « Ton année 2027 : +14 pts — dont +4 pts ce mois-ci, provisoires » (en janvier, tout vient du mois en
cours : « tout est provisoire », invariable). C'est la somme des bilans de janvier au mois en cours, mois par mois, par le moteur existant
(`computeYearToDate`, `lib/scoring/year-to-date.ts`, pur et testé) — zéro règle de barème nouvelle, zéro
stockage : les mois clos y valent exactement leur bilan, le mois en cours ce qu'affiche le score au même instant.
- **« provisoire » est toujours dit** pour la part du mois en cours (un achat **du mois** la fait baisser, la lecture
  du livre avant la clôture la fait remonter ; un achat d'un mois clos garde son malus, §3) ; l'accord suit celui de « pt/pts » (`pluralNoun`, §4.18).
- **Elle suit en direct** les gestes du mois : elle lit les objectifs **optimistes** (#363), comme le score.
- **Sur un mois passé, elle disparaît** (v1) : les années passées vivent dans la carte de paliste, le cumul du
  cercle et la rétrospective (§4.19).
- **Jamais partagée** : absente du texte copiable, de la carte image (§4.15), du cercle et de la carte de paliste
  — le mois en cours reste secret pour le cercle (#243). En janvier, le total de l'année écoulée reste à la carte
  et au cercle (#366).
- Aucune requête nouvelle : le Bilan charge déjà tous les faits ; le mois en cours est celui de l'appareil.

**Le mois courant d'une vue est celui de l'appareil** (#408, 29/12/2026) — PAL et carte d'invité (le Bilan et les
Stats, calculés sur le serveur depuis #333, suivent la même règle par `?jour=`, ci-dessous). Au
rendu serveur et à l'hydratation, la date de l'appareil n'est pas encore connue : la vue rend le jour que **la page a
calculé au fuseau de l'app** (`appToday`, `lib/dates.ts`) et lui transmet en prop (`renderedToday`). Le client
hydrate donc avec la valeur exacte du serveur — aucun désaccord possible —, jamais l'horloge UTC du serveur (qui, le
1ᵉʳ entre minuit et 1 h — 2 h l'été — à Paris, rendait encore le mois précédent et cassait l'hydratation). Juste
après, la vue passe au jour de l'appareil (`useToday`, `useCurrentMonth`, `lib/hooks/use-device-today.ts`), relu
aussi quand l'app redevient visible. Le **mois affiché du Bilan ne saute pas** : un appareil hors de Paris à la
frontière s'ouvre sur son propre mois (`openingBilanMonth`, `?mois=` prioritaire), mais un minuit franchi en pleine
session ne fait pas sauter la vue — le mois regardé reste affiché et devient un mois clos. Les dates initiales des feuilles (scan, rafale, envies, lecture groupée) ne se montent qu'après un geste, côté
client : elles lisent l'appareil. La rétrospective et le cercle restent au mois UTC, celui du reveal SQL (#214).

**Les Stats se calculent sur le serveur** (#333 item 11, 30/12/2026). La vue est un composant serveur : le moteur
(`computeStats`) tourne une seule fois, et le navigateur ne reçoit plus les livres, seulement le rendu et les points
de la courbe. Sur un parc synthétique de 500 livres, les props sérialisées passaient de 160 à 230 Ko (selon le
jeu) ; le rendu fait environ 25 Ko (estimation sur le HTML, pas le flux RSC lui-même). Le bundle
de `/bilan` perd 24 Ko. Le jour de l'appareil reste la règle : si le jour de l'appareil diffère de celui que la vue a
rendu (autre fuseau à minuit, ou minuit passé pendant que l'app dormait), `DeviceDaySync` le renvoie au serveur par
`?jour=YYYY-MM-DD` et la vue est recalculée — un aller-retour, rare. Le serveur ne croit ce jour que s'il est un
« aujourd'hui » possible quelque part sur Terre, d'UTC−12 à UTC+14 (`viewDayOf`, `lib/dates.ts`) ; sinon il
retombe sur le jour de l'app ; l'URL portant déjà ce jour, l'appareil ne le renvoie pas (pas de boucle, même au
rechargement). La bascule Bilan ↔ Stats garde `?jour=` (`keptParams` de `SegmentNav`) : revenir aux Stats ne rend
pas deux fois.

**Le Bilan aussi** (#333 item 11, PR B, 30/12/2026). La page charge toujours tous les faits — c'est le contrat du
moteur (l'annulation du malus regarde les mois précédents), et la synchro des mois clos en a besoin — mais seul le
mois AFFICHÉ descend au navigateur : `deriveBilanMonthView` (`lib/bilan/month-view.ts`, pure) y calcule le bilan,
le cumul de l'année (mois en cours seulement), « J'ai résisté », les candidates et les lignes des distinctions et
l'annonce de la rétrospective, au jour de la vue. Sur 500 lectures synthétiques, les props passent d'environ 290 Ko
à environ 5 Ko. **Changer de mois est une navigation d'URL** (`?mois=`, `replace`, sans défilement) : le titre
suit au tap (`useOptimistic`), le contenu quitté s'atténue après 150 ms, comme une bascule de volet, et devient
inerte (le titre annonce déjà le mois suivant : un partage ou un objectif posé là serait un contresens) ; le reste
de la query (`?jour=`) est gardé. L'objectif posé au tap reste instantané : le client rejoue le bilan servi sous
l'objectif optimiste (`withObjective`, `lib/scoring/monthly-report.ts` — prouvé égal au bilan recalculé) et le
cumul de l'année sous ce score (`withCurrentMonthTotal`). **Le mois affiché s'épingle dans l'URL** (`?mois=`, par
`history.replaceState`, sans aller-retour — `bilanMonthPinQuery`) dès que l'appareil et la vue sont d'accord sur
le jour : un appareil hors de Paris s'ouvre donc d'abord sur son mois, et aucun rendu serveur ultérieur — la
revalidation après un geste, le nouveau jour envoyé après minuit — ne fait plus sauter la vue (#409, B1).
Contrepartie assumée : la page rechargée un autre mois rouvre le mois épinglé ; l'onglet du Bilan mène toujours au
mois courant.

### 4.8 Authentification (P0)

**Connexion Google (OAuth), via Supabase Auth.** Un bouton, un tap, pas de mot de passe à retenir.

> **Piège vécu sur BoxBox, à ne pas remanger** : si l'URL de redirection est figée dans une variable
> d'environnement (`NEXT_PUBLIC_SITE_URL`), **le login depuis une preview renvoie sur la prod**. Il faut
> construire le `redirectTo` à partir de l'**origine réelle de la requête**, pas d'une constante — sinon on ne
> peut plus tester un flux authentifié ailleurs qu'en production.

### 4.9 L'app est une PWA (P0)

Ce n'est pas cosmétique : sans ça, pas d'icône sur l'écran d'accueil et un accès caméra bancal.

- `manifest.json` (nom, icônes, `display: standalone`, thème).
- Service worker minimal (coquille applicative en cache — **pas** de synchronisation hors ligne au lancement,
  cf. TBD).
- Icônes et splash, `theme-color`.
- HTTPS obligatoire pour la caméra — fourni par l'hébergeur.

### 4.10 Export de mes données (P0)

Un bouton « exporter » qui sort **tout** — livres, **possessions** (§4.13), **scans à finaliser** (la boîte
de finition, §4.13), lectures (**notes et commentaires compris**), historique des
changements d'état, achats, objectifs, distinctions — en **JSON et CSV**.

Deux raisons, et la seconde est la vraie :
1. Sortir des chiffres pour l'émission dans un tableur si l'envie prend.
2. **Ne jamais être prisonnier de l'app.** Mes données sont à moi et je peux partir avec — c'est la même
   exigence que la portabilité de l'infra (§10).

### 4.11 Objectif du mois (P1)

- Un objectif par mois : une **cible chiffrée par catégorie** (0 = catégorie non visée).
- Jauge de progression par catégorie + état global.
- Modifiable tant que le mois est en cours.
- Bonus **+3 all-or-nothing**, ajouté au total du bilan.
- **Reprendre les cibles** (#363, décisions du 27/12/2026, variante B du proto
  `docs/protos/proto-objective-copy.html`) : tant que le mois en cours n'a **pas d'objectif**, l'état vide
  montre en pastilles les cibles du **dernier objectif déclaré**, pas forcément M-1 (un mois oublié ne fait
  pas perdre les cibles d'avant), avec son mois en clair (« Comme en décembre 2026 »). **Un tap** sur
  « Reprendre ces cibles » les enregistre telles quelles. C'est optimiste : jauges et score suivent tout de
  suite. Un toast « Annuler » (5 s) retire l'objectif repris, et « Modifier » reste là juste après.
  « Autre objectif » ouvre l'éditeur vide. Rien sur un mois passé, rien quand aucun objectif n'a jamais été
  posé. Pas de reprise automatique ni de rappel de début de mois : hors périmètre.

### 4.12 La Bibliothèque — tous les livres (issue #49, décisions du 19/07/2026)

Le journal et la PAL sont des **projections** (les livres à travers leurs lectures / leurs achats) ; la
Bibliothèque montre la table `books` elle-même — y compris les livres **sans aucune trace active**,
invisibles ailleurs (l'angle mort qui a motivé le ticket).

- **7ᵉ onglet de la nav** (« Biblio ») — tranché contre l'entrée cachée dans le Profil : libellés courts.
  **Remplacé le 19/07/2026** par la refonte design : nav **5 onglets** (Journal · Biblio · Scanner au
  centre · Bilan · Profil), la PAL devient un segment de la Biblio, les Stats un segment du Bilan —
  voir `docs/design-specs.md`.
- **v1** : liste (vignette, titre, sous-titre, badge d'état), **recherche en mémoire** titre/série
  (insensible casse et accents — sur l'appareil, sur toute la liste, rendue par fenêtres de 50 : §8, #333), tri « récents / A→Z », et les **gestes existants** : « je commence », photo de
  couverture (#33/#47). L'édition des métadonnées reste au rescan **(v1 livrée — voir la puce « à
  construire » ci-dessous, qui la remplace)**.
- **Badge d'état** (priorité) : En cours > Lu > Dans la PAL (possédé non lu — l'abandon n'en sort pas,
  §4.6) > Abandonné > **Sans activité** (l'angle mort, enfin visible).
- **Édition de fiche** (issue #100, livrée le 20/07/2026) : **formulaire complet** depuis la Biblio — titre,
  série, numéro, auteurs, éditeur, pages, catégorie. Elle **ne remplace pas le rescan**, elle couvre ce que le
  rescan ne peut pas : un livre **saisi à la main n'a pas de code-barres**, donc rien à rescanner, et sa fiche
  resterait fausse pour toujours. Les champs **code-barres et source restent intouchables** — c'est le pont de
  re-résolution (§7), une saisie humaine dessus le casserait en silence. **La couverture entre dans la fiche
  le 12/09/2026 (#275)** : une ligne « Couverture » avec son origine et un bouton « Changer » qui ouvre la même
  feuille que le tap sur la vignette (§5.4 « Choisir sa couverture ») — un seul lieu, deux portes. Le Journal
  y renvoie (« Modifier la fiche », `?livre=<id>` ouvre la fiche). Pour un livre **saisi à la main** (sans
  code-barres), la feuille s'ouvre directement sur « Autres éditions » (#277) : la recherche par titre est sa
  seule proposition possible, avec la photo.
- **Le 3ᵉ segment « Séries »** (§4.17, lot B) s'ajoute à Pile et Tous ; le champ Série de l'édition de fiche
  propose les séries du référentiel commun.
- **Alignement de catégorie par série** (#257, décisions du 31/08/2026) : quand l'app se trompe de catégorie
  sur un tome, elle s'est presque sûrement trompée sur **toute la série**. Après l'enregistrement d'une fiche
  **dont la catégorie a changé** (une série volontairement mixte ne re-propose rien à chaque édition des
  pages), si d'autres livres de la **même série du référentiel** (`series_id`, #291) portent une autre catégorie, une feuille
  propose « Appliquer aux N tomes » — le lot est **implicite**, la série est la sélection ; refuser = la fiche
  seule (un hors-série peut différer). Le **compte vient du serveur** (la Biblio n'affiche que l'inventaire —
  les emprunts lus de la même série lui échappent) ; il n'est demandé **que si la catégorie a changé**, et part en
  même temps que l'écriture (il exclut le livre édité), sans jamais la faire échouer — une édition des pages ne paie
  plus de comptage, une correction de catégorie ne l'ajoute plus à l'écriture (#333,
  item 12-c). Le toast annonce le compte **réel** de l'UPDATE. Les
  mois clos se resynchronisent tout seuls (trigger `books_bump_fact_version` sur `category` → version des
  faits → bilans matérialisés rejoués à la prochaine visite du Bilan) — les bilans comparés du cercle restent
  justes sans job manuel. v1 au formulaire d'édition ; la correction inline du scan pourra suivre avec la
  même action.
  > **Corriger la catégorie recalcule les bilans passés**, et c'est voulu : le score est toujours dérivé (§7),
  > donc le bilan corrigé est le bon — c'était une erreur de saisie. Le formulaire l'annonce avant
  > d'enregistrer, plutôt que de le faire en douce.
- **Fusion de doublons** (issue #100, livrée le 20/07/2026) : deux **saisies manuelles** du même livre ne
  sont pas dédoublonnables à l'écriture — sans code-barres, les `NULL` ne s'égalent pas et l'unicité
  `(user_id, barcode_raw)` ne les bloque pas (§7, voulu). La fusion les réconcilie après coup : lectures,
  achats et possessions changent de livre, puis le doublon est supprimé en douceur.
  - **Tout ou rien** : le travail vit dans une fonction SQL (`merge_books`), donc **une transaction**. À
    moitié faite, elle laisserait des lectures rattachées à un livre effacé, ou deux possessions actives
    violant l'index unique.
  - **Deux codes-barres différents = refus** : ce sont deux éditions, pas un doublon. Ça évite aussi qu'un
    rescan du doublon le **ressuscite** (l'unicité couvre les supprimés, §7) et défasse la fusion.
  - **Manuel × scanné** : le livre conservé **hérite du code-barres** du doublon s'il n'en avait pas — sans
    quoi le survivant resterait non-rescannable.
  - **Les possessions se fusionnent, ne s'additionnent pas** : le livre reste possédé si l'une des deux
    déclarations ne l'a pas cédé. Si **une seule des deux est ouverte**, la fusion garde **son épisode** —
    sa date d'acquisition (`owned_since`) et son jour de déclaration (`declared_at`, #378) —, comme les portes
    de réouverture (#387) : une possession close (le livre donné sur une fiche, repris sur l'autre) ne prête
    ni sa vieille acquisition ni son vieux jour, sinon une lecture faite entre les deux, quand le livre n'était
    pas à soi, deviendrait une sortie de pile. **Deux ouvertes, ou deux closes** : la plus ancienne acquisition
    et la plus ancienne déclaration font foi. La **première trace** (`created_at`) est toujours la plus ancienne
    des deux : elle borne le stock de la rétrospective (§4.19) et ne dépend pas de la fiche gardée. Les fusions
    faites avant le 29/12/2026 ne sont pas reprises (l'épisode d'origine ne se reconstruit pas). Une close
    fusionnée dans une ouverte, c'est un épisode clos puis un épisode courant : **la cession de la close devient
    la frontière de l'ouverte** (`reopened_after`, #413), ou la frontière que l'ouverte avait déjà si elle est
    plus tardive. Deux ouvertes ou deux closes : la plus tardive des frontières existantes. **Une frontière ne
    vaut que si elle précède le début des épisodes fusionnés** (review #424) — leur première acquisition après
    leur propre frontière, date déclarée ou achat de leur fiche : sinon une acquisition connue basculerait
    dans l'épisode clos, et une entrée datée deviendrait une entrée sans date. Deux épisodes qui se
    **chevauchent** (l'ouverte commencée avant la cession de la close) forment une possession continue : pas
    de nouvelle frontière. Et `owned_since` se choisit parmi les dates postérieures à la frontière : la vieille
    date d'un épisode clos ne masque pas l'acquisition de l'autre ligne.
  - **Les lectures terminées identiques sont dédoublonnées** (même date de fin, les deux sans date comprises) :
    deux saisies « déjà lu » du même livre ne sont pas deux lectures, et compteraient double au bilan — on
    garde la plus ancienne, on marque les autres (jamais d'effacement, §7). Les **achats**, eux, restent tels
    quels : le barème sait gérer les exemplaires multiples (§3.3), « je ne l'ai pas acheté » corrige un vrai
    doublon de saisie.
  - Les métadonnées **comblent les trous** sans jamais écraser — même règle que le rescan (§4.2).
- **« Retirer de ma bibliothèque »** (décision du 20/07/2026, #114) : **un seul geste de sortie, jamais de
  conséquence sur les lectures ni les points.** Retirer = ne plus posséder — le livre quitte la liste (les
  cédés n'y figurent plus), ses lectures restent au journal, ses points au bilan, ses mouvements sur la
  courbe. La mécanique s'adapte toute seule :
  - le livre a des **traces actives** (lecture ou achat) → **cession datée** du jour (`endOwnership`) ;
  - **aucune trace** → c'est le livre-erreur : **suppression douce** (`softDeleteBook`) — rien à préserver,
    pas de fausse possession fabriquée, pas de bruit dans les flux du mois, et **rescanner le fait revenir**
    (résurrection #10, photo comprise — rien n'est jamais effacé, §7). L'export (§4.10) inclut toujours tout.
  - Une **lecture erronée** se corrige AVANT, au journal (« Supprimer » par lecture) ; un **achat erroné**
    s'annule depuis la Pile (« Je ne l'ai pas acheté ») — la confirmation le rappelle quand le livre a un
    achat actif, car la cession ne touche jamais un achat (son malus resterait compté).
  > L'ancien bouton « Retirer » (suppression douce du livre et masquage de toutes ses traces, à côté d'un
  > « Je ne le possède plus ») a été **supprimé** : deux gestes proches pour deux sémantiques opposées, et le
  > plus destructeur était le plus visible — confondre les deux avalait des lectures et des points en
  > silence. Le « × » de la rafale, lui, garde la suppression douce : c'est l'annulation immédiate d'un scan
  > de la session, l'erreur y est certaine.

#### La Biblio est l'inventaire du possédé (#152, 22/07/2026)

La Biblio reflète la vraie bibliothèque : **ce qu'on possède**, avec les statuts (En cours / Lu / Dans la
PAL — trois états : un possédé jamais fini est à lire). Un **emprunt lu** n'y figure pas — il vit au
Journal, ses points au Bilan. Corollaire : la **catégorie se corrige au Journal** (puce + tiroir partagé de
la rafale) — elle détermine les points de la lecture, et pour un emprunt le Journal est sa seule surface.
« Supprimer et rescanner » a été rejeté : perte de note/date, re-devinette identique depuis le cache.

#### L'ordre d'affichage (#146, 22/07/2026) — l'activité d'abord, le temps ensuite, le sans-date à la fin

Retrouver « le livre que je viens de finir » ou « celui que je viens de commencer » prime sur tout tri brut :

- **Journal** : ① en cours (début récent d'abord) ② terminées datées par **fin** décroissante, avec des
  **séparateurs de mois** (le carnet de lecture, lisible à l'antenne) ③ abandonnées ④ **sans-date tout en
  bas** — elles n'appartiennent à aucun moment. (Corrige au passage le tri SQL `started_at desc` qui mettait
  les NULL en tête : les « déjà lu » de rafale enterraient la lecture en cours.)
- **Biblio « Récents »** : la **dernière activité** (création, débuts/fins de lecture, achats) — pas la
  création de fiche. A→Z inchangé.
- **Pile** : les **en-cours en tête**, puis la file d'attente (sans-date d'abord, puis plus anciens — on lit
  d'abord ce qui attend).

#### Le tri par date de parution (#357, 06/12/2026)

« **Parution récente** » et « **Parution ancienne** » rejoignent les tris des **trois** surfaces (Pile, Biblio,
Journal) — mêmes libellés, même comparateur (`lib/sort/entry-sort.ts`) ; le Journal, paginé, trie en SQL
(`published_date` de la vue `journal_entries`, `nullsFirst: false`).

- **La date est celle de l'ÉDITION scannée** (pas de la première parution de l'œuvre) — au plus près de la mise
  en vente en magasin / librairie. Sources et préférence : §5.6.
- **Un livre sans date va en bas dans les DEUX sens** — il n'appartient à aucun moment (même règle que le
  « sans-date » du Journal, #146). À date égale : l'ordre alphabétique.
- **Précision variable assumée** : `2023` / `2023-10` / `2023-10-18` se trient lexicalement ; dans une même
  année, une date précise passe avant l'année seule en tri récent.
- **La date ne s'affiche sur la ligne que sous ce tri** (« Parution : octobre 2023 », ou « Date de parution
  inconnue ») : elle explique l'ordre, elle n'encombre pas les autres vues.
- **Elle se corrige à l'édition de fiche** (§4.12, #100) : `AAAA`, `MM/AAAA` ou `JJ/MM/AAAA`, vide = inconnue ;
  une saisie illisible ou impossible (mois 13, 31/02) est **refusée**, jamais tronquée. C'est la seule porte
  pour un livre saisi à la main.
- **Hors périmètre, mis en pause** : les « prochaines sorties » (contrainte : une source utilisable même si
  l'app devenait commerciale — pas de scraping d'agrégateurs ; pistes = API/JSON-LD d'éditeurs, Electre).

### 4.13 La possession — « je possède » et « j'ai déjà lu » (issue #101, livré le 20/07/2026)

Le cas manquant depuis le premier jour (§1) : **posséder sans avoir acheté dans l'app**, c'est-à-dire les
étagères d'avant. Sans lui, constituer sa PAL initiale imposait de déclarer 80 « achats », donc 80 malus −1 :
le score plongeait à −80.

**Deux gestes, aucun effet sur le barème.** Une possession n'est pas un achat (pas de malus), et une lecture
sans date de fin ne crédite aucun mois — les points sont datés par `finished_at` (§3, règle 1). `lib/scoring/`
n'a pas été touché : les possessions ne l'atteignent jamais.

#### Le principe : appartenance sans date, flux datés

L'étagère d'avant n'a ni date d'acquisition ni date de lecture connue, et **on ne les invente pas** :

- l'**appartenance** à la pile est un booléen, dérivé sans date ;
- seuls les mouvements **datés** alimentent les entrées/sorties du mois et la courbe de PAL.

Un livre entré sans date connue compte donc dans le **stock** (« Dans la pile ») mais jamais dans les **flux**
— scanner 80 livres un samedi n'affiche aucun pic. La courbe porte une **ligne de base** (les non-datés) qui
préserve l'invariant : *le dernier point vaut toujours la taille réelle de la pile*.

#### Les règles

- **« Je possède »** — date d'acquisition **facultative**. Acquérir un livre **déjà lu** ne le fait pas entrer
  en pile (§3, règle 3 — vrai d'un achat comme d'une déclaration) : il va en Biblio, pas en PAL.
- **« J'ai déjà lu »** — date de fin **facultative**, note et avis capturables. Date connue → les points
  tombent dans le bilan de ce mois-là (déjà clos) ; date vide → aucun mois, aucun point. Refus doux si
  une lecture est **en cours** (le geste juste est « Terminer » au journal). **Depuis #113 (20/07/2026), le
  geste déclare AUSSI la possession par défaut** — aligné sur son titre de section (« Ce livre est déjà à
  moi ») et sur la rafale. L'emprunt — un livre de médiathèque lu il y a deux ans est « lu » sans être
  « possédé », aucune possession fabriquée — était d'abord une case à cocher ; **depuis #165 (28/07/2026),
  c'est une intention à part entière du sélecteur, « Lu — emprunt »** (§4.1), au même rang que les autres
  gestes. Le fond ne change pas : lecture seule, le livre n'entre jamais dans la pile.
- **« Je ne le possède plus »** (don, revente, perte) — le livre sort de la PAL et de la Biblio, mais
  **ses lectures et ses points restent au bilan**. C'est le même geste que « Retirer de ma bibliothèque »
  (§4.12, #114) : depuis le 20/07/2026, il n'y a plus qu'UN geste de sortie. L'achat n'est **jamais**
  touché : son malus historique est acquis, le mois est clos.
- **La possession déclarée fait autorité** quand elle existe — elle seule sait dire « je ne le possède plus »
  d'un livre pourtant acheté.
- **Le rachat rouvre la possession close** (#117, 20/07/2026) : la cession close un épisode, elle ne condamne
  pas le livre. Toute acquisition **strictement postérieure** à la cession — rachat comme redéclaration —
  remet le livre en pile (sauf s'il a été lu, §3.3), avec **l'entrée datée du rachat**. Un seul mouvement
  modélisé par livre : l'épisode courant l'emporte, la paire historique entrée/sortie (qui s'annulait dans le
  solde) n'alimente plus les flux passés. Les portes d'écriture rouvrent la ligne (`disposed_at` remis à
  nul) ; la dérivation a le même filet pour les faits qui n'y seraient pas passés.
- **L'épisode courant commence à la dernière cession** (#413, 30/12/2026). Effacer `disposed_at` effaçait
  aussi la frontière : les acquisitions de l'épisode clos (les anciens achats, l'`owned_since` que le rachat
  garde) redevenaient celles de l'épisode courant. Acheté en 2020, donné en 2025, emprunté et lu en mars 2026,
  racheté en septembre : la lecture d'emprunt devenait une sortie de pile. Les trois portes qui rouvrent
  (le rachat, « possédé, déjà lu », la redéclaration) et la fusion (§4.12) posent donc
  `ownerships.reopened_after` = la cession refermée. La règle (`derivePileStatus`) :
  - **les acquisitions datées au plus tard à la frontière appartiennent à l'épisode clos** — à date égale, la
    cession l'emporte (#162). Une possession sans acquisition datée dans l'épisode (« possédé, déjà lu », la
    redéclaration sans date) y est une acquisition **sans date**, déclarée le jour de la réouverture (la
    règle de l'étagère, #378). Le **rachat** (et la redéclaration datée après la cession) **garde le jour de
    déclaration** : l'épisode courant, daté, ne le lit pas, et l'étagère close le garde pour raconter son
    histoire — déclarée sans date, lue, puis donnée, elle garde sa sortie lue (review #424) ;
  - **les lectures ne changent pas de sens** : une fin antérieure au rachat le rend « déjà lu » au rachat (pas
    d'entrée, §3.3) ; une fin postérieure est une sortie ; les points restent au bilan dans tous les cas ;
  - **un mouvement par livre** : l'épisode courant le raconte **s'il a fait entrer le livre** (la paire de
    l'épisode clos quitte alors les flux passés). Sinon — racheter un déjà-lu, reprendre un livre lu en
    emprunt entre-temps —, c'est l'**épisode clos** qui le raconte, tel qu'avant la réouverture : son entrée
    et sa cession restent dans les flux, et rien ne bouge au jour du rachat. Dans l'exemple : entré en 2020,
    sorti par la cession de 2025, rien en 2026 ;
  - **le filet** (#117) se lit comme la porte l'aurait écrite : une possession encore close alors qu'un achat
    lui est strictement postérieur prend sa cession pour frontière et s'ouvre. Le filet et la porte racontent
    la même pile — prouvé sur une matrice de cas (`lib/pal/shelf-rule.test.ts`), qui prouve aussi que **quand
    le rachat ne fait pas entrer le livre, l'histoire est celle d'avant le rachat**. Le prédicat est écrit une
    fois (`isReopenedByLaterPurchase`) et l'inventaire le partage : racheté déjà lu, le livre est à soi dans
    la Biblio et au scan, par le filet comme par la porte. « Je ne le possède plus » sur une ligne que le filet
    lit rachetée écrit la frontière que la porte aurait posée ;
  - **annuler le rachat défait la réouverture** (review #424) : si l'achat annulé (« Annuler », « Je ne l'ai
    pas acheté ») était la seule acquisition de l'épisode courant, la cession revient (`planReopeningUndo`).
    Une réouverture par déclaration — reconnue à son jour de déclaration, postérieur à la frontière — n'est
    pas défaite par l'annulation d'un achat.
  - **Assumé** : racheter le jour même de la cession met le rachat au stock (entrée sans date) — la frontière
    est une date, elle ne sait pas que l'achat a suivi la cession ; le livre est bien en pile. Une cession
    ne peut plus précéder la frontière ni un achat actif (« La date de sortie ne peut pas précéder
    l'acquisition ») — le filet la lirait « cédé, puis racheté », sans effet. La ligne ne garde qu'**une**
    frontière : au **deuxième cycle** cédé-racheté, l'épisode clos raconté va de la première acquisition à la
    dernière cession (un emprunt lu entre les deux premiers cycles y redevient une sortie). Une réouverture
    **par déclaration** remet le jour de déclaration à neuf : celui d'une étagère close sans date est perdu
    (prudence d'avant #378). Pas de rattrapage : les réouvertures d'avant le 30/12/2026 ont perdu leur
    cession, l'épisode ne se reconstruit pas (comme #387).
- **À date ÉGALE, la cession l'emporte sur l'acquisition** (#162, 24/07/2026 — vu en prod) : on ne cède que
  ce qu'on possède, donc l'acquisition du jour a *précédé* la cession — c'est « acheté (ou déclaré) puis
  retiré le même jour », pas un rachat. Sans cette règle, le livre retiré restait à l'inventaire (Biblio,
  scan « déjà dans ta bibliothèque ») pendant que « Retirer » répondait « pas dans ta bibliothèque » : coincé
  des deux côtés. Le vrai rachat du jour même n'y perd rien : il passe par les portes d'écriture, qui
  rouvrent la ligne. Même issue : la garde de « Je ne le possède plus » pose désormais la question au
  prédicat partagé de l'inventaire (`isInInventory`) — exactement celui qui affiche le bouton « Retirer » —
  au lieu de relire la ligne brute, pour que l'action et l'affichage ne divergent plus jamais.
- Une **fin de lecture non datée prime sur un don** pour la sortie : dater la sortie au don placerait le
  mouvement dans le mauvais mois.
- **L'étagère lue après sa déclaration sort de la pile** (#378, tranché par Prem le 27/12/2026). Un livre
  déclaré « je possède » sans date, pas encore lu, puis terminé à une date **strictement postérieure** au jour
  de sa déclaration (ou le jour même, pour une lecture au début connu, #389), **était** dans la pile. Avant, il disparaissait sans sortie comptée : dix livres de
  l'étagère lus donnaient « 0 sortie » et un stock qui fondait sans explication.
  - **L'entrée reste sans date** : elle compte dans le stock de départ, jamais dans un flux. Scanner 80 livres
    n'affiche toujours aucun pic.
  - **La sortie est datée** (`exitVia: "finish"`) : une lecture comptée dans les flux, la courbe, la tuile et la
    rétrospective.
  - **Déjà lu à la déclaration → jamais en pile**, comme avant. C'est le cas d'une fin sans date (même ajoutée
    après coup : c'est une correction, pas une sortie) et d'une fin datée d'avant la déclaration.
  - **Le jour même, le début de la lecture décide** (#389, tranché par Prem le 27/12/2026 : « on peut très bien
    déclarer, lire et finir le même jour », puis « fais pareil pour les achats »). Une lecture **commencée et
    finie le jour de l'acquisition** (`readings.started_at` = `finished_at` = ce jour, posé par « je commence »)
    est tenue pour vécue après l'acquisition : c'est une **sortie datée**. La règle vaut pour la déclaration
    sans date comme pour l'achat et la possession datés : acheté, lu et fini dans la journée, le livre entre et
    sort de la pile ce jour-là (+1 entrée, +1 sortie, solde intact).
    - **Entré au stock, il reste au stock** (review #390). Un achat fait le jour où l'on finit un livre de
      l'étagère (déclarée avant, ou le jour même) n'en devient pas l'entrée : la lecture du jour est celle du
      livre de l'étagère, qui sort comme avant.
    - L'ordre dans la journée n'est pas connu : un emprunt commencé à 9 h, fini à midi et acheté le soir passe
      aussi pour vécu après l'achat. C'est assumé, le cas est rare. Comparer les horodatages de création a été
      écarté : la feuille de scan peut écrire la lecture avant l'achat, et la règle exacte raterait alors le cas
      courant.
    - La fin sans date (« lu autrefois ») n'arrête que l'étagère sans date. Une acquisition datée suivie d'une
      relecture vécue le jour même entre et sort ce jour-là, comme elle entrait déjà avant #389.
    - Toute autre fin du jour même reste « déjà lu ». Une lecture **sans début** est un rattrapage : « Possédé,
      déjà lu » et l'insertion de « Marquer comme lus » ne remplissent pas le début. Une lecture **commencée
      avant** et finie le jour de l'acquisition aussi, car l'ordre entre « Terminé » et l'acquisition est
      inconnu (un emprunt fini à midi, acheté le soir) : la prudence l'emporte (review #390).
    - Le compte se fait par lecture : un seul rattrapage du jour suffit à dire « déjà lu ».
    - L'édition du journal peut poser ou effacer un début à la main : c'est alors la date déclarée par
      l'utilisateur qui décide, comme pour toute date de lecture.
    - Mesuré sur le compte de Prem : 24 livres (20 de l'étagère sans date, 3 possessions datées, 1 achat),
      surtout des fascicules scannés puis lus le soir même. Sorties lues : juillet 8 → 13, août 3 → 6,
      septembre 31 → 43, octobre 8 → 12. La pile du jour reste à 141. Sur tous les comptes : 55 lectures
      candidates (35 étagère, 17 achats, 3 possessions datées), toutes postérieures au 20/07/2026. Avant, le
      début était obligatoire, mais aucune lecture de cette époque ne tombe un jour d'acquisition avec un début
      égal à la fin.
  - **Le jour de déclaration** est `ownerships.declared_at` (migration du 27/12/2026, rattrapée sur `created_at`).
    Les trois portes qui **rouvrent** une possession close le remettent à maintenant, car l'épisode courant
    l'emporte, comme pour le rachat : « je l'avais donné, je le reprends », le rachat #117 et « possédé, déjà
    lu ». Redire « je possède » sur une possession **ouverte** (un rescan d'étagère en rafale) ne touche pas
    la déclaration, sinon le rescan effacerait les sorties de pile (plan pur
    `lib/books/redeclare-ownership-plan.ts`). La fusion de doublons garde celle de l'épisode courant — la seule
    possession ouverte s'il n'y en a qu'une, sinon la plus ancienne (#387, §4.12).
  - Le réducteur ramène l'horodatage au **jour dans le fuseau fixe de l'app** (`APP_TIME_ZONE`, Europe/Paris,
    `lib/dates.ts`), et non au fuseau de l'environnement. Le serveur (UTC, tuile de la Pile) et l'appareil
    (Stats, rétrospective) dérivent donc la même pile à la même date, même pour une déclaration faite vers
    minuit.
  - **L'appartenance du jour ne change pour aucun livre**, ce qui est prouvé sur une matrice de 540 cas croisés
    (`lib/pal/shelf-rule.test.ts`), garde du doublon compris. Le barème ne lit pas la règle de pile (un test le
    fige) : aucun bilan ni agrégat du cercle ne bouge.
  - Mesuré sur le compte de Prem le 27/12/2026 : 36 livres de l'étagère deviennent des sorties lues, dont 22 en
    septembre. La pile du jour reste à 141.
- **Les sorties du mois ne comptent que les LECTURES** (#142, 21/07/2026) : la tuile « Pile ce mois-ci »
  raconte le jeu — *acheté vs lu* — pas la gestion d'étagère. Une cession (don, revente) fait maigrir le
  **stock** (« Dans la pile ») et la **courbe** des stats (la physique de l'étagère), mais n'apparaît jamais
  dans le flux du mois. Deux sémantiques assumées, dérivées du même `exitVia`. Aucune migration : le flux est
  dérivé, jamais stocké (§7) — tous les comptes se recalculent au déploiement.

#### L'emprunt en cours — « Emprunté, à lire » (#164, 30/12/2026)

Le moment que l'app ne couvrait pas : je rentre de la médiathèque avec cinq livres et je n'en commence aucun.
« Lu — emprunt » dit une lecture passée, « Je commence » une lecture qui démarre ; entre les deux, rien. Le
contournement évident, « Je le possède », faisait entrer le livre dans la PAL, gonflait le stock et faussait la
courbe — la stat de l'émission. L'intention explicite absorbe le cas avant qu'il ne pollue le modèle.

- **Un emprunt en cours n'est ni une possession ni une lecture** (table `loans`, §7) : aucun effet sur le
  barème, la PAL, l'inventaire, les flux ou la courbe. `lib/scoring` et `lib/pal` ne lisent jamais la table —
  c'est l'absence de faits (achat, possession) qui tient le livre dehors, sans toucher aux règles (testé).
- **La date d'emprunt est facultative** (on n'invente pas une date inconnue), mais **pré-remplie à aujourd'hui** :
  contrairement au rattrapage de l'étagère, on rentre de la médiathèque — « je ne sais plus quand » n'est pas
  coché par défaut (`dateUnknownByDefault`). Aucun flux ne la lit : c'est de l'information.
- **Un seul emprunt ouvert par livre** (index unique partiel). Re-noter un livre déjà dans les emprunts est
  **idempotent** : le geste réussit, le message (« dans tes emprunts ») reste vrai.
- **Refus doux** (`loanRefusalOf`, messages dans `lib/loans/copy.ts`) : un livre **à soi** (la règle
  d'inventaire partagée, #162) — « Il est déjà à toi — pas besoin d'emprunt. » ; une **lecture en cours** —
  « Tu es déjà en train de le lire. ». **Réemprunter un livre déjà lu est permis** : « tu le relis ? » se pose
  au moment de commencer, pas à l'emprunt.
- **L'emprunt se ferme tout seul quand la vie continue** (`closeOpenLoan`, jamais bloquant) :
  - une **lecture** du livre commence — « Je commence » au scan ou depuis le segment, reprendre une lecture
    abandonnée, repasser une terminée en cours — ou une lecture passée est déclarée (« Lu — emprunt ») :
    raison `started`, l'app suit la lecture, pas la garde physique du livre. Une lecture passée **finie avant
    l'emprunt** ne le ferme pas (`pastReadingEndsLoan`, review #425) : c'est la lecture d'avant, celle qu'on
    revient relire ; sans date de fin, le livre qu'on tient est l'emprunt — il se ferme. Un emprunt sans date
    se juge à son jour d'enregistrement ;
  - le livre devient **à soi** — achat, rachat, « je possède », « possédé, déjà lu » : raison `acquired`, on
    n'est pas emprunteur de ce qu'on possède (symétrique de l'envie, §4.22).
- **« Rendu sans le lire »** (raison `returned`, « Annuler » le rouvre sous la même garde) : la fiche reste,
  comme toute fiche hors inventaire, aucune trace dans les stats ; le livre peut être réemprunté ou acquis.
- **Les surfaces** : l'intention « Emprunté — à lire » de la feuille du scan (après « Lu — emprunt ») ; le
  segment **« Emprunts »** de la Biblio (`?vue=emprunts`), avec « Je commence » (daté) et « Rendu sans le
  lire » ; au rescan, la bannière **« 📚 Dans tes emprunts »** — jamais « déjà dans ta bibliothèque » (#160 : la
  bannière ne dit que du vrai) ; la loupe (§4.20) l'affiche « Emprunté · à lire » et mène au segment ; l'export
  RGPD inclut `loans`. **Aucune autre surface** : ni la Pile, ni « Tous », ni les Stats, ni les séries — un
  livre **sans aucune trace** (ni achat, ni lecture, ni possession même close, ni envie : l'emprunt en cours ou
  rendu, la fiche d'un achat annulé) n'est pas un tome de sa série, et une série qui n'a que ceux-là n'existe
  pas (review #425 : un One Piece emprunté affichait 107 tomes « manquants »). Un livre réemprunté pour être
  relu le dit, à la bannière (« tu le relis ? ») comme au toast du segment.
- **La fusion de doublons** (§4.12) emporte les emprunts : celui du livre gardé survit avec la date la plus
  ancienne connue, et le livre gardé à soi (ou en lecture) le ferme. **Retirer une fiche** éteint ses emprunts.
- **Assumé** : l'envie et l'emprunt coexistent (on peut emprunter un livre qu'on convoite — lire n'est pas
  posséder) ; annuler l'achat qui a fermé un emprunt ne le rouvre pas (le cas du mauvais tap reste à un geste :
  re-noter l'emprunt). Hors périmètre : date de retour prévue, rappels de médiathèque.
- **L'emprunt sans code rapproché au scan** (#426, 30/12/2026) : un emprunt noté SANS code-barres (étiquette de
  médiathèque collée dessus, saisie manuelle) puis scanné pour l'acheter donnait deux fiches — l'achat ne
  trouvait pas l'emprunt à fermer. Le rapprochement des envies (§4.22, #393) s'étend aux emprunts, **aux mêmes
  seuils** (la même décision pure, `matchCodelessBook`) : sur un scan résolu de la feuille unitaire, un emprunt
  EN COURS dont le livre n'a ni code ni ISBN et qui ressemble est proposé — « 📚 C'est l'emprunt que tu avais
  noté ? « titre » », bannière neutre (le ton des badges d'emprunt), « Oui, c'est lui » / « Non ».
  - **« Oui »** (`attachScanToLoan`) : le code passe à la fiche de l'emprunt (`adoptScannedCode`, la règle de
    `merge_books`), la feuille se rouvre sur elle (« dans tes emprunts »), et l'emprunt reste ouvert : c'est le
    geste suivant qui le ferme par les portes existantes (`acquired` à l'achat ou à « je possède », `started` à
    « je commence »). Rendu ou commencé entre-temps, ou code déjà sur une autre fiche : la proposition tombe,
    le message le dit, le livre est noté à part.
  - **« Non »**, ou un geste choisi sans répondre : une fiche à part, l'emprunt intact.
  - **Une envie ET un emprunt** qui ressemblent : **une seule** proposition (un seul champ `codelessMatch` sur la
    réponse, par construction), **l'emprunt d'abord** — le livre qu'on tient est plus sûrement celui qu'on a
    emprunté que celui qu'on convoitait. La préférence est dans la décision pure (`CODELESS_KIND_PRIORITY`), pas
    dans l'ordre du chargeur. Jamais de fusion silencieuse ; la rafale ne pose pas la question.
  - **Le toast ne ment pas** (review #432, S3) : après « oui » puis le geste, la fiche existait mais n'était pas
    dans l'inventaire — « Il était déjà dans ta bibliothèque » ne se dit que d'un livre qui y était
    (`toastSaysAlreadyInLibrary`, #160), pour un emprunt ou une envie rapprochés comme trouvés par leur code.
  - **Limite assumée** (review #432, S4) : un emprunt ET une envie sans code du même tome, sur **deux fiches**
    différentes — seule la question de l'emprunt est posée. « Non » ne propose pas l'envie ensuite, et « Oui »
    puis l'achat laisse l'envie ouverte sur sa fiche : la fusion de doublons (§4.12) réunit les deux fiches et
    clôt l'envie. Deux fiches pour un même livre sans code sont déjà un doublon ; une seconde question en
    chaîne alourdirait la feuille pour ce cas rare.
- **La rafale et la boîte de finition** (PR B, 30/12/2026) : le retour de médiathèque, cinq livres d'un coup.
  « **Emprunté — à lire** » est la 5ᵉ intention de session (badge neutre « Emprunté · à lire », comme la
  loupe) ; un livre déjà à soi ou en lecture est refusé doucement, un livre déjà dans les emprunts est un
  « Déjà là ». Le scan qui ne se résout pas — **livre photographié sans code-barres** compris (#108) — part dans
  la boîte avec l'intention et la date de session, que la finition rejoue par `recordLoan`. La date d'emprunt a
  **sa colonne** (`scan_inbox.borrowed_at`) : ni une acquisition (`owned_since`), ni une fin (`finished_at`) ;
  « Je connais la date » décoché = date inconnue, comme pour l'étagère (assumé : la feuille unitaire
  pré-remplit aujourd'hui, mais en rafale la date est un réglage de session, qu'un changement d'intention ne
  coche pas en douce). Le « × » d'une ligne (`burstUndoOf`, pur et testé) : sur une fiche que le scan a
  **créée**, c'est un livre-erreur comme un autre — la fiche part (§4.12) ; sur une fiche qui **existait**
  (un livre réemprunté pour être relu), l'**emprunt seul** s'efface (`cancelLoan`) — son passé, lectures et
  points, n'a rien à voir avec l'erreur de tap. Un emprunt commencé entre-temps ne s'efface plus : la ligne
  le dit et s'en va.

#### À qui j'emprunte, et jusqu'à quand (#439, lot A de l'epic #438, 31/12/2026)

Un emprunt ne disait ni à qui ni jusqu'à quand, et « Lu — emprunt » ne laissait aucune ligne d'emprunt. La
stat d'antenne manquait (« dont 2 à la médiathèque »), et l'échéance de la médiathèque aussi. **Rien de ce qui
suit n'est un fait de pile** : barème, PAL, courbe et flux ne lisent toujours pas `loans`.

- **La source** : 🏛️ **Médiathèque**, 👤 **Une personne**, ou **non précisé**, le défaut, qui ne coûte aucun
  tap.
  - Chaque source prend un **nom libre facultatif** (80 caractères au plus, nettoyé côté serveur).
  - Le nom est proposé d'après **mes** emprunts passés de la même source : les 20 plus récents, sans doublon
    de casse ni d'accent (`lenderSuggestionsOf`, chargés au premier choix d'une source).
  - Un nom sans source, non.
  - **Le cercle n'y est pas** : choisir un ami comme prêteur pose la question du consentement, que tranchera
    le lot C de #438. D'ici là, « Léna » en nom libre fait le travail, et le lot C proposera de rattacher ces
    noms à un pseudo.
- **Tout emprunt est une ligne de `loans`**, ouverte ou close.
  - « **Lu — emprunt** » sur un livre qui n'est pas à soi (`isInInventory`) crée un emprunt **aussitôt
    clos** (`started`). Il est rattaché à la lecture (`reading_id`), avec une date d'emprunt inconnue : on
    n'invente pas.
  - L'emprunt en cours qu'une lecture ferme (« Je commence », la reprise, le retour en cours, « Lu —
    emprunt ») se **rattache à cette lecture**. S'il n'avait pas de source, il prend celle de la feuille.
  - Une lecture passée d'**avant** l'emprunt en cours (on réemprunte pour relire) ne le ferme pas : elle
    vient d'un emprunt d'avant, noté **clos à part** avec la source de la feuille, et l'emprunt en cours
    reste ouvert.
  - Si l'emprunt en cours n'a pas pu être lu (panne), aucun emprunt clos n'est ajouté : on n'invente pas.
  - Un emprunt **en cours** ne porte jamais de lecture (contrainte `loans_reading_when_started`), et la
    lecture rattachée est toujours du même compte et du même livre (policy).
  - Une lecture **supprimée** garde son emprunt, dont `reading_id` pointe alors une ligne supprimée : les
    Stats à venir ne compteront que les emprunts dont la lecture est **vivante** (`readings.deleted_at is
    null`).
  - « Possédé, déjà lu » n'en crée jamais.
  - Les anciens « Lu — emprunt » restent sans ligne : leur source est non précisée, aucun rattrapage
    n'invente rien.
- **La date de retour prévue**, facultative, pour un emprunt **en cours** seulement.
  - **Médiathèque** : elle est pré-remplie à la date d'emprunt + **21 jours** (`LIBRARY_LOAN_DAYS`), ou
    aujourd'hui + 21 si la date d'emprunt est inconnue. Elle suit la source et la date tant qu'on n'y a pas
    touché.
  - **Personne** : rien.
  - Elle ne précède pas la date d'emprunt (contrainte `loans_due_after_borrowed`), mais elle peut être
    passée : on note parfois un emprunt déjà en retard.
- **Le segment « Emprunts »** :
  - **le tri** : les emprunts à échéance d'abord, la plus proche en tête (un retard passe donc devant), puis
    les autres, le plus récent d'abord ;
  - **la source** sous le titre (« 🏛️ Médiathèque de Roubaix ») ;
  - **le badge relatif**, calculé sur le jour de l'**appareil** (après l'hydratation, comme la
    rétrospective) : « En retard de 2 jours » et « À rendre aujourd'hui » en rouge, « À rendre dans 3 jours »
    en ambre jusqu'à 3 jours, en neutre au-delà ;
  - **« Prolonger »**, pour une médiathèque datée : 21 jours de plus, **comptés depuis la date prévue**.
    L'écran envoie l'échéance qu'il affiche, et l'écriture est filtrée par elle : deux taps n'en font qu'un.
    Le bouton est désactivé pendant l'envoi, et si l'échéance a bougé ailleurs, l'écran prend l'échéance
    réelle et le dit ;
  - **un tap sur la ligne de détails** ouvre la petite feuille d'édition (source, nom, date d'emprunt,
    échéance). Un emprunt sans détails y invite (« Modifier l'emprunt »).
  - Pas de pastille sur l'onglet Biblio, ni de notification : hors de l'epic, le push viendra à part si le
    badge ne suffit pas.
- **Re-noter** un livre déjà dans les emprunts reste idempotent ; s'il apporte une source ou une échéance, il
  **complète** l'emprunt ouvert sans rien effacer (`loanCompletionOf`) :
  - la source se pose si l'emprunt n'en avait pas ; le nom se pose si la source est la même et qu'il n'en
    avait pas. Une autre source ne remplace pas la sienne : la petite feuille d'édition est là pour ça ;
  - l'échéance se pose si l'emprunt n'en avait pas, et seulement si elle ne précède pas **sa** date
    d'emprunt. Une échéance prolongée ne recule donc pas au rescan, même pré-remplie à J+21.
- **La fusion de doublons** (§4.12) garde la source, le nom et l'échéance du survivant, et les complète par
  ceux du fusionné. La source se prend **en paire** : un nom de médiathèque ne passe pas sous une personne.
  - Une échéance qui précéderait la date d'emprunt fusionnée (la plus ancienne des deux) est abandonnée.
  - Un emprunt rattaché à une lecture que la fusion dédoublonne suit la lecture **survivante** ; un emprunt
    fermé en `started` par la fusion se rattache à la lecture en cours du livre conservé.
- **La rafale** (deuxième temps du lot A) : la source, le nom et l'échéance se posent **une fois pour la
  session**, à côté de sa date, pour « Lu — emprunt » (la source) et « Emprunté — à lire » (la source et
  l'échéance) — le retour de médiathèque, cinq livres d'un coup. L'échéance non touchée suit la médiathèque
  (date de session + 21 jours, ou aujourd'hui + 21), comme la feuille. Chaque capture emporte les réglages du
  moment du scan (`captureLoanDetailsOf`), et la boîte de finition les garde dans SES colonnes, seulement
  celles que l'intention rejouera (`loanDetailsReadBy`), validées comme au geste (`validateLoanDetails`,
  une règle pour la feuille, la rafale et la boîte). La finition les rejoue. La rafale ne s'arrête jamais,
  donc une échéance qui précéderait la date d'emprunt n'est **jamais emportée** (review #441) : changer la
  date de session oublie l'échéance choisie qu'elle dépasse, et une échéance tapée trop tôt est signalée
  (« elle ne sera pas retenue ») puis remplacée à la capture par celle par défaut — sinon le serveur
  refuserait chaque livre sans bruit.
- **« ♡ Je veux l'avoir »** : un emprunt qui a plu devient une envie (`origin = loan`, §4.22), datée
  d'aujourd'hui, sur la fiche qui existe déjà (`recordWishFromBook`). Deux portes :
  - **au Journal**, sur une lecture rattachée à un emprunt, quand le livre n'est pas à soi et n'a pas d'envie
    ouverte. Le Journal affiche aussi la source de ces lectures (« 🏛️ Médiathèque de Roubaix », « 📚 Emprunt »
    sans source). Deux étages de requêtes groupées, par lots de 200 identifiants : les emprunts des lectures
    de la page, puis l'inventaire et les envies des seuls livres concernés ;
  - **au toast de « Rendu sans le lire »**, à côté d'« Annuler » : rendu faute de temps, à acheter plus tard.
    Deux gestes à lire : le toast reste 10 s, et « Annuler » le rendu y demeure après le ♡.
  - Les refus restent doux (« déjà à toi », « déjà sur ta liste »), avec les messages des envies ; après l'un
    d'eux, le ♡ du Journal ne revient pas (le geste est déjà accompli).

#### Ce qu'une lecture non datée compte quand même

Elle pèse dans les totaux qui **ne se datent pas** — volume total lu, répartition par catégorie, pages, et
moyennes de notes par série et par éditeur. Elle est exclue de tout ce qui se date : mois, année, durée de
lecture, courbe de PAL, et le **classement** (qui affiche une date de lecture).

> ⚠️ **Conséquence à connaître** : « j'ai lu N bouquins » inclut désormais les lectures rétroactives. C'est
> voulu (ce sont de vraies lectures), mais le chiffre ne veut plus dire « depuis que j'utilise l'app ».

#### Une seule règle de pile, trois surfaces

La question « ce livre est-il dans la pile ? » n'est écrite **qu'une fois** (`lib/pal/derive-pal.ts`), et les
trois surfaces qui l'affichent y passent : la **Pile** (§4.6), les **Stats** (§4.5) et la **Biblio** (§4.12).
C'est ce qui garantit qu'elles racontent la même histoire — et c'est ce qui a permis d'ajouter la possession
sans réécrire quoi que ce soit.

#### Le scan d'étagère — la rafale (lot C, livré le 20/07/2026)

Déclarer un livre à la fois ne tient pas à l'échelle d'une étagère : le geste réel, c'est 50 scans d'affilée.
**La chaîne ne s'arrête jamais**, et trois choix en découlent.

- **La capture est découplée de la résolution.** La ligne apparaît dans la liste de session **avant toute
  requête** ; la cascade tourne en arrière-plan et met la ligne à jour quand elle revient. Le scan n'attend
  jamais le réseau. (Cette architecture préfigure le mode hors ligne du §11, sans le livrer.)
- **Aucun scan n'est perdu.** Introuvable, choix de numéro, « image oui infos non », réseau coupé : tout part
  dans la **boîte de finition** (`scan_inbox`) **avec l'intention déjà déclarée**, qui n'est donc jamais
  redemandée. On scanne à la cave, on complète le soir : la boîte survit aux sessions.
- **L'intention vaut pour toute la session** — on range une étagère de possédés, puis une de déjà-lus, puis
  le retour de médiathèque, puis celui de librairie. **Quatre intentions** (#113/#120, 20/07/2026 — une
  cinquième depuis, « Emprunté — à lire », #164) :
  « Je possède » (possession seule), « **Possédé, déjà lu** » (les deux faits — sans la possession, le livre
  serait indiscernable d'un emprunt), « **Lu — emprunt** » (lecture seule, **aucune possession fabriquée** :
  médiathèque, prêt d'un ami — le livre n'entre jamais dans la pile §4.5, et sa lecture datée crédite son
  mois : lire = lire) et « **J'achète** » (#120 — l'achat daté, **malus compris et affiché sur le segment**,
  date de session à défaut d'aujourd'hui ; un livre déjà en pile est refusé doucement, jamais de −2
  silencieux). Entorse ASSUMÉE au principe « la rafale ne touche pas au barème » : une session d'achats doit
  y toucher — le principe devient **« l'intention de session décide, et elle est affichée »**.

**Écarter en lot (#258, décisions du 31/08/2026).** Après une rafale, la boîte garde aussi des scans à
jeter (codes illisibles, doublons, scans accidentels). « Sélectionner » → cases sur les cartes +
« **Écarter la sélection** », le même patron que la Pile (§4.6). Même sémantique que l'« Écarter »
unitaire : suppression douce (§7, rien n'est effacé), photos non purgées. Le « Compléter », lui, reste
unitaire — chaque fiche exige des métadonnées propres. Le compte annoncé est celui des lignes réellement
basculées (une ligne déjà traitée ailleurs ne compte pas, et ce n'est pas une erreur).

**La catégorie se corrige inline** dans la liste de session (une puce, un tiroir partagé), sans jamais
interrompre le scan — la mettre dans la boucle l'arrêterait. Un marqueur « ? » ne s'affiche que sur les
**devinettes VF** (§5.5) : GCD et Metron portent un vrai `series_type`, la VF n'a que des indices. Signaler
partout reviendrait à ne rien signaler.

**Le retour non visuel** (#332 item 8, puis #138 le 30/12/2026) — en rafale, les yeux sont sur l'étagère, pas
sur l'écran. La **vibration** (Android) dit « lu », puis ce que devient la ligne ; le **bip**
(`lib/scan/beep.ts`, généré en Web Audio, aucun fichier) dit « lu » (aigu bref), « doublon » (deux brefs) et
« erreur » (plus grave, en triangle, au-dessus de 300 Hz — un haut-parleur de téléphone rend mal les graves) ;
« ajouté » et « à compléter » se taisent : un son par livre, pas deux. Comme la vibration, **un signal
remplace celui qui sonne** (« lu » puis « doublon » au même instant : le doublon, pas un accord). Le bip est
**le seul retour sur iPhone** (Apple n'expose pas la vibration au web ; le commutateur « silencieux » le
coupe, et la session audio « ambient » de Safari 17+ le mêle à la musique au lieu de la couper). Il ne part
qu'après un **geste** (politique d'autoplay) — un événement qui *active* la page (`pointerup`, `touchend`,
`click`, `keydown` ; au doigt, `pointerdown` n'en est pas un) : le tap d'entrée en rafale, puis chaque tap
de la rafale (session restaurée, retour d'arrière-plan). En quittant la rafale, le contexte audio retourne au
repos et plus rien ne sonne ni ne vibre pour une résolution encore en vol. Réglages : « **Bip à chaque
livre** » dans la rafale même, actif par défaut — c'est là qu'on le coupe, en médiathèque —, et les deux
(« Vibrations », « Bip ») au Profil › Réglages, section Scan. Tout est best-effort : sans API, silence, jamais
une erreur.

**Le livre sans code-barres, dans la boucle** (#108, livré le 20/07/2026) — le neuvième cas de l'étagère.
Les étagères d'avant l'app sont précisément celles des vieux livres, éditions anciennes et occasions, dont
beaucoup n'ont aucun code-barres lisible. Un bouton « **Pas de code-barres — photographier** » ouvre la prise
de photo **sans quitter la rafale** : la couverture part dans la boîte de finition (`scan_inbox`,
`barcode_raw` null, photo obligatoire à défaut) avec l'intention et la date de la session, exactement comme
les autres captures. La photo n'identifie rien (pas d'OCR) — elle sert d'**identité visuelle** pour la
finition, où l'utilisateur saisit les infos sous les yeux (même principe que §5.4).

> **Le vrai obstacle, tranché : deux flux caméra ne cohabitent pas.** Le scanner tient un `MediaStream`
> (`getUserMedia`) ; la capture passe par la caméra native de l'OS (`<input capture>`). Passer à la photo
> **démonte** donc le scanner (son cleanup libère les pistes du flux) et en revenir le **remonte** — caméra
> fraîche, reprise « toute seule », jamais deux flux tenus en même temps. Annuler ramène au scan actif sans
> ligne fantôme. La photo, sans `book_id` encore, est indexée sur `{user_id}/inbox-{uuid}.webp` (préfixe
> `inbox-` pour ne pas heurter la photo d'un livre) et reste une **photo maison**, donc reprenable plus tard
> (#47).

### 4.14 Les amis — le cercle et ses bilans comparés (décisions du 15/08/2026, v1 à livrer)

Le multi-utilisateur promis depuis §1 prend sa première forme : **comparer son bilan à celui de ses amis**.
Pas un réseau social — le cercle de l'émission et ses auditeurs, qui veulent se dire « et toi, ton mois ? ».
Cap : **le 1er septembre**, premiers bilans comparés à l'antenne.

Le socle est livré : les **agrégats des mois clos** (`monthly_reports`, #214) et l'**identité** (pseudo
modifiable + photo, #224). La v1 construit le lien, la lecture croisée et la surface.

#### Le lien : une amitié symétrique, sur demande acceptée

- **Le pseudo devient unique, et se confirme à l'entrée du cercle.** #224 a livré le pseudo *modifiable*,
  pas son *unicité* — et le pseudo par défaut est le **nom Google** ou le **début de l'email** (trigger
  d'inscription) : un nom **subi**, que personne n'a choisi de publier. La v1 pose donc une contrainte
  d'unicité (insensible à la casse) et une **porte** : au premier usage du cercle, l'app fait confirmer —
  ou choisir — son pseudo. **Seuls les comptes entrés au cercle sont cherchables** : jamais un vrai nom
  ni un début d'adresse email exposés par une recherche.
- **Pseudo confirmé ≠ entrée au cercle** (#403, 29/12/2026). `profiles.display_name_confirmed_at` dit
  seulement « ce nom, je l'ai choisi » : posé par l'entrée au cercle ET par tout enregistrement du pseudo
  (Profil, porte de la carte image), jamais remis à nul. Confirmer son pseudo ne rend pas cherchable.
  Rattrapage : les comptes du cercle (mesuré : 11 comptes sur 14 hors cercle avaient encore leur nom par
  défaut, aucun hors cercle ne l'avait modifié). Limite connue : le Profil n'enregistre qu'un pseudo
  **modifié** — garder son nom par défaut tel quel se confirme par la porte de la carte.
- **Demande par pseudo + acceptation.** Je cherche un pseudo, j'envoie une demande, l'autre accepte —
  l'amitié est symétrique, et **rien du bilan** n'est visible avant l'acceptation : seuls le pseudo et la
  photo, déjà publiés par l'entrée au cercle, s'échangent avec la demande (le destinataire doit voir qui
  demande pour décider). La demande envoyée
  reste visible « en attente » et **s'annule** ; une **demande croisée** (chacun a demandé l'autre) vaut
  acceptation automatique.
- **La recherche est partielle (préfixe)** — taper « lé » trouve « léna23 ». Assumé : les pseudos se
  découvrent. Les garde-fous bornent l'effet annuaire : minimum de caractères, résultats plafonnés,
  quota par la RPC existante (`consume_action_quota`), normalisation partagée avec #224 (casse, espaces),
  et la recherche n'expose que **pseudo + photo** — jamais une donnée de lecture.
- **Deux gestes de sortie, silencieux** : refuser une demande, retirer un ami. L'autre ne reçoit rien —
  il ne me voit simplement plus (et moi non plus : le retrait est symétrique). Le refus **supprime** la
  demande : rien n'empêche d'en renvoyer une — le quota borne l'acharnement, et un refus par erreur (un
  mauvais tap) n'est pas définitif. Pas de blocage en v1 : à ~100 comptes qui se connaissent, on attendra
  un besoin réel.
- **Pas d'opt-out séparé** : accepter = partager, retirer = arrêter. Un seul mécanisme, pas
  d'interrupteur « partager mon bilan » — simple à expliquer à l'antenne, un état de moins à gérer.

#### Ce qu'un ami voit — et ne verra jamais

- **Tous mes mois clos, passés compris** : accepter, c'est ouvrir son bilan. Le cercle veut comparer
  l'année entière, et la fonction de lecture n'a aucune date d'amitié à croiser.
- Par mois clos : **le rapport du moteur** (score, détail des points, jauges d'objectif, bonus),
  **les distinctions** et **les terminés du mois** — la ligne d'agrégat, la matière du bilan d'antenne.
  Depuis #236 (16/08/2026), chaque terminée embarque les **métadonnées publiques du livre** — couverture,
  série, auteurs, catégorie, éditeur, pages, **ISBN** : des faits du livre, jamais de l'utilisateur. À
  l'écran : les terminés en **grille de couvertures** (plafonnée à ~2 rangées, tuile « +N » qui déplie),
  et un tap ouvre la **feuille du livre** (ISBN copiable — le pont voulu vers la librairie, sans lien
  sortant). Le **résumé/synopsis a été écarté** (pas de donnée en base, backfill dévoreur des quotas
  partagés, poids des lignes) — s'il revient un jour : capture au scan pour les futurs livres, jamais de
  backfill.
  Les distinctions ne sont pas DANS la ligne (les picks ne sont pas versionnés, choix #214) : elles sont
  **servies à part** par une fonction dédiée, mois clos seulement (décision lot B, 15/08/2026 — tranche le
  point ouvert du lot C, option « servie »). Le **type et la lecture distinguée** voyagent, le titre se
  résout via les terminées de la ligne ; le **commentaire éditorial** de la distinction reste local en v1.
- **Jamais les notes ni les avis** — garanti par construction : ils ne sont **pas dans l'agrégat**
  (§4.3 : l'avis est un cadeau à l'antenne, pas une donnée publiée).
- **Jamais le mois en cours** : il n'a pas de ligne (le socle le grave déjà).
- **Et le dernier mois clos attend son émission** (#243, décisions du 16/08/2026) — voir « Le reveal
  appartient à l'émission » ci-dessous : un mois clos reste **verrouillé** pour le cercle jusqu'au reveal
  manuel de son propriétaire, ou jusqu'à la bascule automatique au 1ᵉʳ du mois suivant.

#### Le reveal appartient à l'émission (#243, 16/08/2026)

La première version croyait le reveal protégé par la clôture du mois — faux : le reveal, c'est
**l'émission**, enregistrée plus tard dans le mois. Les règles :

- **Le bouton « Révéler au cercle » vit sur le Bilan du mois clos**, à côté de « Copier pour
  l'antenne » — le même rituel de fin d'émission. Il n'apparaît qu'aux comptes entrés au cercle.
- **Bascule automatique au 1ᵉʳ du mois suivant la clôture** (UTC) : juillet, clos le 1ᵉʳ août, est
  auto-visible le 1ᵉʳ septembre. C'est un **prédicat de temps** (`is_month_revealed`), pas une action —
  aucun cron. La date de bascule est affichée sous le bouton : rien ne surprend.
- **Le verrou est côté serveur, jamais côté UI** (le patron des avis) : `get_circle_monthly_reports`
  sert la ligne verrouillée avec `report` **NULL** (l'existence = le teasing, la donnée = rien) ;
  `get_circle_monthly_picks` **filtre** les mois verrouillés. Conséquence automatique : la carte de
  paliste et le cumul annuel d'un ami **excluent** ses mois verrouillés (servir le cumul plein
  permettrait de déduire le score par soustraction).
- **À sens unique** — comme l'antenne : `monthly_reveals` n'a **aucune policy UPDATE ni DELETE**,
  l'irréversibilité est structurelle (prouvée par le test d'isolation en CI). On ne révèle qu'un mois
  **clos**.
- **À l'écran** : un mois verrouillé d'un ami s'affiche « 🔒 à révéler » — la ligne existe, **aucun
  chiffre**, hors classement, entre les classés et les « — ». MA propre ligne me montre toujours MES
  chiffres, avec un badge 🔒 tant que le cercle ne les voit pas. Le cumul annuel d'un ami « saute » à
  son reveal — voulu.

#### Le mode spectateur — mon profil vu par mon cercle (#252, 17/08/2026)

Le complément naturel du reveal : depuis le Profil (« 👀 Voir mon profil comme mon cercle »,
`/profil/apercu`), je vois ma fiche **telle que le cercle la voit** — on ne révèle plus à l'aveugle,
on vérifie. Les règles :

- **Jamais une simulation** : les deux RPC du cercle servent « amis acceptés **ou soi-même** » —
  la page rend mes lignes exactement comme elles partent chez mes amis, verrou compris (dernier
  mois clos non révélé : 🔒, `report` NULL, carte de paliste et cumul l'excluent). Une copie
  client de `is_month_revealed` finirait par dériver ; la vérité servie ne le peut pas. Aucune
  donnée nouvelle n'est exposée : on ne s'ouvre que soi, déjà lisible par RLS.
- **La parité spectateur ≡ ami est prouvée en CI** par le test d'isolation : mêmes lignes servies
  au propriétaire et à un ami accepté, mois verrouillé compris.
- **Le rendu est le composant partagé de la fiche ami** (`CircleMonthsList`) — la même garantie
  structurelle que la carte de paliste. Sur un mois 🔒, un raccourci mène au bouton « Révéler au
  cercle » du Bilan.
- **L'entrée n'apparaît qu'aux comptes entrés au cercle** : sans cercle, personne ne me voit —
  rien à montrer. Les surfaces existantes ne bougent pas : partout ailleurs, je vois TOUT de moi
  (RLS), le spectateur est la seule vue « servie ».

#### Le classement du cercle — privé, sans enjeu de barème

Chaque utilisateur a un cercle différent (mes amis ≠ les tiens) : un classement ne peut donc être que
**le mien, vu par moi** — moi + mes amis, triés par score. Ce n'est pas un mode compétition : pas de
bonus, pas de podium officiel, **un ordre d'affichage** dérivé des agrégats déjà servis.

- **Par mois clos** : je navigue de mois en mois, chaque mois a son tri.
- **Cumul de l'année** : la somme des mois clos de l'année — le fil « paliste de l'année ». **L'année du
  cumul est celle du dernier mois clos** (#366, 27/12/2026) : en janvier, c'est l'année qui vient de
  finir — le mois de l'émission qui en fait le bilan ne montre pas une année nouvelle vide — et le cumul
  bascule le 1ᵉʳ février, quand janvier se clôt. Même règle pour la carte de paliste (`cumulativeYearOf`).
  **Le cercle affiche les cumuls des années des DEUX derniers mois clos** (`cumulativeYearsOf`, review
  #367) : décembre s'auto-révèle le 1ᵉʳ février (§ reveal), donc en janvier le décembre d'un ami qui ne
  révèle pas à la main est encore 🔒 et son cumul de l'année écoulée court sur onze mois. En **février**,
  le cercle montre les deux : **Cumul de l'année nouvelle** (dès janvier clos) **et l'année
  écoulée**, désormais complète pour tout le monde (« complète » — tous ses mois révélés, pas figés : une édition rétroactive la recalcule encore ; condition dérivée de la règle de reveal, `isYearFullyRevealed`). De mars à décembre, l'année courante
  seule. La carte de paliste, plus compacte, suit le dernier mois clos : l'année nouvelle dès février.
  **Depuis #372 (29/12/2026), l'année écoulée n'est plus un cumul mais le palmarès de l'année** (§4.19,
  décision 14) : même place, plus riche (score, lectures, catégorie reine, « depuis oct. »), et l'ami dont
  décembre est 🔒 y est **hors classement** au lieu d'être classé sur onze mois. Le cumul simple ne reste
  que pour l'année en cours.
- **L'ami sans ligne un mois donné s'affiche « — », hors classement** : pas de ligne = pas de bilan à
  raconter. Le zéro reste réservé à un mois **joué** (une ligne existe : achats sans lecture, objectif
  raté…) — on ne confond pas « n'a rien fait » et « pas de bilan ».
- **L'ami pas encore révélé s'affiche « 🔒 à révéler », hors classement aussi** (#243) — trois états,
  trois rendus, jamais confondus : classé / 🔒 verrouillé / « — ». Ordre d'affichage : les classés, puis
  les 🔒, puis les « — ». Le podium d'un mois se remplit au fil des reveals du cercle.
- **Ex-aequo = même rang** : à score égal, pas de départage artificiel.
- Le « **meilleur paliste +5** » reste **P2** : il touche au barème et exigera de définir un cercle de
  référence officiel — précisément ce que la v1 ne veut pas trancher.

#### La surface : le Profil devient l'espace personnel

Le Profil d'aujourd'hui est une page de réglages. Il se refond en **espace personnel**, à deux étages :

- **Le moi public** — photo, pseudo, et la **carte de paliste** : distinctions cumulées par type,
  meilleur mois (score), total de l'année du cumul (celle du dernier mois clos, #366), nombre de lectures. Tout se dérive des agrégats —
  zéro donnée nouvelle, zéro recalcul du moteur, et **uniquement les mois clos** (la carte ne spoile pas
  le reveal : une distinction du mois courant n'y compte pas encore). Décisions du lot C (15/08/2026) :
  à **égalité** de meilleur mois, le plus **récent** l'emporte (la forme du moment bat le souvenir) ;
  l'année du cumul est celle du dernier mois clos (#366) — en janvier, l'année écoulée ; un total à
  **zéro** ne reste possible que pour un compte sans mois clos visible dans cette année — aucun, ou (vu par un ami) seulement des mois encore 🔒. La carte est aussi
  un aperçu honnête de *ce que tes amis voient de toi* — le **même composant** rend la mienne et celle
  d'une fiche ami, la garantie est structurelle — **à un mois près** : mon dernier mois clos y compte dès
  sa clôture, chez mes amis seulement à son reveal (#243). La vue exacte, c'est le spectateur (#252).
- **Le cercle** — demandes en attente en tête, liste d'amis, entrée vers les bilans comparés et les
  deux classements.
- **Le moi privé, replié** — exports, installation PWA, session, zone dangereuse descendent en
  sous-page `/profil/reglages`. **L'attribution GCD/Metron reste au pied du Profil** : c'est une
  obligation de licence (§6), pas un réglage.

#### Pas de notifications — une pastille

Une demande d'ami doit être **vue**, pas poussée : **pastille sur l'onglet Profil** (compte des demandes
en attente, chargé avec la nav) + section « Demandes » en tête de page. Le modèle est celui de la boîte
de finition (§4.13), pas du push. Le vrai système de notifications reste au backlog (§12) ; le jour où il
existera, les demandes s'y brancheront. Le retrait étant silencieux, la demande entrante est de toute
façon **la seule chose à signaler**.

#### L'architecture : des agrégats servis, jamais de RLS élargie

Le principe gravé dans le socle (#214) : un ami lit **les lignes `monthly_reports`** via une fonction
`security definer` dédiée qui **vérifie l'amitié**, jamais les lectures brutes — l'avis ne peut pas
fuiter, même par bug. Les policies RLS existantes (chacun ses lignes) ne bougent pas — **y compris
`profiles`** : lire le pseudo + photo d'autrui (recherche, liste d'amis, fiche) passe par la même porte
contrôlée, `profiles_select_own` ne s'élargit pas (la photo, elle, est déjà servie par URL — bucket
`avatars` public). Côté données : une table `friendships` (paire canonique, statut demande/acceptée,
qui a demandé — le schéma exact se documente en §7 à la livraison), `on delete cascade` des **deux**
côtés du lien (la suppression de compte #205 n'a rien de plus à faire), les quotas sur demande +
recherche, et **l'export (§4.10) embarque `friendships`** — le cercle fait partie de « tout ce que
l'app sait ».

#### La fraîcheur : un job mensuel, les visites au fil de l'eau

Les lignes d'agrégat sont entretenues par la page Bilan **du propriétaire** (#214) : sans filet, le
bilan d'août d'un ami n'existerait le 1er septembre que s'il a rouvert son Bilan depuis. Pour fiabiliser
le rendez-vous mensuel : un **job GitHub Actions le 1er du mois** (service-role, même moteur TS — le
moule exact des jobs Covers/Maintenance existants, ~2-3 min/mois sur un quota qui n'en voit rien)
matérialise les mois clos de **tous** les comptes. Les visites gardent la fraîcheur au fil de l'eau ;
si un trou subsiste malgré tout, la fiche ami affiche « bilan pas encore relevé », jamais un zéro
inventé.

#### Ce que la v1 ne construit pas

Le blocage de compte, l'opt-out de partage, le « meilleur paliste +5 » (P2), le push, et le modèle
follow asymétrique (écarté : il exigerait un réglage public/privé — plus de spec, pas moins).

### 4.15 La carte de partage — le bilan en image (décisions du 01/09/2026)

Pour l'émission : partager son bilan mensuel en **image** stylée, en plus du texte d'antenne. Les
décisions tranchées en discussion (août 2026, protos `docs/protos/`) :

- **v1 = la version « live » seulement** : pseudo, photo, **date** (« AOÛT 2026 » — zone pilotée
  par le moteur, vidée sur les fonds exprès ; décision du 02/09/2026, revenant sur le « live sans
  mois » initial : les templates ont leur cartouche de date), score du mois, jauges d'objectif,
  tableau des catégories — **sans les distinctions** (le suspense des révélations appartient à
  l'antenne). La version « classique » (distinctions 🏆🎉💀 en couvertures — la carte d'archive)
  est **remise à plus tard** : elle exigera sa propre déclinaison de fonds, avec une zone dédiée.
- **Jamais un nom subi sur une image** (#403). Une carte faite pour circuler n'écrit qu'un pseudo
  **confirmé** (§4.14, `cardNameOf`). Sans confirmation, la partie image de la feuille (mois ET année)
  est remplacée par la **porte du nom** (`CardNameGate`) : le nom actuel pré-rempli, modifiable,
  « Confirmer ce nom » l'enregistre (`confirmDisplayName` — qui n'écrase JAMAIS un pseudo confirmé
  entre-temps, dans un autre onglet : il rend alors le nom choisi) et la carte apparaît aussitôt. Le texte
  d'antenne, sans pseudo, n'attend rien ; la carte d'invité (nom saisi à la main) n'est pas concernée ;
  profil illisible = « Paliste », confirmé d'office (rien de personnel, rien à écraser).
  **La story plein écran de la rétrospective suit la même règle** (review #404 — elle se montre à
  l'antenne, se capture) : son en-tête ne nomme qu'un pseudo confirmé, sinon seulement « Ton année 2026 ».
- **Les noms longs passent sur deux lignes** (#403, `drawNameText`) — **seulement si elles l'écrivent plus
  grand qu'une ligne** (review #404 : un nom de 18 caractères à ×0,5 ne rapetisse jamais en se coupant).
  Deux lignes à ×0,46 au plus, interligne 1 — le bloc tient dans la boîte d'une ligne ; la coupe retenue
  est celle dont la plus large ligne est la plus étroite, mesurée. Le rétrécissement garde la ligne de base du corps plein : le bloc remonte
  d'une demi-capitale × (1 − échelle) pour garder le centre visuel sur lequel les cartouches sont calés
  (vérifié au rendu sur les 11 thèmes du mois et les 3 de l'année, pseudo de 32 caractères). Un seul
  mot ne se coupe pas ; le texte cintré (Carte au trésor) reste sur une ligne.
- **Des fonds fixes, l'app ne dessine que les données.** Les 11 thèmes (`docs/protos/templates/`,
  2:3, 1024×1536) partagent la **même grille** : UN fichier de coordonnées les sert tous, un thème
  de plus = une image de plus, zéro code. Seul le « Bonus +3 » reste incrusté dans les fonds →
  **à revérifier contre `lib/scoring/scale.ts` à chaque fond ajouté** (un barème divergent
  mentirait à l'antenne).
- **La colonne PTS dit ce que chaque ligne RAPPORTE (décision du 01/10/2026)**, pas le barème :
  « 37 issues → +18,5 », « 1 titre acheté non lu → −1 ». La colonne + le bonus d'objectif = le
  score du mois. Les fonds portaient le barème incrusté (+0,5, +1… −1) : ils ont été régénérés
  colonne PTS vide, et l'app dessine les points dans le style exact de l'ancien barème — police,
  corps, interlettrage et encres relevés par superposition (fond de prod − fond vierge), sur les
  lignes des compteurs (le centre réel des cellules, mesuré). Encre au signe : gain, malus, et un
  zéro neutre — un « 0 » rouge annoncerait un malus qui n'existe pas.
- **« Carte au trésor », le 11ᵉ thème (03/10/2026)** — fourni en modèle rempli + vierge, calé par
  superposition au vrai moteur (méthode : README des templates). La fidélité au modèle prime : le
  moteur gagne deux réglages optionnels, nés de ce fond — `arcRadius` (le pseudo suit l'arc de la
  bannière) et `scaleY` (le « +21 » du modèle, plus haut que la police la plus proche, retombe au
  pixel sur sa boîte). Les 10 autres thèmes n'en utilisent aucun.
- **Les 10 premiers thèmes recalés sur leurs modèles (03/10/2026)** — même méthode que « Carte au
  trésor » : polices criblées sur tout le catalogue Google, choisies à l'œil sur planches, calées
  au pixel au vrai moteur (README des templates). La fidélité au modèle prime sur la continuité :
  une police change dès qu'une autre colle mieux. Les compteurs, sans exemple au modèle, suivent
  la police de la colonne PTS ; les effets (dégradé, halo, contours) restent ceux d'origine.
- **Rendu côté client, au canvas** : tout est déjà dans le navigateur au moment du Bilan (rapport,
  avatar) — zéro coût serveur. Partage via `navigator.share({ files })` (feuille native mobile),
  repli téléchargement sur desktop. L'option **texte** existante reste : deux formats, deux usages
  (le texte se colle au conducteur, l'image se montre).
- **Parcours** : depuis « Partager mon bilan » → choix Texte / Image → choix du thème (aperçu),
  mémorisation du dernier thème utilisé.
- **Prérequis assets** : les fonds actuels ne sont **pas vierges** (`PSEUDO`, `+21`, `0 / 0`,
  `AOÛT 2026` incrustés — le mois DOIT être une zone vide, servie par l'app). À régénérer zones
  vides, ou assumer le recouvrement par flou local (jugé sur le proto). La police des chiffres est
  par thème, embarquée, `document.fonts.ready` avant de dessiner.

**La carte d'invité (décision du 03/09/2026)** — le live reçoit des invités qui n'utilisent pas
l'app ; ils méritent la même carte. Un **outil d'antenne** sous `/profil/carte-invite` (lien dans
les Réglages, section « Antenne ») : un formulaire — nom, photo, mois, lectures terminées par
catégorie, achats non lus, objectifs **facultatifs** — et la même carte au bout.

- **Zéro barème recopié, zéro rendu dupliqué** : les compteurs deviennent des **faits synthétiques**
  passés au vrai moteur (`buildGuestReport` → `computeMonthlyReport`), et la carte sort du même
  composeur (thèmes, aperçu canvas, partage natif/téléchargement) que la ShareSheet du Bilan.
  Malus, bonus +3 all-or-nothing et demi-points suivent le barème pour toujours.
- **Rien n'est enregistré** : l'invité n'existe pas en base, la photo reste un object URL local à
  l'appareil (comme le reste de la carte, rien ne part sur un serveur), fermer la page ne laisse
  aucune trace. Les saisies sont assainies (entiers [0, 999]) — une faute de frappe ne fabrique
  pas un million de faits.
- **La feuille sert aussi l'année** (#371, §4.19 décision 12) : le dialogue Texte / Image est commun
  (`components/share/share-sheet-dialog.tsx`), la partie image se passe en enfant. Le composeur est
  **générique sur la famille de cartes** (`ThemedCardComposer` + `CardKind` : thèmes, moteur, vignettes,
  clé de mémoire du thème) — `CardComposer` pour le mois (bilan, invité ; clé de mémoire inchangée),
  `YearCardComposer` pour l'année. Chaque famille arrive par son module : le bilan ne charge pas le moteur
  de l'année. Les briques canvas (polices, texte, avatar, export) sont communes (`lib/share/canvas-text.ts`).

### 4.16 La roulette de la PAL — tirer sa prochaine lecture au sort (#262, décisions du 01-03/09/2026)

Idée de Prem & Léna : laisser le hasard désigner la prochaine lecture, avec les couvertures en
vedette, dans l'esprit plateau de la DA. Maquette `docs/protos/proto-roulette.html` (3 variantes) —
la **variante A « la bande »** est validée : défilement horizontal sous un curseur dégradé,
décélération ~4 s, arrêt sur l'élue.

- **Point d'entrée** : bouton « 🎲 Tirage » dans la barre d'outils du segment Pile (à côté de la
  recherche et du tri), liseré magenta — jamais le dégradé plein, réservé aux CTA (design §2).
  Il ouvre un écran plein cadre « Prochaine lecture ». La barre d'outils (et donc le bouton)
  n'apparaît qu'à partir de **2 livres en pile** — un tirage à un candidat n'a pas d'objet ; le
  cas « tout est déjà en cours de lecture » est, lui, géré dans l'écran (message + tirage
  désactivé).
- **Filtres** : chips de catégories **multi-sélection**, seules les catégories réellement tirables
  sont proposées, avec leurs effectifs ; « Toutes » par défaut.
- **Périmètre** : la pile au sens §4.6 (possédés non lus), **en-cours exclus** — on ne tire pas au
  sort un livre déjà commencé. Un livre sans couverture concourt avec le placeholder maison.
- **Résultat** : l'élue en avant (halo cyan) + micro-confettis, deux gestes — **« Je commence »**
  (le vrai geste partagé §4.6, la lecture démarre) et **« Relancer »** à volonté (c'est un jeu, pas
  une punition). Fermer sans rien engager est toujours possible.
- **Le tirage n'écrit rien** : aucune trace en base tant que « Je commence » n'est pas tapé.
  Client pur (les `PalEntry` déjà dérivées) → zéro requête, zéro quota.
- **`prefers-reduced-motion`** : résultat instantané, sans défilement ni confettis (même garde JS
  que les confettis du Journal).
- **Mode « On continue une série »** (lot C de #289, §4.17) : un chip au-dessus des catégories, présent seulement
  s'il existe au moins un tome suivant dans la pile ; le vivier devient les tomes suivants possédés (dérivés par
  `nextInPileBookIds` — la roulette reste pure et ignore les séries, elle reçoit des ids), croisé ensuite avec les
  chips de catégories, dont les effectifs suivent. Rien d'autre ne bouge : bande, « Je commence », zéro écriture.
- Technique : hasard et filtrage dans `lib/pal/roulette.ts` (module pur, rng injectable, testé) ;
  mise en scène dans `components/pal/reading-roulette.tsx`.

---

### 4.17 Le suivi de séries — lus · dans la pile · total (décisions du 13/09/2026)

Idée de Prem & Léna : suivre sa progression dans une série — BD, manga, comics, roman — et un jour se
comparer dessus (« où en sont les copains ? »). Maquette `docs/protos/proto-series.html` (deux cadrans :
le segment « Séries » de la Biblio, et la retombée dans les Stats). **Le partage entre membres est un
objectif dès le départ** : il structure le modèle.

**Le principe** : la progression d'une série, ce sont trois nombres — **lus · dans la pile · total**. Les
deux premiers se **dérivent** des faits déjà en base (lectures terminées, possession, achats : la même
règle de pile que §4.6 et §4.13). Le troisième ne se dérive de rien : il est **déclaré par un humain** en
un geste (« 12 tomes » ou « parution en cours »), pré-rempli par GCD quand il sait, **jamais deviné,
jamais menti**. Tant qu'une info manque, la fiche le dit plutôt que d'afficher une jauge fausse.

**Ce que la mesure a changé (13/09/2026, prod, 4 comptes réels).** Le nom de série manque sur la majorité
des livres VF : 655 livres BnF, 82 avec une série (Léna : 458 livres BnF, 51 avec série). Cause : le
provider BnF lit le schéma **Dublin Core**, dont le titre est le titre d'épisode (« Ace entre en scène »),
et une regex « . N » devine le tome. Le schéma **`unimarcXchange`** de la même API SRU expose la zone
**461** (`$t` titre de la série, `$v` numéro de tome, `$0` identifiant BnF de la notice de série), la 200
`$h` (numéro de partie) et la 225 `$v` (numéro dans la collection). Sondage sur 80 ISBN BnF tirés au
hasard : **7 séries captées aujourd'hui → 40 par la seule 461 (36 avec numéro) → 49 en combinant
461 / 200$h / 225$v** ; les 31 restants sont surtout de vrais one-shots. Pièges mesurés : casse BnF
(« One piece » là où GCD écrit « One Piece »), `$t` pollué (« Fables / scénario, Bill Willingham »),
numéros en toutes lettres (« volume deux », « [Quatrième volume] », « tome I »), et le **225 `$v` d'un
roman est un numéro de collection** (« Le livre de poche 34028 »), jamais un tome. Autre mesure : les
séries sont petites (Prem : 88 séries dont 58 à un seul livre ; Léna : 158 dont 113) — **les singletons
sont du bruit**. Et notre import GCD **n'a ni total, ni `year_ended`, ni `is_current`** : le total ne
peut venir que d'une déclaration.

**Mesure après les deux rattrapages (14/09/2026, prod, mêmes 4 comptes).** Rattrapage BnF (`series:backfill-bnf`) :
578 livres BnF sans série relus, **320 comblés**, 257 vrais one-shots ou romans, 1 ISBN que la BnF ne connaît plus,
0 erreur → les livres BnF avec une série passent de **82 à 399 sur 655 (13 % → 61 %)**, dont 227 chez Léna.
Rattachement du parc (`series:link-backfill`) : **961 livres reliés à 430 séries** (485 par identifiant GCD, 299 par
identifiant BnF, 177 par nom seul, 0 GCD ambigu, 0 erreur). État du référentiel : 253 identifiants GCD, 123 BnF,
19 séries à plusieurs identifiants (les éditions), 3 homonymes normalisés distincts (deux identifiants GCD différents,
comme prévu), 0 livre nommé sans lien.

**Décisions produit (13/09/2026)** :

1. **Une vraie table de séries, partagée entre tous les comptes** (référentiel commun, comme GCD — pas une
   donnée personnelle). Une ligne par série : nom canonique, catégorie, et ses identifiants externes
   quand on les a (**série BnF** = `$0` de la 461, **série GCD** = `series_id`) — dans une table à part
   (`series_external_ids`), **plusieurs par série** : mesuré au lot 0 (#294), la BnF donne UNE notice de série
   PAR ÉDITION (One Piece 2003 ≠ One Piece 2013), et une fusion additionne les identifiants. Chaque livre pointe vers sa série
   (`books.series_id`, nullable) ; `books.series_name` reste le texte d'affichage et de transition, il ne
   disparaît pas. Ce qui est à l'utilisateur, c'est le **lien** livre → série ; la progression est
   **dérivée par utilisateur**, jamais stockée. Raison : « One Piece » (GCD, chez Prem) et « One piece »
   (BnF, chez Léna) doivent être **la même ligne** en base, sinon les bilans comparés par série seront
   faux à la première graphie différente.
2. **Rattachement au scan et à l'édition** : par identifiant externe d'abord, par **nom normalisé**
   ensuite (minuscules, sans accents, espaces réduits, `$t` coupé au « / »), création sinon. Jamais de
   rapprochement au jugé. Au scan, la série BnF se lit dans la **461**, puis le **200 `$h`**, puis le titre qui
   porte son tome ; **le 225 est ignoré en v1** — son `$v` est un numéro de collection pour les romans.
3. **Le fait de série** (total déclaré **ou** parution en cours) vit **sur la ligne partagée**, avec
   **qui** l'a déclaré et **quand**, visible sur la fiche (« 7 tomes, déclaré par Léna le 14/09 »). Un
   **historique en ajout seul** (une ligne par déclaration, jamais écrasée) permet de voir la valeur
   d'avant et de la remettre — pas d'interface de restauration en v1. **Une déclaration humaine
   l'emporte toujours sur une source externe.** Pas de rôles ni de modération : à 30-40 membres, le
   pseudo et l'historique suffisent.
4. **GCD réduit à un pré-remplissage vivant, jamais une vérité.** L'indice « N numéros parus d'après GCD »
   est le plus grand numéro numérique de la série dans notre import, **calculé à l'affichage** (index
   `gcd_issues (series_id, number)`), donc il monte tout seul à chaque rafraîchissement du dump (§6). Une
   série « parution en cours » n'a pas de total : la grille va jusqu'au plus grand entre le **possédé** et le
   **plancher** (#307, 14/09/2026 — le tome 2 d'Absolute Superman, connu de GCD, manquait à une fiche arrêtée au
   tome 1), « N pas possédés » se compte sur cette grille, le tome suivant peut être « il te manque le tome 2 »
   même sans le posséder, et la fiche dit d'où vient le plancher (« 2 numéros parus d'après GCD »). Un plancher
   n'est jamais un fait : il ne remplit ni le total ni la parution en cours. Une série avec total déclaré garde
   la grille du total et affiche, quand GCD dépasse, un geste d'un tap « GCD en connaît 15,
   mettre à jour » — **jamais de modification silencieuse**. C'est un plancher (import = codes-barres et
   ISBN seulement) : excellent pour les fascicules VO, correct en BD, faible en manga VF.
   **Le plancher VF vient de la BnF, par édition (#299, 14/09/2026).** Le total est une propriété de l'édition
   française, pas de l'œuvre (AniList et Wikidata décrivent l'œuvre ; Bédéthèque et Manga-news n'ont pas d'API et
   interdisent le scraping) — et la BnF ne clôt pas ses notices de série (mesuré : Fullmetal Alchemist chez
   Kurokawa, terminé, reste « 2005- » ; 1 notice sur 13 porte un nombre de volumes). Le « terminé » reste donc humain.
   Mais une recherche titre + auteur regroupée par la **notice de série** (461 `$0`, l'identifiant d'édition qu'on
   stocke) donne le **plus grand tome déposé pour cette édition** (mesuré : One Piece Glénat 111, Death Note Kana 13,
   Blacksad Dargaud 7, Dorohedoro Soleil 23 — le compte de notices, lui, est bruité par les rééditions). Trop lent
   pour la fiche (2 à 20 s par série) : un **job de nuit** (`series.yml`, 06:30 UTC, `series:bnf-floor`) relit 150
   séries par run — jamais relues d'abord, puis les plus anciennes —, une par une, 250 ms de politesse, pages de 100
   plafonnées à 5, 60 s par page, et pose `known_max` / `known_max_label` (l'éditeur) / `known_max_checked_at` sur
   l'identifiant d'édition (`series_external_ids`), jamais sur la série (une série fusionnée a plusieurs éditions).
   Un plancher introuvable est daté quand même ; un échec réseau n'écrit rien ; seule une panne généralisée ou une
   erreur de notre côté rend le run rouge. La fiche liste les planchers (« 111 tomes déposés à la BnF pour l'édition
   Glénat · 40 numéros parus d'après GCD »), le stepper part du plus grand, et « La BnF en connaît 112 → Mettre à
   jour » signale un total déclaré dépassé — même geste que GCD.
   **Le fait de série depuis GCD (décision de Prem du 14/09/2026, amendement à « jamais à ta place »).** Un plancher
   n'est pas un total : après la remise à zéro, 101 séries disaient « Total à déclarer » alors que GCD SAIT, pour
   77 d'entre elles, si la série est close (`is_current`) et son dernier numéro (`last_issue_id` → `number`). Ces
   champs entrent dans notre import (`gcd_series.is_current`, `year_ended`, `issue_count`, `last_number` — posés par
   `gcd-export.mjs` / `gcd-load.mjs`), et la synchronisation `sync_series_facts_from_gcd()` (service role, job
   `series:gcd-facts` chaque nuit et après chaque dump) **déclare le fait à la place de l'utilisateur** pour toute
   série reliée à GCD sans déclaration humaine : « parution en cours » si l'une de ses séries GCD est courante, sinon
   le plus grand dernier numéro connu comme total. Source `gcd`, auteur « GCD » (« 12 numéros, série close d'après
   GCD »), journalisé, **modifiable d'un tap**, une déclaration GCD suit GCD. Ce n'est plus deviner : c'est le fait
   d'une source qui modélise la fin de série. Les séries BnF et sans identifiant restent à déclarer, stepper pré-rempli.
   **Les sources valident ou remplacent un fait humain (#317, décision de Prem du 14/09/2026).** Quatre règles :
   (1) seules les valeurs DE FAIT remplacent — GCD « close, dernier N » / « en cours », AniList « terminée, N » / « en
   cours » — jamais un plancher (BnF, GCD « N parus ») ; (2) un fait humain **non verrouillé** différent est remplacé,
   **jamais en silence** : événement `source_override` (valeur d'avant + source), la dernière déclaration humaine reste
   sur la série (`human_*`) et la fiche dit « 15 numéros, série close d'après GCD — Léna avait dit 12 · Garder 12 » ;
   (3) **« Garder » verrouille** (`fact_locked_at`), comme toute déclaration humaine faite par-dessus un fait de
   source (choix informé) — plus aucune source ne repasse ; une déclaration faite quand aucune source ne sait n'est
   pas verrouillée ; (4) la **validation est visible** : une source qui dit la même chose que l'humain pose
   `fact_confirmed_by` et la fiche affiche « confirmé par GCD » (effacé par une nouvelle déclaration). AniList > GCD
   reste (un fait AniList n'est pas remplacé par GCD). Les romans, sans source de fait, gardent la valeur humaine
   souveraine — c'est le sens de la règle 1. Une seule règle en SQL : `sync_series_facts_from_gcd` délègue à
   `declare_series_fact_from_source`, qui rend `declared | overridden | confirmed | unchanged`.
   **AniList pour le manga (#304, 14/09/2026).** Aucune source ouverte ne décrit les parutions françaises (Électre et
   Dilicom sont payantes, Bédéthèque et Manga-news sans API, Wikidata trop bruité — sondé). Pour le manga, AniList
   décrit l'œuvre, et une édition française normale partage son découpage et son statut : mesuré sur les 20 séries
   manga de la base, **15 reconnues en rapprochement strict, 0 erreur**, les 5 autres étant des éditions spéciales
   (« Colossale », « Deluxe »), écartées à dessein. Le job `series:anilist-facts` (nuit, après GCD) traite les séries
   dont la majorité des livres sont des mangas : relecture par id si déjà rapproché, sinon recherche par titre et
   `matchAniListStrict` (titre normalisé égal à un titre ou synonyme, format MANGA, origine JP/KR/CN/TW — jamais le
   premier résultat) ; `FINISHED` + volumes → total, `RELEASING` → en cours, le reste rien. **Priorité humain >
   AniList > GCD** (AniList est plus frais : Jagaaan « en cours » chez GCD, « terminé, 14 volumes » chez AniList).
   Fiche : « 23 volumes, série terminée d'après AniList ». L'identifiant AniList vit sur `series_external_ids` ; une
   série non reconnue est retentée après 7 jours (`series.anilist_searched_at`).
   **Verdict des sources par médium (audit du 14/09/2026, #307/#308/#309, mesuré en prod sur 217 séries réelles).**
   BD : GCD (Glénat 2 234 séries françaises, Dargaud, Casterman, Dupuis, Soleil…) — 44 séries sur 48 reliées, 35
   faits. Comics VF Urban/Delcourt : GCD, à jour au dump. Comics VF Panini : **aucune source** — Panini n'est pas
   indexé par ISBN dans GCD (0 des 73 séries sans lien GCD n'a un ISBN connu de GCD), les homonymes GCD sont
   ambigus (Spider-Man : 8 séries françaises) ; seul un rattachement nom + éditeur, candidat unique, validé à la
   main (#309 ; l'éditeur stocké est le NOM de la maison, sans lieu d'édition — migration #314 : 646 livres et 629
   entrées de cache BnF « Urban comics (Paris) » nettoyés, l'ancien parseur Dublin Core collait le lieu). Manga : AniList (15/20, 0 erreur) et GCD (Ki-oon, Pika). Romans : BnF seule, plancher partiel
   (Dungeon Crawler Carl 3/5) et délai de dépôt légal > 5 mois (les tomes d'avril 2026 absents en septembre).
   **Écartés, mesurés** : Google Books (0 résultat pour Absolute Superman chez Urban ; `langRestrict=fr` renvoie
   les volumes DC en anglais), Inventaire et Wikidata (niveau œuvre, donc la VO : Dungeon Crawler Carl y a 8
   parties pour 5 tomes VF), Sudoc (vide), MangaDex (doublon d'AniList), Bédéthèque et Manga-news (sans API,
   scraping interdit), Électre et Dilicom (payants). Conséquence : la fiche **dit la limite** quand aucune source
   ne connaît la série (« aucune source ouverte ne décrit les parutions françaises des romans », « GCD n'indexe
   pas les parutions Panini ») plutôt qu'un silence.
   **GCD en direct (#308, 14/09/2026).** Le dump se recharge à la main (cookie de session exigé, 403 sans) et
   celui de prod avait deux mois et demi ; l'**API REST publique de comics.org** (JSON, sans clé, sans recherche —
   sondée le 14/09) suffit pour tout ce qui est DÉJÀ relié. Elle est **anonyme et quotée sur une fenêtre glissante d'une heure**
   (mesuré le 14/09 : ~20 appels, puis 429 avec `Retry-After: 1493` ; à la réouverture, seules les requêtes vieilles
   d'une heure ressortent) : le job `series:gcd-live` tourne donc **toutes les heures** (`series-gcd-live.yml`, suivi
   de `series:gcd-facts` pour que la fiche suive dans l'heure), 10 appels par run séries et fascicules confondus
   (deux runs voisins sur la même IP tiennent dans la fenêtre), une requête par seconde, arrêt net au premier 429 (le quota est par IP :
   un runner GitHub peut le trouver consommé — ce n'est pas une panne). Il relit les séries GCD reliées au
   référentiel — en cours (ou sans fin connue) d'abord, jamais relues puis les plus anciennes, closes une fois par
   mois (~100 séries en cours relues chaque jour ou deux) — et pose dans
   `gcd_series` le nombre de fascicules, le dernier numéro (jamais en baisse ; le plus grand numéro numérique des
   descripteurs, cinq chiffres au plus), l'année de fin et `is_current` **vers `false` seulement** (l'API ne
   l'expose pas, on ne devine pas une reprise), plus `live_checked_at` ; et dans `gcd_issues` les fascicules
   absents (5 par série et par run), normalisés comme l'export — un numéro qui est une année (intégrales « 1996 »)
   n'est jamais un dernier numéro. **Un tome paru chez Urban se scanne et s'affiche comme manquant dans les heures
   qui suivent son indexation sur comics.org.** Panne ≠ absence : 404 = série disparue chez GCD (journalisée,
   datée, jamais supprimée), 403/5xx = série non datée, relue au run suivant ; aucune réponse sans que ce soit le
   quota = run rouge. Le rechargement du dump écrase ces lignes par les siennes et vide
   `live_checked_at` : tout se relit. Aucun contournement si Cloudflare refuse le runner GitHub : le job tourne
   alors en local, et on le dit.
5. **La section « Séries en cours » des Stats et son catalogue GCD (§4.5, lot B de #30) sont retirés** :
   les « trois silences » n'ont plus d'objet, le nouveau modèle marche pour la BnF, donc pour Léna. Perte
   assumée : une série GCD lue jusqu'au 5 sans total déclaré disait « tome 6 à lire », elle dira « total
   à déclarer » (pré-rempli à 6 par l'indice). `series-catalog.ts` et sa requête bornée disparaissent ; GCD
   continue de poser le numéro de tome au scan.
6. **Seuil d'apparition** dans le segment : **au moins 2 livres**, ou 1 livre avec un fait (déclaré par un
   humain ou posé par une source), ou 1 livre avec un **plancher** (#307, 14/09/2026 : Dungeon Crawler Carl, 1 lu,
   la BnF en connaît 3 → « il te manque le tome 2 » est une information). Seul un tome dont aucune source ne sait
   rien reste replié en bas du segment, avec sa porte vers la fiche pour déclarer (#306).
7. **Les états** : « En cours », « À jour » (parution en cours, tout ce qui est **paru et connu** est lu — le
   plancher compte, #307), « **À commencer** » (#323/#325, 14/09/2026 : rien de lu, des tomes dans la pile — un
   badge sur l'état « en cours », pas un sixième état ; ces séries forment leur groupe, après les en cours,
   et ont leur chip ; **les chips sont exclusives** : « En cours » ne les inclut pas ; ordre du segment : en cours,
   à commencer, à jour, complètes), « Complète »
   (total déclaré atteint — jamais sans total), « Total à déclarer », « ≈ approximatif » (un tome lu sans
   numéro : jauge et suivant restent muets plutôt que faux, un tap sur la case « ? » règle ça).
8. **Le tome suivant** = le plus petit numéro non lu, règle de #30 conservée : « à lire, il est dans ta
   pile » s'il est possédé, « il te manque le tome N » sinon (N ≤ total, ou ≤ plus grand entre possédé et
   plancher — #307).
9. **Fusion et renommage de séries** — rayon global, donc prudence structurelle : deux séries portant deux
   identifiants **GCD** différents refusent la fusion (même garde que `merge_books` et ses deux codes-barres ;
   pas pour la BnF, dont les notices sont par édition) ; la fusion n'est **proposée** que sur égalité de nom normalisé, entre séries où la
   personne possède au moins un livre de chaque ; renommage et fusion sont journalisés avec auteur.
10. **Intégrales et omnibus : hors v1.** Un omnibus compte pour 1 avec son numéro. Besoin noté au backlog :
    « couvre les tomes X à Y ».
11. **Périmètre romans** : la 461 couvre aussi les cycles (Dune mesuré). Même modèle, aucun cas particulier.
12. **Rattrapage des livres existants** : script one-shot qui re-résout par ISBN les livres BnF sans série
    et **ne remplit que les champs vides** (la règle du rescan, `mergeBookFieldsOnRescan`), tous comptes,
    sans demander, comptes journalisés — comme la réparation de couvertures.
13. **Pas de ligne de série dans le texte copiable du bilan** ni dans la carte image (jugée sans utilité).
14. **Export et suppression RGPD** couvrent le lien livre → série et les déclarations de l'utilisateur dès
    la migration ; **cloisonnement prouvé en CI** (le test d'isolation s'étend : les séries sont lisibles
    par tous, les liens et la progression ne fuient pas).
15. **Risques acceptés (review #295)** : `find_or_create_series` n'est **pas** sous quota — la rafale (80 scans)
    grillerait `series_write` et perdrait des liens ; un compte peut donc créer des lignes du référentiel sans
    borne, comme il crée des livres (`created_by` posé, fusion à la main). **Renommer une série ne périme pas
    les mois clos** : `books_bump_fact_version` ne surveille pas `series_name`, les agrégats du cercle gardent
    l'ancien nom jusqu'au prochain bump (cosmétique). **La catégorie de la série** (`series.category`) est celle
    du premier tome rattaché et n'est jamais révisée : les surfaces (lot B) affichent la catégorie **dérivée des
    livres de l'utilisateur** (majorité), pas la colonne.

**Les surfaces** : la Biblio gagne un **3ᵉ segment « Séries »** (`?vue=series`, livré au lot B #292 : cartes
triées **par groupe** — en cours, à commencer, à jour, complètes (#323/#325, ordre de Prem) — puis par dette décroissante, jauge
vert = lu / ambre = pile, chips EXCLUSIVES Toutes / À commencer / En cours / À jour / Complètes avec effectifs —
« Toutes » par défaut : ce qui reste à lire vient en premier de lui-même ; « En cours » regroupe « Total à
déclarer » et « ≈ approximatif », pas les séries à commencer —, bannière de fusion sur la
première paire de graphies non ignorée ; **#319 / #321, 14/09/2026** : une **recherche par nom** (même
normalisation que la Biblio, valable aussi sur les séries repliées) et un **sélecteur de type** sur la même rangée
— les catégories présentes seulement, avec compte, affiché à partir de deux catégories —, puis les chips d'état
sur UNE rangée qui défile au doigt sans barre visible (le retour à la ligne et le scrollbar ont été jugés moches :
patron natif) ; les trois se cumulent, les compteurs d'état disent ce qu'il reste, le bandeau de synthèse reste
celui du parc ; rien n'est persisté) ; la **fiche série** (`?serie=<id>`, plein cadre : grands compteurs,
carte « à lire ensuite » / « il te manque » / « à jour » / « complète », avertissement « approximatif », grille
1..gridMax avec le suivant surligné et les cases « ? » des tomes lus sans numéro, légende, total avec son auteur
— « toi », le pseudo d'un ami, sinon « un membre » —, « GCD en connaît N → Mettre à jour », stepper pré-rempli par
l'indice GCD sinon max(possédé, 10), « Renommer » inline) ; le **champ Série de l'édition de fiche** en combobox
(suggestions du référentiel par préfixe normalisé, 8 au plus — choisir pose le nom exact, le rattachement par nom
normalisé fait le reste) ; les **Stats** « Mes séries » et le mode roulette livrés au lot C (#293) ; « Ce sont deux séries » mémorisé en `localStorage`
(`objectif-pal.series-merge-ignored`), jamais en base ; numéroter un tome = `setVolumeNumber` (le chemin d'écriture
de l'édition de fiche, réduit à `issue_number`, numéro canonisé ou refusé) ; les **Stats** (tuiles En cours / À jour / Complètes / Tomes en
dette, « dette de série » = possédés pas lus, « à lire ensuite ») ; la **roulette** §4.16 gagne un mode
« on continue une série » qui ne tire que parmi les tomes suivants possédés.

**Les lots** (epic #289) : **0** (#290) la donnée (BnF UNIMARC + normalisation + rattrapage) — vaut seul, sert
tout de suite le journal, les filtres, les stats et Comic Vine ; **A** (#291) le modèle (table partagée, liens,
faits, historique, RPC de fusion/renommage, dérivation pure `lib/series/`) ; **B** (#292) la surface (segment,
fiche, trois gestes) ; **C** (#293) les retombées (Stats, roulette).

---

### 4.18 Internationalisation — préparer le terrain (décisions du 17/09/2026)

> Épic GitHub : **#328**. Rien n'est traduit à ce jour : cette section fixe les **décisions structurantes**
> pour que la bascule vers une deuxième langue reste possible sans rien casser, et le **lot d'hygiène** qui
> garde la porte ouverte pendant qu'on continue à construire en français.

**Le terrain, mesuré le 17/09/2026.** Le français vit dans ~90 fichiers JSX (~800-1 000 chaînes), ~124 chaînes
dans `lib/` (13 Server Actions, texte copiable du bilan, copy des séries), **15 phrases** `raise exception 'UX: …'`
distinctes en SQL, dans 6 fonctions (~62 occurrences dans les migrations, à cause des `create or replace`
successifs), 1 module de dates (`lib/dates.ts`, sans `Intl`), 5 sites `"fr-FR"`, 23 `localeCompare` (dont 7
avec `"fr"` explicite, le reste sans locale). **Ce qui est déjà neutre** : les enums SQL, le jsonb de
`monthly_reports`, l'export CSV (colonnes anglaises), la recherche du journal (`unaccent` + `lower`, aucun
dictionnaire `french`), le callback d'auth (des codes, pas des phrases). Les composants `components/ui/` le sont
**presque** : 3 restes (`stars.tsx` en `"fr-FR"`, les aria-labels de `book-row.tsx` et `sort-select.tsx`).
**Ce qui est le plus coûteux** : les cartes de partage (§4.15) — les libellés du tableau sont **cuits dans les
11 fonds WebP**, le moteur ne dessine que des **valeurs** (pseudo, mois, score, initiale, cellules d'objectif,
compteurs et points) ; polices auto-hébergées **latin seulement**.

**Décisions (toutes tranchées).**

1. **La locale vit dans le profil, pas dans l'URL.** Pas de segment `/[lang]/` : l'app est une PWA derrière une
   auth, sans robots ni sitemap — le routage i18n de Next n'apporte rien et coûterait proxy, matcher, chemins
   publics, nav et tests. Colonne `profiles.locale` (à créer au moment du chantier) + cookie pour le premier
   rendu serveur.
2. **Les URL et clés de query en français sont gelées** : notamment `/bibliotheque`, `/bilan`, `/journal`,
   `/finition`, `/profil/…`, `vue=` (`pile`, `tous`, `series`, `stats`), `etat=`, `serie=`, `mois=`, `livre=`,
   `categorie=`, et les valeurs de `tri` (`ajout`, `activite`, `titre`, `parution`…). Ce sont des **identifiants
   opaques**, comme des slugs. On ne les traduira jamais.
3. **Réglage explicite** dans `/profil/reglages`, avec la langue du navigateur comme valeur par défaut au premier
   login. Un lecteur francophone sur un téléphone en anglais doit pouvoir rester en français.
4. **Bibliothèque : `next-intl`, en mode sans routage.** Messages ICU (pluriels, genre), `getTranslations` dans
   les Server Actions pour traduire les erreurs côté serveur, messages découpés par page.
5. **Restent en français quelle que soit la langue de l'UI, au premier lot** : les cartes de partage (§4.15), le
   texte copiable « pour l'antenne » (§4.7, lu par Léna), et la chaîne d'identification (BnF est un dépôt légal
   français : le taux de reconnaissance ne suit pas la langue de l'UI — à dire honnêtement, pas à vendre).
6. **Les refus SQL lèvent une clé, pas une phrase.** Le préfixe `UX: ` reste, suivi d'une **clé stable**
   (`UX: series_name_invalid`) ; `userFacingSqlError` (`lib/supabase/user-facing-sql-error.ts`, point d'entrée
   unique) la traduit via un catalogue TypeScript (`SQL_USER_MESSAGES`, **livré le 30/12/2026**, #329 PR 3). Une
   **phrase** (les 15 d'avant le lot 0) s'affiche telle quelle et migre au fil de l'eau ; une **clé** absente du
   catalogue est un oubli de développeur — journalisée, remplacée par le message générique, jamais affichée brute.
   Le partage est structurel : un texte avec une espace est une phrase, un texte d'un seul tenant est une clé (même
   mal formée, `seriesNameInvalid` ne s'affiche jamais). **Obligatoire pour toute nouvelle RPC** : elle lève une clé
   en snake_case, et le même commit en ajoute la phrase au catalogue — un test de contrat lit chaque refus `UX:` des
   migrations et casse sur une clé absente (`lib/supabase/user-facing-sql-error.test.ts`).

**Le lot d'hygiène (lot 0, livré du 29 au 30/12/2026 — PRs #417, #418, #419).** Un module `lib/locale.ts` qui porte la locale de l'app et
centralise **collation** (`compareText`), **casse** (`toUpperCase` / `toLowerCase` localisés), **nombres** et
**pluriel** (`Intl.PluralRules`) ; `lang` du layout, de la page d'erreur globale et du manifest lus depuis la
même constante ; les dates écrites par `Intl.DateTimeFormat` sans « French » dans le nom (finalement dans
`lib/locale.ts`, voir la PR 3 ci-dessous) ; le
**catalogue des clés SQL** de `userFacingSqlError` (décision 6). Il lève au passage une **incohérence latente** :
certains tris des stats (`lib/stats/compute-stats.ts`) n'ont pas de locale alors que « Mes séries »
(`lib/series/derive-series.ts`) trie avec `"fr"`. Aucun écart visible aujourd'hui (la collation `fr` est celle
par défaut, et ces tris ne départagent que des égalités), mais l'ordre dépendrait de la locale de l'appareil
(`sv`, `fr-CA`…).

**Règles de code** (reportées dans CLAUDE.md) : aucune logique linguistique **nouvelle** dans le code (pas de
`n > 1 ? "s" : ""`, pas de `pt`/`pts` à la main, pas de virgule décimale posée en dur, pas de `"fr"` en dur) — on
passe par `lib/locale.ts`. **Tant que le lot 0 #329 n'est pas livré** (c'est le cas au 27/12/2026), on ne crée
pas de nouveau patron : on réutilise l'existant au même endroit, pour que le lot 0 n'ait qu'un site de plus à
remplacer. Les points et la virgule passent par `formatPoints` / `formatPointsLabel`
(`lib/scoring/report-text.ts`), et le pluriel reste dans le fichier de copy du domaine. **`lib/locale.ts` existe depuis #370 (27/12/2026)** avec la collation (`compareText`, `compareNames`), les nombres
(`formatNumber`) et le pluriel (`pluralize`, `pluralNoun`) : tout code NOUVEAU s'en sert.

**Lot 0, PR 1 (#329, 30/12/2026) — collation, casse, `lang`.** Tous les tris de noms passent par `compareText`
(pseudos : `compareNames`), Stats et segment Séries compris — l'incohérence ci-dessus est levée, un test croisé
range les mêmes noms piégeux (accents, casse, ligature, Å) dans le même ordre des deux côtés, sous un `localeCompare`
simulé en suédois (il rougit sur l'ancien `compute-stats.ts`). La casse **d'affichage** (cartes, initiales d'avatar,
majuscule de phrase) passe par `toUpperText` / `toLowerText` : celle de `fr` est celle de `fr-FR` (seules tr, az
et lt ont des règles propres), la parité pixel des cartes (§4.15) tient, testée sur tout le plan multilingue de base
et les cas contextuels. La casse **technique** (codes, ISBN, normalisation) reste `toUpperCase()` : ce n'est pas du
texte lu. Le `lang` du layout, de la page d'erreur
et du manifeste vient de `APP_LANG`. Les tris de **dates ISO** ne sont pas une question de langue (décision 3 du
ticket) : ils passent par `compareIsoDates` (`lib/dates.ts`, l'ordre des caractères), qui ne dépend plus de la
langue du navigateur — et range enfin un horodatage PostgREST `…00+00:00` avant `…00.5+00:00`. **Une règle
ESLint** (`no-restricted-syntax`, `eslint.config.mjs`) interdit désormais `localeCompare`, `toLocale*`, les
formateurs `Intl` et un `lang` littéral hors de `lib/locale.ts` (tests exceptés ; deux exceptions justifiées sur
place, purement techniques : l'extraction de date de `lib/dates.ts` et le découpage en graphèmes des cartes) : la
convention ne tient plus à la vigilance. Hors
champ : les scripts `.mjs` de mesure GCD (Node pur, journaux de console).

**Lot 0, PR 2 (#329, 30/12/2026) — pluriels, points, rangs.** Plus aucun accord à la main : le nombre et son nom
passent par `pluralize` (« 3 lectures »), le nom seul par `pluralNoun` (le chiffre stylé à part), et une
**phrase entière** qui change avec le nombre (« ce livre » / « ces 3 livres », un verbe conjugué, « l'autre
tome ») par `pluralSelect(count, { exactlyOne?, one, other })` — la forme d'un message ICU : `one` et `other` sont
des CATÉGORIES de la locale (en `fr`, « one » couvre aussi 0 ; en russe, 21), leurs textes portent donc le nombre ;
`exactlyOne` (le `=1` d'ICU) porte ce qui ne vaut que pour un (« ce livre », « l'autre tome »). Les points : la virgule vient de
`formatNumber` (le moins reste U+2212), l'unité de `pointsUnit` (« pt » sous 2, « pts » à partir de 2 : la
règle `fr` des `Intl.PluralRules`, 0, 0,5, 1 et 1,5 singuliers) — dans le texte d'antenne, le toast et le Bilan.
Le rang du cercle (« 1er », « 2e ») vient des règles **ordinales** (`formatRank`). Changements visibles, voulus :
la confirmation de fusion dit « « Akira » récupérera 2 lectures et 1 achat » (fini « lecture(s) », et la tournure
ne s'accorde plus avec ce qu'elle annonce) ; les totaux au singulier sont justes (« 1 volume », « Le tome est
lu », « 1 page ») ; le barème de la carte invitée dit « +2 pts » ; un nombre à 4 chiffres est groupé à la
française (« 1 234 », espace fine insécable U+202F). **Les polices des cartes n'ont PAS U+202F** (mesuré sur
les 47 woff2 de `public/share/fonts`, toutes ont U+00A0 et U+2212) : le moteur la remplace par U+00A0 avant de
dessiner (`toCardGlyphs`, `lib/share/canvas-text.ts`), et un test de contrat lit la table `cmap` de chaque police
pour tout caractère que les nombres et les points lui envoient (`lib/share/card-fonts.test.ts`). La règle ESLint
refuse aussi `? "s" : ""` (chaîne ou gabarit), `? "pts" : "pt"`, « (s) » et un « pt » écrit après un nombre.

**Lot 0, PR 3 (#329, 30/12/2026) — dates écrites et catalogue SQL : le lot 0 est complet.** Les dates à l'écran
passent par `Intl.DateTimeFormat` : `formatDate` (« 14/07/2026 »), `formatMonth` (« juillet 2026 ») et
`formatMonthName` (« juillet ») remplacent les `format*French` et la table `FRENCH_MONTHS`. Ils vivent dans
`lib/locale.ts`, pas dans `lib/dates.ts` comme le ticket le prévoyait : écrire une date est de la langue (la
règle ESLint de la PR 1 y réserve les formateurs `Intl`, et `formatShortMonth` de #372 y était déjà) ;
`lib/dates.ts` reste l'arithmétique du calendrier. Leurs tests ont suivi, assertions inchangées, plus une
parité avec l'ancien découpage sur chaque jour de 1999 à 2001 et chaque mois de 1800 à 2100. Écrits en UTC
(une date calendaire n'a pas de fuseau), par `setUTCFullYear` (pas `Date.UTC`, qui lit l'an 50 comme 1950), et
une valeur abîmée — y compris un mois ou un jour hors bornes, que `Date` ferait déborder sur le voisin
(contrôle aller-retour) — ressort telle quelle au lieu de lever. Seul écart assumé : une année antérieure à l'an
1000 perd ses zéros de tête (« 01/03/50 »), qu'aucune date de l'app n'atteint. Le catalogue des refus SQL : décision 6 ci-dessus.
Les libellés d'un domaine vivent dans son fichier de copy
(`lib/series/copy.ts`, `lib/books/categories.ts`, `lib/books/pick-kinds.ts`).

**Ce qui n'est PAS décidé** (et n'a pas à l'être aujourd'hui) : la deuxième langue elle-même, la date du
chantier, et le sort des cartes : refaire les 11 fonds par langue, ou refondre les thèmes pour que le moteur
dessine les libellés. La seconde option est l'orientation du 17/09, mais elle contredit la règle en vigueur
en §4.15 (« l'app ne dessine que les données… un thème de plus = une image de plus ») : d'ici une décision, un
nouveau thème suit la §4.15.

### 4.19 La rétrospective de l'année (epic #369, lot A #370, décisions du 27/12/2026)

> Maquette : `docs/protos/proto-year-review.html`. Lots : **A #370** (moteur + story + entrées), B #371 (carte et
> texte d'antenne de l'année, livré), C #372 (palmarès du cercle, livré — décision 14), D #373 (« œuvre de l'année »,
> livré — décision 15).

**Ce que c'est.** Une story plein écran qui raconte une année **close** : volume, catégorie reine, mois record,
voyage de la pile, score, mieux notés, distinctions, série, abandons, éditeur, récap. Rien n'est stocké :
`deriveYearReview` (`lib/year-review/derive-year-review.ts`, pure, testée) recalcule à la volée depuis les faits,
donc une édition rétroactive corrige la rétrospective toute seule. Elle ne réécrit aucune règle : la pile vient de
`bookToMovement`, le score de `computeMonthlyReport` mois par mois, l'activité de `listClosedActivityMonths`,
abandons et reprises de `summarizeReadingEvents` — le module ne fait que filtrer par année.

**Décisions.**

1. **Entrée.** Rien avant le 1ᵉʳ janvier : le score de l'année est une somme de mois clos. Du 15 au 31 décembre,
   une ligne calme en tête du volet Bilan annonce la date ; tout janvier, une **bannière** ; dès le 1ᵉʳ janvier
   et pour toujours, **« Mes années »** en tête du volet Stats (une puce par année close avec au moins une lecture
   datée). Rien ne s'annonce pour une année sans lecture datée. Les règles vivent dans
   `lib/year-review/availability.ts` (pur, la date du jour en argument — fuseau de l'appareil).
2. **Route** `/bilan/annee/2026` (URL française gelée, §4.18). Un segment qui n'est pas une année → 404 ; une
   année future ou sans lecture n'est **pas** une erreur : une carte calme donne rendez-vous. La story est une
   **vraie modale** (`role="dialog"`, portée dans `<body>`, le reste de la page `inert`) au-dessus de la barre
   d'onglets — pas de groupe de routes dédié. Rien ne se dérive avant de connaître le **jour de l'appareil**
   (`useDeviceToday`) : au réveillon, le serveur (UTC) n'a pas encore clos l'année quand Paris l'a fait.
3. **Story au tap, jamais d'avance automatique** — le rythme appartient à l'antenne. Tiers gauche = retour, le
   reste = suivant, flèches du clavier (sans modificateur : Alt+← reste au navigateur), Échap et ✕ ramènent
   d'où l'on vient (volet Bilan, ou Stats via `?depuis=stats`), boutons « Écran précédent / suivant »
   visibles au focus pour le clavier et les lecteurs d'écran. Les animations (barres qui poussent, entrée des
   écrans) sont coupées par le bloc `prefers-reduced-motion` global.
4. **Seules les lectures datées ont une année** (§4.13). Les « déjà lu » sans date sont comptés à part et nommés
   (« Hors de l'année »), jamais glissés dans un mois. Une relecture compte deux fois, comme les Stats.
5. **L'arrivée** (`profiles.created_at`, au mois du fuseau de l'appareil). Dans l'année : « dont 12 depuis ton
   arrivée en juillet » ; les lectures rétrodatées d'avant l'arrivée comptent (leurs points sont dans les bilans
   de ces mois) et sont **hachurées** sur le graphe. Arrivée **après** l'année (une année entièrement rétrodatée) :
   « Avant ton arrivée dans l'app », les douze mois hachurés.
6. **Pas de « PAL au 1ᵉʳ janvier »** : l'app ne la connaît pas. Le voyage part d'un **« au départ »** = l'étagère
   d'avant (sans date) + les mouvements datés d'avant l'année, et arrive à la taille fin décembre ; une entrée
   datée après l'année est ignorée. Entrées, sorties lues et cessions sont séparées (#142), le solde qui fond est
   vert. Les lectures d'emprunt sont rappelées : des points, jamais une sortie de pile (§4.5) — « dont N à la
   médiathèque » quand il y en a (#439). **Le prêteur de l'année** suit : la personne nommée qui m'a prêté le plus
   de livres différents, à partir de 2 (« Léna t'a prêté 4 livres cette année. »), noms comparés sans casse ni
   accents, la graphie la plus récente affichée, à égalité la lecture la plus récente. Une médiathèque n'est
   jamais « le prêteur ». **Son nom reste dans l'app** : ni texte d'antenne, ni carte image, ni cercle (même
   règle que l'œuvre de l'année, décision 15). Le texte d'antenne ajoute seulement, quand la médiathèque y
   figure, « Lectures d'emprunt : N, dont M à la médiathèque ». Une **sortie sans
   date** (« lecture passée », #256) d'un livre **entré dans l'année** n'est ni retirée du départ — il n'y était
   pas — ni rangée dans les sorties : comptée à part et dite, elle est partie avant fin décembre (review #375 ;
   entré avant l'année, il rejoint la ligne de base comme sur la courbe des Stats). Un livre de l'**étagère
   d'avant** (possédé sans date) lu dans l'année **après sa déclaration** part du départ et compte dans les
   sorties lues, comme tout autre livre (règle partagée `derivePileStatus`, §4.13, #378). Le paragraphe qui le
   disait à part (`shelfRead`, #375) est retiré : le cas n'existe plus. En story complète,
   une pile qui n'a jamais rien porté (lecteur 100 % emprunts) masque son écran.
   **L'étagère d'avant n'entre dans le stock d'une année que si l'app la connaissait au 31/12** (#388, 29/12/2026) :
   un livre possédé **sans date** dont la **première trace** de possession — la plus ancienne de
   `ownerships.created_at` et `declared_at`, jour dans `APP_TIME_ZONE` (le 31/12 à 23 h 30 UTC est déjà le
   1ᵉʳ janvier à Paris) — tombe après l'année n'existe pas pour elle : ni au départ, ni à l'arrivée, ni dans ses
   sorties s'il est lu ou cédé ensuite. Il rejoint le stock de départ de l'année de sa déclaration. Pourquoi la
   première trace et pas `declared_at` seul (review #406) : **rouvrir** un épisode clos remet `declared_at` à
   maintenant sur la même ligne (la règle #378 en a besoin), et une **fusion** garde le plus ancien `created_at`
   des deux possessions tout en prenant le `declared_at` de l'épisode courant (#387) — ni l'une ni l'autre ne
   doit réécrire une année close. Une trace
   illisible ne retire rien. **Les années d'avant l'arrivée** n'ont donc pas d'étagère au départ (tout y a été
   déclaré après coup) : seuls leurs mouvements datés — l'app ne connaissait pas l'étagère, elle ne l'invente pas.
   **Même borne pour les lectures d'emprunt** : « possédé » se juge à la fin de l'année (achat daté avant le
   31/12, possession datée avant, ou connue avant), pas au jour d'aujourd'hui — un emprunt lu en 2026 le reste
   quand le livre est déclaré possédé en janvier 2027. Sans
   cette borne, la story d'une année close bougerait à chaque scan d'étagère de janvier (mesure du 29/12 : 32
   étagères déclarées en décembre sur le compte de Prem, 0 après le 31/12 — la rétrospective 2026 est inchangée ;
   aucune lecture en 2025, donc pas de story d'avant l'arrivée touchée).
   Une possession **datée** (« je le possède depuis mai 2025 ») garde sa date, même déclarée plus tard. La borne
   est propre à la rétrospective : la règle de pile partagée (`derivePileStatus`) et l'appartenance du jour ne
   bougent pas.
7. **Score de l'année = la somme des douze bilans mensuels**, zéro règle nouvelle (test d'égalité). **Meilleur
   mois** : en lectures, à égalité le plus ancien (règle des Stats) ; au score, parmi les mois d'activité, à
   égalité le plus récent (règle de la carte de paliste).
8. **Seuils** (`YEAR_REVIEW_THRESHOLDS`) : story complète si **≥ 3 mois** d'activité datée **et ≥ 10 lectures**
   datées ; sinon, dès une lecture datée, **« Tes débuts »** en 5 écrans (couverture, volume, pile, score, récap) ;
   à zéro, la carte « rendez-vous ». Par écran : série si une série gagne **≥ 2 tomes** (livres distincts, seuil
   §4.17), éditeur si **≥ 3 lectures**, mieux notés dès une lecture notée, abandons dès un abandon. Un écran sans
   données ne s'empile pas.
9. **Les mieux notés** : toutes les lectures à la meilleure note, sans départage (3 couvertures puis « +N »). Les
   notes n'apparaissent que dans **ma** story. **Distinctions** = le récapitulatif des choix mensuels (§4.4).
10. **La série** se compte sur `series_name`, comme les Stats — pas sur `loadSeriesProgress` (§4.17) : la story
    dit « +N tomes lus en 2026 · M en tout », sans total déclaré. À rebrancher sur le référentiel si on veut la
    grille des tomes de la maquette.
11. **Pas de notification push** pour annoncer la rétrospective : l'app n'a pas d'infrastructure push ; la
    bannière de janvier suffit.

12. **Partager mon année** (lot B #371 — PR 1, le texte, livrée le 28/12/2026). Au récap de la story, le
    bouton « Partager mon année ↗ » ouvre **la même feuille Texte / Image** que le bilan du mois
    (`ShareSheetDialog`, commune aux deux ; le geste de partage du texte aussi, `useShareText` : feuille native,
    repli copie, puis zone sélectionnable). La feuille, le toast et le repli vivent **dans** le calque de la story
    (le reste du document est `inert`). La feuille ouverte rend la story inerte ; le focus y entre (sur le
    texte) et revient au bouton à la fermeture ; Échap ferme la feuille sans fermer la story ; les flèches ne
    tournent pas les écrans derrière elle. **Le texte d'antenne** (`yearReviewToText`, `lib/year-review/share-text.ts`,
    pur et testé) suit le format du bilan du mois : titre (« rétrospective » ou « mes débuts », « avant mon arrivée
    dans l'app » si l'arrivée est postérieure à l'année), lectures terminées — avec « dont N depuis mon arrivée en
    juillet » quand le total compte des « déjà lu » rétrodatés d'avant l'arrivée, même règle que la story (review
    #401 : « depuis juillet » au titre laissait croire que tout datait d'après) — et pages (« sur N lectures où
    c'est connu » quand certaines ne le sont pas), une ligne par catégorie avec ses
    points, achats non lus, objectifs atteints (s'il y en a eu), score de l'année, **meilleur mois au score ·
    record de lectures** (story complète seulement), le voyage de la pile (« 120 au départ → 98 fin décembre
    (−22) »), les **distinctions mois par mois** regroupées par type, et, s'il y en a, « Hors de l'année : N « déjà
    lu » sans date ».
    **Jamais les notes.**
13. **La carte image de l'année** (lot B #371 — PR 2, 29/12/2026). Sous le texte, la feuille propose la carte
    1024×1536 en **3 thèmes : Néon, Manga, Grimoire** (dernier choix mémorisé, à part de celui du mois). Décision :
    **les fonds sont dessinés en code, sans aucun texte** (`scripts/gen-year-share-backgrounds.mts`, SVG → sharp →
    WebP, aléa à graine fixe, `npm run share:year-backgrounds`) — contrairement aux fonds du mois (illustrations
    calées au labo). UNE grille (`YEAR_SHARE_LAYOUT`, `lib/share/year-themes.ts`) dessine les cadres ET place le
    texte : rien ne peut se décaler, aucun calage, et aucun libellé incrusté à traduire (§4.18 — tout vient de
    `YEAR_REVIEW_COPY.shareCard`). Toucher la grille = régénérer ET bumper `YEAR_SHARE_BACKGROUND_VERSION`.
    **Le contenu** (`deriveYearShareCardData`, pur et testé) : photo (ou initiale), pseudo, l'année — « arrivée en
    juillet » quand des mois précèdent l'arrivée, « avant mon arrivée » quand elle est postérieure, « Mes débuts »
    sous les seuils —, le score de l'année, le trio **lectures · pages · variation de la pile** (« — » sans aucune
    page connue, « PAGES* » et la note « * sur N lectures où c'est connu » si une partie seulement l'est), le
    **rythme en 12 barres** rapportées au mois record (les mois d'avant l'arrivée en encre pâle, expliqués en note :
    des « déjà lu » datés après coup), et le **tableau** : les 6 catégories (nombre, points), « Achats non lus »
    (le malus), « Objectifs atteints » (« 4/6 » ou « — », le bonus) — **la colonne des points somme au score**.
    Ni titres, ni notes, ni distinctions sur l'image : ce sont des comptes (les distinctions restent au texte).
    Rendu sur l'appareil, partage natif de fichier, repli téléchargement — le geste du mois.
14. **Le palmarès du cercle** (lot C #372, 29/12/2026). Il **remplace** le « Cumul {année écoulée} » de la page du
    cercle en janvier et février (§4.14 : jamais deux classements de la même année à l'écran), et la story complète
    en fait son écran « cercle », juste avant le récap — **absent** de « Tes débuts », hors du cercle, pour une année
    pas encore écoulée, et quand aucun ami n'est classé ni 🔒 (un écran sans données ne s'empile pas). Le palmarès
    se dérive **côté serveur** (`deriveYearPalmares`, `lib/circle/year-palmares.ts`, pur et testé) depuis les
    agrégats déjà servis (`getCircleReportsView` sans les distinctions, aucune RPC nouvelle), chargés seulement pour
    une année écoulée et un compte entré au cercle : seules ses lignes partent au client, et son échec masque
    l'écran sans emporter la story. Colonnes : **score de l'année, nombre de lectures, catégorie reine**
    (la règle de la rétrospective, partagée : `topCategoryOf`, `lib/scoring/top-category.ts`), comptées sur les
    terminées des agrégats. Les états et l'ordre sont ceux du mois — classés, puis 🔒, puis « — » :
    - **un ami dont un mois de l'année est 🔒 est hors classement** (« décembre à révéler »), **jamais classé sur
      onze mois** ; le palmarès se remplit au fil des reveals et tout le cercle est classé le 1ᵉʳ février ;
    - **la nuit du 1ᵉʳ janvier, « décembre en cours de clôture »** (review #405) : la ligne de décembre ne s'écrit
      qu'à la visite du Bilan ou au job du 1ᵉʳ à 04:00 UTC (`monthly-reports.yml`). Jusqu'à 06:00 UTC
      (`CLOSED_MONTH_SETTLED_UTC_HOUR`, `isInMonthClosingWindow`), une ligne absente du dernier mois clos n'est pas
      encore un « pas de bilan » : hors classement aussi, rangé avec les 🔒. **Dans la rétrospective, la nuit commence
      à minuit à Paris** (#410) : la bannière de janvier et « Mes années » suivent l'appareil (#408), et entre 0 h et
      1 h le serveur (UTC) est encore le 31 décembre. La page de l'année juge donc l'année écoulée au jour de Paris
      et dérive son palmarès dans l'état de clôture (`yearPalmaresClock`, `lib/circle/year-palmares-clock.ts`), mais
      le **reveal reste jugé au mois UTC** du SQL (option `revealCurrentMonth`) : aucun mois n'est montré révélé
      avant que le serveur le serve, « Révéler mon novembre » ne disparaît pas à tort, et l'année n'est « complète »
      qu'à la bascule serveur de décembre. Conséquence voulue : pendant cette heure, l'ami dont novembre est encore 🔒
      reste « novembre à révéler » (c'est ce que le serveur sert), puis passe « décembre en cours de clôture » à 1 h.
      Paris, pas l'appareil : un appareil plus à l'est (La Réunion, Nouméa) voit la bannière quelques heures plus tôt
      et l'écran « cercle » le rejoint à minuit à Paris — juger au fuseau le plus avancé (UTC+14) déclarerait l'année
      écoulée dès le 31 à 11 h à Paris, pour tout le monde. La page du cercle, le job et la synchro restent en UTC
      (#214) ;
    - **une ligne illisible** dans l'année sort aussi du classement (« indisponible ») : jamais un total partiel — ma
      ligne comprise (on n'a pas mes chiffres, la prochaine visite du Bilan la réécrit) ;
    - **« depuis oct. »** : le premier bilan d'un participant tombe dans l'année après janvier. On ne voit d'un ami
      que ses agrégats, pas sa date d'inscription : la règle est la même pour tous, moi compris. Voulu : un compte
      inscrit en 2025 mais sans bilan avant octobre 2026 affiche aussi « depuis oct. » — le palmarès ne mesure que
      des bilans ;
    - **ma ligne vient de mes agrégats**, comme celles des amis : c'est ce que le cercle voit de moi. Si j'ai
      corrigé un mois sans rouvrir le Bilan, elle peut différer de l'écran « score » de la story, qui recalcule à la
      volée ; la visite du Bilan resynchronise ;
    - si les bilans des amis n'ont pas pu être lus, la page du cercle le dit et la story n'affiche pas l'écran,
      plutôt que de montrer des « pas de bilan » à tort ;
    - **ma ligne** garde mes chiffres ; tant que le cercle ne voit pas mon décembre, un badge 🔒 et, sur la page
      du cercle, l'encart « Révéler mon décembre au cercle → » qui ouvre le Bilan sur ce mois (`/bilan?mois=2026-12`,
      clé française gelée, §4.18) et descend jusqu'au bouton. La story montre le badge, pas de bouton (le récap
      reste le seul écran à boutons).
    Jamais les notes ni la pile d'un ami : elles ne sont pas dans les agrégats (§4.14).
15. **L'œuvre de l'année** (lot D #373, 30/12/2026) — la seule donnée nouvelle de la rétrospective. Un choix
    éditorial, **facultatif**, modifiable, **une par année** (`yearly_picks`, §7). Les **candidates** sont les
    **coups de cœur (🏆) des mois de l'année** (`yearWorkCandidates`) : sans coup de cœur dans l'année, rien
    n'est proposé. Le geste vit sur l'écran « distinctions » de la story, à la place de la liste des coups de
    cœur (`YearWorkPicker`, maquette `proto-year-review.html`). Un tap élit la candidate, un tap sur l'élue la
    retire (un bouton bascule), et un mot facultatif l'accompagne (500 caractères au plus, comme en base). Une
    lecture coup de cœur de deux mois n'est qu'UNE candidate, au premier mois. Le geste est **optimiste**
    (epic #330) : l'élue s'affiche au tap, un échec (réseau compris) la fait retomber et se dit au toast. Le retrait
    et le changement d'élue effacent le mot : le toast propose « Annuler » (5 s), qui rend l'élection d'avant avec
    son mot — un tap égaré dans une story où l'on tape pour avancer se rattrape. La candidature se vérifie dans
    l'action serveur (`lib/year-review/actions.ts`, un coup de cœur de cette année sur une lecture ET un livre
    vivants), la propriété de la lecture par la RLS. Une élue qui n'est **plus candidate** (le coup de cœur de son
    mois a changé, sa lecture a disparu) ne se raconte plus (`resolveYearWork`) : on peut alors en élire une autre.
    Sa ligne reste en base, sans effet : si le coup de cœur revient à cette lecture, elle reparaît avec son mot
    (assumé). Si l'élection ne se lit pas, la story se raconte sans elle et l'élection se ferme (pas d'élection
    par-dessus une élection qu'on ne voit pas). **Elle n'est
    pas faite pour l'antenne** (décision de Prem, 30/12/2026, qui revient sur le ticket) : elle reste dans l'app,
    hors du texte d'antenne de l'année (un test le garde), de la carte image (pas de distinctions sur l'image,
    décision 13) et du cercle (aucune RPC ne la sert ; l'ouvrir sera une décision à part, avec le reveal). Comme
    l'écran des distinctions, elle n'existe que dans la story complète : « Tes débuts » n'en a pas.

**Dette connue.** Une reprise est datée à `now()` : saisie après coup, elle tombe dans le mois de saisie (§4.5).

### 4.20 La loupe — chercher dans tous ses livres (epic #381, lot 1 #382, livré le 27/12/2026)

Proto de référence : `docs/protos/proto-search-wishlist.html`, cadran A. Les choix du proto sont repris tels quels :
plusieurs mots tous requis, les tomes d'une série trouvée rangés dans la ligne de la série, la loupe à droite du
titre de la Biblio et du Journal.

**Le prédicat est UN** (`lib/search/entry-search.ts`). Toutes les listes de ses propres livres le partagent :
la Biblio « Tous », la Pile, les séries et la loupe.
- **Les livres** passent les mêmes accesseurs partout (`OWN_BOOK_SEARCH_FIELDS`), et leurs requêtes chargent les
  mêmes champs : ce que la loupe trouve, « Tous » et la Pile le trouvent aussi (review #385, I1).
- **Les champs** : titre, série, nom de la série **au référentiel** (en embed `series (name)` : « Blake et
  Mortimer » trouve le tome rangé « Blake & Mortimer »), numéro (le marqueur GCD « sans numéro » exclu),
  auteurs, éditeur et codes (`barcode_raw`, `isbn`).
- **Les séries** du segment fouillent leur nom et l'éditeur majoritaire de leurs tomes, avec leurs propres
  accesseurs (`SERIES_SEARCH_FIELDS`) et le même prédicat. Elles n'ont pas d'index : quelques dizaines de
  lignes, l'aiguille comprise une fois par frappe.
- **Plusieurs mots** : chacun doit se trouver dans au moins un champ, et un mot ne chevauche jamais deux champs.
  « blacksad canales » trouve la série, puis l'auteur.
- **Un code** fait de 10 à 18 chiffres, l'ISBN-10 pouvant finir par X, tirets et espaces ignorés. Il se cherche
  dans les codes, et l'aiguille telle quelle dans les textes aussi (« 2001 2010 2020 » reste un titre possible).
  L'ISBN-10 imprimé sur un vieux livre trouve son ISBN-13 stocké. Un UPC de 12 chiffres trouve le code-barres
  scanné avec son supplément.
- **La normalisation ne change pas** : c'est la parité avec `unaccent`, ligatures comprises (#222).
- **Une fois par livre** : `buildSearchIndex` normalise au chargement, dans un `useMemo`. La frappe ne fait que
  des `includes` (`searchIndex`), et un test compte les lectures de champs. Changer de tri réordonne l'index sans
  renormaliser (#333, item 6, §8).
- **Le Journal reste hors de la règle** : il est paginé et cherche côté SQL (`journal_entries.search_text`,
  titre + série).

**La loupe** (`/recherche`). La page charge une ligne par livre non supprimé, avec ses faits et le nom de sa
série au référentiel, en embed plusieurs-à-un, jamais plafonné. La lecture est paginée (#377), triée sur `id` et
filtrée `user_id`. Tout le reste se passe sur l'appareil, sans aucune requête par frappe.
- **L'état d'un livre vient des règles partagées**, jamais recalculées : `isInInventory` (la Biblio, le scan)
  et `bookToMovement` (la Pile, les Stats). C'est `deriveOwnBookState` dans `lib/search/library-search.ts`.
  - Une lecture en cours domine : **En cours**.
  - Dans l'inventaire : **Dans ta pile**, **Lu** ou **Dans ta biblio** (possédé, hors pile, pas lu).
  - Hors inventaire : **Lu · emprunt**, **Emprunt** ou **Cédé**.
  - Une fiche sans trace n'apparaît pas.
  - Un livre de l'étagère déjà lu n'est jamais « dans la pile » (test).
- **Le rangement**
  - Une série apparaît dès que **deux** de ses tomes répondent (`MIN_BOOKS_TO_SHOW_SERIES`, le seuil du §4.17).
    Ses tomes sont rangés dans sa ligne, par numéro.
  - Seuls comptent les tomes que sa fiche compte, lus ou dans la pile : un cédé non lu ou un emprunt abandonné
    ne fait pas une série (review #295).
  - Sa ligne résume **toute** la série chez soi par la règle de la fiche elle-même (`seriesVolumeState`, exporté
    de `lib/series/derive-series.ts`). Un emprunt en cours n'est donc jamais « dans ta pile », et un tome lu puis
    donné reste lu (review #385, B1, un test compare la loupe à la fiche). La ligne mène à la fiche.
  - Un **numéro tapé tel quel** (« one piece 10 ») sort son tome de la ligne de série et le place en tête : la
    réponse précise n'est jamais avalée par le repli (review #385, I2).
  - Les livres viennent ensuite, par état (en cours, pile, lus, possédés, emprunts, cédés), puis par série,
    numéro et titre.
  - La liste affiche 50 lignes, puis « Voir plus ».
- **Où mène un résultat**
  - Un livre de l'inventaire ouvre sa fiche dans « Tous » (`?livre=`), comme « Modifier la fiche » du Journal :
    la fiche de la Biblio EST le formulaire d'édition (§4.12). **Confirmé par Prem le 27/12/2026** : pas de vue
    « voir sans modifier ».
  - Un emprunt mène au Journal, filtré sur son titre. Le Journal cherche dans titre + série : un titre court
    (« Saga ») ramène aussi les autres livres qui le contiennent, assumé.
  - Un cédé sans lecture n'a plus de fiche : sa ligne est inerte.
- **Le retour** : la loupe s'ouvre avec `?depuis=bibliotheque|journal` et y ramène par un « ‹ ». La PWA iOS n'a
  pas de bouton retour système. Toute autre valeur retombe sur la Biblio.
- **Le nom de série du référentiel** est cherché en plus de celui du livre. « Blake et Mortimer » trouve le tome
  rangé « Blake & Mortimer ».
- **Accessibilité** : le champ vit dans un `role="search"`, avec un libellé explicite. Le compte est annoncé en
  `aria-live` poli, le compte seulement, pas la liste. Les résultats sont des liens.
- Les libellés vivent dans `lib/search/copy.ts`, avec les pluriels et les nombres de `lib/locale.ts` (§4.18).
- **La place de l'envie** : « ♡ Envie » est un état de plus (lot 3, #384, §4.22), jamais de l'inventaire ni d'une série.
- **La place de l'emprunt en cours** (#164, §4.13) : « Emprunté · à lire », hors inventaire, **avant** l'envie (le
  livre est entre mes mains) ; le résultat mène au segment « Emprunts » de la Biblio.

### 4.21 Le catalogue — trouver un livre sans code-barres (epic #381, lot 2 #383)

Proto de référence : `docs/protos/proto-search-wishlist.html`. Le livre entendu dans un podcast, le vieux poche
sans code-barres, le manga dont on connaît le titre : on le cherche par titre ou auteur, et on l'ajoute par les
**mêmes gestes que le scan**. **Tranché par Prem le 27/12/2026** :
- **Une recherche, plusieurs portes.** La loupe (`/recherche`) et le Scanner (« Pas de code-barres ?
  Cherche-le ») ouvrent le même moteur. Aucune porte n'a sa propre logique.
- **« Connu dans l'app » est fondu dans « Catalogue »**, pas une section à part : un livre déjà résolu par
  quelqu'un passe devant à pertinence égale, avec sa couverture et sa série.

**Livré en deux PR.** La première pose le moteur et ses routes, la seconde l'écran et les portes.

**Les sources, à la frappe** (`searchCatalog`, `lib/catalog/search.ts`) — en parallèle, chacune sous délai,
**après** le quota du compte : rien ne travaille pour un compte refusé, pas même la base (review #391). La BnF et
OpenLibrary passent en plus sous un plafond **global** de politesse, `catalog_search_minute` (120 par minute pour
toute l'app : le quota par compte borne chacun, pas la somme). Atteint, elles sont `unavailable` et ce qui est chez
nous répond seul.
- **Le cache partagé des résolutions** (`barcode_cache`, RPC `search_barcode_cache`) : tous les mots requis,
  dans le titre, la série ou les auteurs. **Les saisies manuelles en sont exclues** : partagées pour le rescan
  (#55), elles ne deviennent jamais découvrables par titre — un membre a pu y taper n'importe quoi.
- **Les séries GCD**, en base (RPC `search_gcd_series`) : exact, puis préfixe, puis ressemblance, la série
  principale avant ses dérivés (le nombre de fascicules **de GCD**, `gcd_series.issue_count`, pas les lignes de
  `gcd_issues`, qui comptent chaque variante). Une série sans fascicule n'apparaît pas. **Le coût est borné**,
  quel que soit le mot : les préfixes viennent d'un index B-tree ordonné (collation `"C"`) qui s'arrête à 50, les
  « contient » de l'index trigramme, 200 au plus, et seules ces candidates sont classées (§8).
  Son tap ouvre « quel numéro ? », la **même** réponse `pick-issue` que le scan d'un préfixe
  (`/api/catalog/gcd-series/[id]`), puis le numéro passe par `/api/lookup/gcd/[gcdId]`.
- **La BnF**, par **titre** seulement (`bib.title all "…" and bib.doctype any "a"`, 20 notices). Mesuré le
  27/12/2026 : 1,2 à 2,6 s ; **aucun ordre de pertinence** (l'ordre de catalogage) ; la recherche par auteur ne
  rend rien d'utile. Les notices sans ISBN valide tombent (12 sur 18 pour « seul sur mars », des imprimés du
  XVIIIᵉ siècle).
- **OpenLibrary**, en texte libre (titre **ou** auteur), avec la langue de l'app : elle choisit elle-même
  l'**édition** française (« Seul sur Mars », Bragelonne, pour « The Martian »). Mesuré : 1,1 à 2,5 s, bonne
  pertinence, l'auteur compris. La couverture retenue est celle de l'**édition**, jamais celle de l'œuvre (souvent
  l'originale, elle mentirait sur le livre ajouté).

**Google Books, au tap seulement** (`searchCatalogGoogle`, `/api/catalog/google`), décision du 27/12/2026. Trois
quotas dans l'ordre, du plus local au plus partagé, et un quota refusé n'en consomme aucun autre :
1. le compte, `catalog_search` (30/min, le même qu'à la frappe : une frappe après le debounce ou un tap = un tick) ;
2. le **sous-plafond** de la recherche, `google_books_search_daily` (100/jour pour toute l'app) ;
3. la clé, `google_books_daily` (900/jour, partagée avec le scan), dans le provider.
La recherche à la frappe ne construit même pas de provider Google : la règle tient par la structure (test).

**La fusion** (`mergeCatalogBooks`, `lib/catalog/merge.ts`, pure et client-safe) :
- **Un livre par code.** La source la plus forte gagne un doublon (connu → BnF → OpenLibrary → Google Books), les
  autres comblent ses trous : la notice BnF prend la couverture d'OpenLibrary.
- **Le classement** : titre exact, puis titre qui commence par la requête, puis tous les mots dans le titre, puis
  dans titre + série + auteurs. Un mot vaut pour le début d'un mot (« aster » trouve « Astérix ») ; la
  normalisation est celle de toutes les recherches (§4.20). À pertinence égale : la source, puis l'édition la plus
  récente (la BnF rend chaque réédition), puis l'ordre d'arrivée. 20 livres au plus.
- L'écran s'en sert aussi pour ajouter les résultats Google demandés au tap sans doublonner.

**Un résultat se tape comme un scan.** Un livre n'est proposé qu'avec un **ISBN valide** (clé vérifiée,
`normalizeIsbn`) : son tap repasse par `/api/lookup/[isbn]`, la cascade du scan, sous le quota du scan — y
compris Google Books pour la couverture, comme un scan. Un livre que la cascade ne connaît pas (OpenLibrary
seule, un introuvable en cache négatif) ouvre la feuille d'actions sur **ce que le catalogue en savait** — jamais
une saisie vide — et garde la provenance de la recherche : `metadata_source = open_library` (valeur ajoutée à
l'enum), `bnf` ou `google_books`. Seul le cache partagé, qui ne dit pas à l'écran de quelle source il tient le
livre, donne `manual` (une saisie pré-remplie — et l'alimentation du cache n'écrit jamais `manual` par-dessus une
vraie source). La catégorie se devine comme au scan (l'éditeur, sinon roman pour un ISBN, fascicule pour un UPC),
corrigeable en un tap.

**Panne ≠ absence** (#175). Une source en panne, en quota ou au-delà de 4,5 s
(`CATALOG_SOURCE_BUDGET_MILLISECONDS`) est marquée `unavailable` dans la réponse, et les autres arrivent.
L'écran dit honnêtement ce qui manque. Le log ne porte que le message de l'erreur, jamais sa cause (une URL à
clé).

**La requête** (`normalizeCatalogQuery`) : NFC, contrôles retirés, espaces réduits, de 3 à 100 caractères, dont
**trois lettres ou chiffres** au moins (« ... » ou « 📚📚📚 » ne cherchent rien). L'écran applique les mêmes bornes
avant d'appeler. Les RPC SQL les redisent de leur côté (200 caractères **après** normalisation : unaccent dilate
« œ » en « oe ») et échappent `%`, `_` et `\` elles-mêmes : elles ne font confiance à personne. Le terme CQL de la BnF perd `"`, `\`, `*`, `?` et `^`.

**Le cache partagé est fermé aux comptes** (même migration). Sa policy de lecture d'origine (`using (true)`)
laissait tout authentifié lire les saisies manuelles et leur `created_by` par PostgREST, et l'exclusion du
catalogue n'aurait rien protégé. Personne ne s'en servait : l'app lit et écrit le cache en service-role. La policy
tombe, et `search_barcode_cache` n'est servie qu'au serveur, après session et quota.

**L'écran** (PR B). La loupe a deux sections : **Ta bibliothèque** (sur l'appareil, §4.20), puis **Catalogue** :
- **À la frappe, après une pause** (350 ms), une requête à la fois — la précédente est annulée. Les réponses sont
  gardées par requête le temps de la page : revenir sur « blacksad » après « blacksa » ne repaie pas un tick.
  Sous trois lettres ou chiffres, rien ne part. **Un code tapé** (ISBN avec ou sans tirets, ISBN-10, ou code brut
  de 8 à 18 chiffres, `catalogCodeQuery`) ne se cherche pas par titre : « Chercher ce code » l'envoie à la cascade.
- **Une pastille par source** (GCD, BnF, OpenLibrary, puis Google Books « au tap ») : en cours, ✓, ou « ne répond
  pas » — jamais « rien trouvé » pour une panne, et « Réessayer » relance la requête. « Connu dans l'app » n'a pas
  de pastille : il est fondu.
- **Une édition déjà dans l'inventaire** (même code, ISBN-10 et tirets compris : `ownCatalogCodes`) n'est **pas
  répétée** : une ligne les compte. Un emprunt ou un livre cédé n'est pas « à toi » (§4.13) : son édition reste
  au catalogue, prête à être achetée ou rachetée (#117).
- **« 🔭 Chercher plus loin · Google Books »** n'est offert qu'après une réponse à la frappe ; ses éditions
  s'ajoutent **sous** celles de la frappe, qui gardent leur place (la fusion comble, elle ne reclasse pas sous le
  doigt). Le plafond du jour ou le quota atteint, le message du serveur s'affiche (en ambre) et le bouton ne revient
  pas pour cette requête ; une panne de Google, elle, le rend.
- **Le quota du compte atteint** : le message du scan, « ta bibliothèque, elle, répond toujours », et « Réessayer ».
- **« Pas trouvé ? Saisis-le à la main (pré-rempli avec « … ») »** ferme la section : le titre tapé devient le
  brouillon.
- **Une série GCD** ouvre « quel numéro ? » ; un numéro **sans code-barres mais avec ISBN** (la BD franco-belge chez
  GCD) repasse par la cascade du scan **par son ISBN** : sans code, la feuille ne pourrait ni dédoublonner ni voir
  « déjà dans ta bibliothèque » (review #392). Ce que GCD en savait reste le repli.
- **Le parcours est celui du scan**, extrait de l'écran de scan en un hook partagé (`useBookFlow` +
  `BookFlowSteps`, décision pure `stepAfterLookup`) : attente avec sa porte « Saisie manuelle », feuille d'actions,
  « quel numéro ? », saisie, toast et « Changer la couverture ». Pendant le parcours, la recherche est **cachée,
  pas démontée** : on y revient avec sa frappe et ses réponses. Un geste confirmé relit la page — l'édition
  ajoutée passe dans « Ta bibliothèque » et quitte le catalogue.
- **La porte du Scanner** : « 🔎 Pas de code-barres ? Cherche-le » ouvre `/recherche?depuis=scanner` (retour au
  Scanner, phrase d'accueil « Pas de code-barres : trouve l'édition, l'app fait le reste. ») ; le petit lien
  « Saisie manuelle » reste dessous, pour qui veut taper sans chercher. « Aucun de ceux-là — saisie manuelle »
  après « quel numéro ? » pré-remplit désormais la série.

### 4.22 Les envies — ce que je convoite (epic #381, lot 3 #384)

**L'idée.** On repère un livre en librairie ou dans un podcast et on ne le prend pas. L'envie note ce qu'on
convoite, à côté de ce qu'on achète et de ce qu'on lit : c'est le récit complet de l'émission. Le compteur
« J'ai résisté » en tirera la fierté. Proto de référence : `docs/protos/proto-search-wishlist.html`. Les
arbitrages d'origine sont au §12.

**Le modèle** (`wishlist_items`, migration `20261228130000`) :
- **Une envie est une fiche livre.** `book_id` NOT NULL, fiche créée par `findOrCreateBook`.
  `origin` ∈ `scan | title_search | manual | release | import | loan`. La feuille ne propose que les trois
  premières : `release` attend le calendrier des sorties, `import` attend l'import Goodreads. `loan` (#439) est
  posée par « ♡ Je veux l'avoir » (Journal, toast du rendu, §4.13), jamais par le client.
- **`wished_at`** (date, obligatoire) est le jour du repérage, choisi dans la feuille (« Repéré le »).
- **Une envie se clôt**, elle ne s'efface pas. `closed_at` + `close_reason` ∈ `purchased | owned | dropped`, avec
  une contrainte de cohérence : les deux vont ensemble, et `purchase_id` n'existe que pour `purchased`.
- **Une seule envie OUVERTE par livre** (index unique partiel). Une envie close ne bloque pas la suivante : on
  peut re-convoiter un livre qu'on avait donné.
- **RLS « own »** : le livre ET l'achat liés doivent être à soi, et l'achat du même livre. Pas de DELETE : la
  suppression de compte cascade, le reste est soft delete. Le cloisonnement est prouvé en CI (test d'isolation
  étendu).
  - Correctif `20261228130100` (review #394) : dans la sous-requête sur `purchases`, un `book_id` non qualifié se
    résolvait sur `purchases` elle-même, et « du même livre » ne vérifiait rien. Les colonnes de la ligne
    protégée sont désormais qualifiées (`wishlist_items.…`). Le test d'intégration le prouve contre la prod.
- **`merge_books`** porte les envies :
  - deux envies ouvertes → la plus ancienne date survit sur le livre gardé ;
  - toutes passent au livre gardé ;
  - si celui-ci est possédé (une possession ouverte, ou un achat sans cession), son envie se clôt `owned`.

  Le SQL ne reprend pas le filet #117 du rachat après cession : c'est un cas rare, sans perte, et l'envie se
  retire d'un tap. Le rapprochement au scan (#393, plus bas) n'en a finalement pas besoin : il donne le code à la
  fiche de l'envie AVANT le geste, il n'y a jamais deux fiches à fusionner.
- **Retirer une fiche** de la Biblio (`softDeleteBook`) retire aussi ses envies.

**Les gestes** (PR A) :
- **« ♡ Envie · je résiste »**, 6ᵉ intention de la feuille d'actions (`components/scan/sheet-intents.ts`), au scan
  comme dans la loupe. Elle a sa date du jour, modifiable, et son bouton « Noter sur ma liste ♡ ».
  - L'origine vient de la porte : la saisie à la main donne `manual`, la loupe `title_search`, le Scanner `scan`
    (`wishOriginOf`).
  - Un livre déjà dans l'inventaire refuse l'envie (« tu l'as déjà »), une envie déjà ouverte aussi.
- **« ♡ Sur ta liste d'envies — c'est le moment de l'acheter ? »** s'affiche au scan d'un livre déjà en envie,
  sauf quand le bandeau « déjà dans ta bibliothèque » s'applique. Pour un emprunt lu puis convoité, l'envie
  passe avant « Tu l'as déjà lu ». La recherche « déjà à toi »
  (`library-lookup.ts`) remonte `isWished`.
- **Acquérir clôt l'envie** :
  - **acheter** (feuille, ou « J'achète » de la liste) la clôt `purchased` et la relie à l'achat
    (`purchaseBook`, `lib/books/book-writes.ts`, partagé par la feuille et la liste) ;
  - **« je possède »** et **« possédé, déjà lu »** la closent `owned` (tranché par Prem le 27/12/2026) ;
  - un emprunt ne la clôt pas : on peut lire un livre emprunté et le vouloir encore.
- **Défaire une acquisition rend l'envie** (review #394, I1) : une envie ne se perd jamais en silence.
  - **« Je ne l'ai pas acheté »** (ou « Annuler » juste après l'achat) rouvre l'envie que l'achat avait close.
    Si le livre est encore à soi par une possession déclarée, l'envie reste close, mais comme `owned`.
  - **« Retirer de ma bibliothèque »** sur un livre sans trace, ou « je me suis trompé » en rafale : si
    l'acquisition défaite avait clos une envie (`owned` ou `purchased`), le livre ne disparaît pas.
    - Ses possessions et ses achats sont supprimés en douceur. Un livre-envie n'en a aucun d'avant : noter une
      envie exige d'être hors inventaire.
    - L'envie se rouvre, et un toast dit « il retourne sur ta liste d'envies ».
    - Un livre LU garde le chemin ordinaire.
  - **« Annuler » après « Retirer »** ne rouvre qu'une envie `dropped`, et jamais sur un livre devenu à soi
    entre-temps.
- **Le segment « Envies » de la Biblio** (`/bibliotheque?vue=envies`) liste les envies ouvertes, le repérage le
  plus récent d'abord (`deriveWishlist`, pur). Chaque ligne a deux gestes :
  - **« J'achète »** : la date d'achat, puis le coût **réel** annoncé et l'achat qui clôt l'envie. Le coût vient
    des lectures de la fiche, par les règles partagées (`wishPurchaseOutcome`) : la pile par `isBookInPile`, le
    malus par la règle 3 (`isPurchasePenalized`). Un emprunt lu avant n'entre pas en pile, et une fin datée du
    mois ou d'avant efface le −1 ;
  - **« Retirer »** : clôture `dropped`, avec un toast « Annuler » qui la rouvre (`restoreWish`, une envie
    `dropped` seulement).
- **Une envie n'est pas de l'inventaire.** Une fiche qui n'a qu'une envie n'est ni dans la Pile, ni dans
  « Tous », ni dans les Stats : aucune règle de pile ne lit `wishlist_items`.
- **L'export RGPD** inclut `wishlist_items`, closes comprises.

**La lecture** (PR B) :
- **Une envie ouverte**, c'est-à-dire ni close ni supprimée, se lit partout par le même prédicat d'embed
  (`isWishOpen`, `lib/wishlist/open-wish.ts`) : au scan, dans les séries et dans la loupe.
- **Séries** (`lib/series/derive-series.ts`) :
  - un tome ni lu ni dans la pile, mais en envie, a l'état `wish` et s'affiche « ♡ » dans la grille. Un emprunt
    lu puis convoité reste « lu » ;
  - l'envie ne compte jamais dans le seuil (2 livres) et ne manque jamais : le compte « pas possédés » la saute ;
  - le tome suivant en envie devient `{ kind: "wished" }`, avec la carte « Le tome N est sur ta liste d'envies »,
    jamais « il te manque ». Il n'entre ni dans « À lire ensuite » des Stats ni dans le vivier de la roulette ;
  - **une envie n'élargit pas la grille** : sinon les tomes d'entre-deux deviendraient « il te manque », par la
    seule existence de l'envie. Seul le tome qui suit juste la grille s'affiche au bout (Blacksad : 6 lus, le T.7
    convoité) ;
  - **une série d'envies seules n'apparaît nulle part**, fait ou plancher compris, et même parmi les séries
    repliées du segment (`isWishOnly`, tranché par Prem le 27/12/2026) ;
  - le décompte de la carte dit « N en envie », à part des « pas possédés ». La grille a une légende « ♡ en
    envie », et chaque case annonce son numéro, son état et sa fiche aux lecteurs d'écran ;
  - deux fiches au même numéro (une envie sans code, puis le livre scanné quand on a répondu « non » à #393) : la grille montre la plus
    avancée, dans l'ordre lu > pile > envie > rien (`volumeByNumberOf`) ;
  - la catégorie et l'éditeur de la série suivent les tomes lus ou dans la pile, jamais une envie à la catégorie
    devinée (repli sur tous les tomes s'il n'y en a pas) ;
  - la Pile, les Stats et le segment chargent l'embed `wishlist_items` avec leurs livres.
- **La loupe** (`lib/search/library-search.ts`) :
  - un livre hors inventaire avec une envie ouverte s'affiche « ♡ Envie » (badge magenta en contour). Ce qu'on
    convoite aujourd'hui l'emporte sur l'histoire : un emprunt lu ou un livre cédé, puis convoité, est une envie.
    L'inventaire et la lecture en cours gardent la main ;
  - deux envies ne font pas une ligne de série ;
  - le tap mène au segment « Envies ».
- **« J'ai résisté »** (`countResisted`, `lib/wishlist/derive-resisted.ts`, pure) : **une envie repérée dans le
  mois résiste si le livre n'est pas acheté d'ici la fin du mois**.
  - « Acheté » veut dire l'une de deux choses :
    - un achat actif du livre **daté dans le mois**, même antidaté avant le repérage ;
    - **l'achat qui a clos cette envie** (`purchase_id`), daté au plus tard à la fin du mois, même antidaté
      avant le mois. Exemple : « J'achète » le 03/01, daté du 28/12. Le −1 tombe en décembre, et janvier n'affiche
      pas de résistance (review #395, M3).
  - Un achat d'un mois antérieur qui n'a pas clos l'envie est un autre épisode (acheté, cédé, puis re-convoité) :
    il ne défait rien.
  - Repérée en novembre, achetée en décembre : la résistance de novembre reste acquise.
  - Elle se dérive des achats actifs du livre, pas de la clôture de l'envie :
    - « Retirer » ne défait pas une résistance déjà comptée ;
    - une envie close `owned` (« je l'avais déjà », un cadeau) compte tant qu'aucun achat ne la suit (tranché
      par Prem le 27/12/2026) ;
    - un achat annulé rend la résistance.
  - On compte des **livres** : deux envies du même livre dans le mois n'en font qu'une.
  - Exclues : `import` (§12) et `release` (S2 reste ouvert : une sortie ne se résiste qu'une fois parue).
  - Le mois courant est provisoire, « pour l'instant ».
- **Au Bilan** : une section « Hors barème » sous le détail. Elle n'apparaît qu'à partir du mois de la première
  envie qui compte (`firstResistMonth`) : jamais avant, et jamais pour une liste importée seule. Le texte de l'écran
  et celui du partage viennent du même fichier (`lib/wishlist/resisted-copy.ts`).
  - **Le texte partagé** ajoute « ♡ J'ai résisté : N livres repérés (hors barème) » après le score, avant les
    distinctions. La ligne n'existe pas à 0.
  - Un échec de chargement des envies n'emporte pas le bilan : la section se tait.
  - **Le barème ne bouge pas** : un test fige `SCORING_SCALE`, et le moteur du bilan ne reçoit jamais d'envie.
- **Pas dans l'agrégat du cercle en v1** (§4.14, tranché par Prem le 27/12/2026) : ni trigger de
  `fact_version`, ni rematérialisation. La carte de partage en image (§4.15) ne la porte pas non plus.

**Le rapprochement au scan** (lot 3 bis, #393, review #376 S1). Une envie notée **sans code** (saisie à la main,
résultat du catalogue sans ISBN) n'est pas retrouvée par la bibliothèque au scan, qui cherche par `barcode_raw` ou
`isbn`. Sans rapprochement, l'achat en librairie créait une seconde fiche, l'envie restait ouverte à côté, et le
livre comptait comme « résisté » le mois de son achat (review #395, N5).
- **Qui est candidate** : une envie ouverte dont le livre, vivant, n'a **ni** `barcode_raw` **ni** `isbn`
  (`loadCodelessCandidates`, paginé, de la plus ancienne à la plus récente — avec les emprunts sans code depuis
  #426, §4.13, placés avant). Une envie qui a un code, le scan la trouve déjà.
- **Quand** : sur un scan **résolu** de la feuille unitaire seulement (pas un livre déjà à soi, ni un introuvable,
  ni la rafale). La requête part avec la cascade dans `/api/lookup/[code]` et ne coûte aucune attente de plus. La
  réponse porte `codelessMatch` (`kind: "wish"`). Le choix « quel numéro ? » (`/api/lookup/gcd/[id]`) propose aussi, quand le numéro
  a un code-barres à donner (review #396, N2).
- **La décision est pure** (`lib/books/match-codeless.ts`, testée — partagée avec les emprunts depuis #426).
  - **D'abord un veto** (review #396, I1) : deux tomes lisibles qui diffèrent, ou deux séries connues qui diffèrent,
    ne sont jamais le même livre, quelle que soit la clé. La BnF donne souvent un titre égal au nom de la série
    (« Fables », tome 7) : sans veto, l'envie du tome 3 serait proposée au scan du tome 7.
  - **Puis deux clés.** Chacune exige ses deux moitiés **des deux côtés** : un champ absent ne matche jamais.
    - **la série et le tome** : même nom normalisé (`normalizeSeriesName`) et même tome canonique
      (`parseVolumeNumber` : « T07 » = « Tome 7 » = « 7 ») ;
    - **le titre et les auteurs** : les mots du titre, ponctuation et apostrophes ignorées, en entier ou avant le
      sous-titre (« Joyland : roman » = « Joyland »). Et les auteurs de l'envie doivent tous figurer parmi ceux du
      scan (« Camus, Albert » = « Albert Camus » ; un coauteur de plus ne gêne pas).
  - Plusieurs candidates : la plus ancienne.
- **La feuille propose, jamais en silence** : « ♡ C'est l'envie que tu avais notée ? « titre » », avec la série et
  le tome de l'envie dessous, puis « Oui, c'est elle » et « Non ».
  - **« Oui »** (`attachScanToWish`) : la fiche de l'envie **reçoit le code** par la règle de `merge_books`. Elle
    garde son titre et sa catégorie, le scan ne fait que combler ses trous, et une couverture choisie n'est jamais
    remplacée. L'écriture est gardée « sans code » à la lecture et dans son filtre.
    - Un code porté par une fiche **vivante** est refusé (une course : le scan l'aurait trouvée).
    - Un code porté par une fiche **supprimée** est cédé, comme le livre fusionné dans `merge_books` (review #396,
      M3). Sinon le geste suivant ressusciterait cette fiche, et l'envie resterait ouverte à côté.
    - Le lien au référentiel de séries (partagé) ne s'écrit qu'après ces gardes.

    La feuille se rouvre ensuite sur **ce** livre, relu par son id, comme trouvé en bibliothèque. La date de
    parution de l'envie n'est plus affinée par la seconde phase du scan, et son image propre n'est jamais
    remplacée. Sans image à elle, elle prend celle du scan. Le geste choisi le retrouve alors par son code et clôt l'envie (`purchased` ou `owned`), comme
    pour toute envie. Pendant l'écriture, la feuille attend : un geste lancé avant créerait la seconde fiche.
  - **« Non »**, ou un geste choisi sans répondre : le livre scanné devient sa propre fiche, comme avant, et l'envie
    reste ouverte.
  - **Un refus du serveur** (envie close entre-temps, code pris) fait tomber la proposition. Le message dit que le
    livre sera noté à part.
- **La rafale** ignore la proposition : elle ne pose aucune question (§4.13).

**Différé** :
- **Une envie ne se date pas dans un mois clos** (review #395 N4, tranché par Prem le 27/12/2026). « Repéré le »
  est borné au **mois courant** : du 1ᵉʳ à aujourd'hui.
  - La feuille borne la sélection (`dateFromCurrentMonth`, `dateFloorOf`) et bloque le CTA d'une date tapée à la
    main, en disant pourquoi.
  - `recordWish` refuse côté serveur ce qui précède le **plus ancien mois courant sur Terre** (UTC−12,
    `earliestCurrentMonth`). Le serveur ne connaît pas le fuseau de l'appareil : borner au mois de Paris
    refuserait, le 31 au soir, l'envie d'un utilisateur au Québec ou en Martinique (review #396, M1).
  - « J'ai résisté » ne réécrit donc jamais un mois clos, comme l'import (§12).
- « Je le veux » sur une sortie (`origin = release`, S2 encore ouvert) attend le calendrier.
- L'import Goodreads attend son lot.

## 5. Le scan — architecture

### 5.1 Un seul point d'entrée : le code se route lui-même

Pas de parcours séparés (« je scanne un comic » / « je scanne une BD ») : **les premiers chiffres du code disent
ce que c'est.**

| Code scanné | Ce que c'est | Où on cherche |
|---|---|---|
| EAN-13 préfixé **978 / 979** | Un **ISBN** — BD, manga, roman, **et les TPB / omnibus VO** | GCD (par ISBN) → **BnF** → Google Books |
| **UPC-A** 12 chiffres (tout le reste) | Un **fascicule VO** | GCD (code exact, sinon **par préfixe**) |

**Le supplément de 5 chiffres n'a pas le même sens selon le support** — piège classique :

| Support | Code | Sens des 5 chiffres |
|---|---|---|
| Fascicule (issue) | UPC-A 12 + 5 | **numéro d'issue, couverture, tirage** → on le garde |
| TPB / omnibus / roman | EAN-13 (`978…`) + 5 | **le prix** (`51095` = 10,95 $) → on le jette |

**Une seule forme stockée : celle du routeur** (#397, 27/12/2026). zxing-cpp rend l'UPC-A sous sa forme EAN-13,
avec **un zéro de tête** (`0761941341743` pour `761941341743`). Le routeur (`classifyScannedCode`) le retire, et
tout ce qui lit un code le lit sous cette forme : la bibliothèque au scan, le cache de résolutions, GCD, le pool de
couvertures.
- **Le zéro ne tombe qu'aux longueurs de zxing** : 13, 15 ou 18 chiffres (l'EAN-13, nu ou suivi d'un supplément de 2
  ou 5). Un UPC-A imprimé peut lui-même commencer par 0 (Titan, Zenescope, Topps : 4 728 fascicules à 17 chiffres en
  0 chez GCD). Sa forme a 12, 14 ou 17 chiffres et n'est jamais touchée. La règle est donc **idempotente**
  (review #398, I1).
- **Toute écriture d'un code passe par `canonicalBarcode`**, côté serveur : la fiche (`findOrCreateBook`, et
  `adoptScannedCode` pour une envie rapprochée), la boîte de finition, le cache d'une saisie manuelle. Le serveur
  reçoit tantôt le code brut du scanner, tantôt une forme déjà canonique (le code stocké d'un livre rescanné, celui
  de GCD, celui de la boîte de finition). C'est pourquoi l'idempotence compte.
- **Un UPC sans supplément n'entre pas dans le cache commun** par une saisie manuelle : ses 12 chiffres désignent la
  série, pas le numéro. Ils répondraient ce numéro-là pour tous les autres, au scan de tout le monde. C'est la même
  raison qui fait que `resolveGcdIssue` cache sous le code de GCD et jamais sous le préfixe : 3 794 des 5 738 codes
  GCD à 13 chiffres en 0 sont partagés par plusieurs numéros (mesuré le 28/12/2026).
- **Un UPC nu n'entre dans le partagé que s'il est propre à UN fascicule** (#399, décidé le 28/12/2026). Le partagé,
  c'est le cache de résolutions et le pool de couvertures : ils servent tous les comptes, et une erreur n'y guérit pas
  d'elle-même. Un ISBN, un EAN de produit ou un UPC complet désignent un livre : admis. Un UPC sans son supplément de 5
  (12 chiffres, ou 14 avec un supplément de 2, `isBareUpc`) n'est admis que si GCD le connaît, lui ou sa base, sous
  leur forme imprimée ou EAN-13 (`gcdLookupCodes`), pour **un seul fascicule distinct** (une série, un numéro : les
  variantes comptent une fois, un fascicule sans numéro compte pour lui-même). Sinon il reste au compte qui l'a
  scanné. Une panne de GCD refuse. Sur 10 262 UPC nus que GCD connaît, 7 543 sont
  propres à un fascicule et 2 719 en pointent plusieurs (mesuré le 28/12/2026). Une exclusion totale aurait perdu
  les vrais codes produit uniques (TPB, one-shots).
  - **Au scan, un code ambigu ne désigne personne** : le match exact GCD (`pickExactIssue`) ne prend plus le premier
    fascicule venu. Le code complet prime sur sa base. Un lot qui pointe plusieurs fascicules distincts passe aux
    listes (« quel numéro ? », « quelle série ? »), où les matchs exacts s'ajoutent à ceux du préfixe (une forme
    EAN-13 n'a pas le préfixe du code imprimé). Quand seule la base d'un code complet est connue, le numéro porté par
    le supplément (ses 3 premiers chiffres) doit être celui du fascicule, sinon les listes (review #400). Metron suit
    la même règle : une liste `?upc=` de plus d'un fascicule ne rend personne pour un UPC nu (un UPC complet listé
    deux fois garde le premier).
  - **Le cache applique la règle à l'écriture ET à la relecture** (review #400). Toute écriture d'un UPC (GCD, Metron
    exact ou en dernier recours) passe par `isShareableBarcode` : un UPC nu inconnu de GCD que Metron résout est
    servi, mais pas caché (Metron sera relu au prochain scan). Et un hit de cache sur un UPC nu est revérifié : une
    série qui démarre n'a que son n° 1 sous ce code, le dump suivant lui ajoute les autres. L'entrée est alors
    ignorée et la liste revient.
  - **Après un choix dans la liste**, `resolveGcdIssue` ne cache le code GCD du fascicule (sous sa forme imprimée)
    que s'il est admissible.
  - **Le pool applique la règle à l'écriture** (`shareCover` refuse : « ta couverture reste à toi ») **et à la
    lecture**, par une seule porte (`loadPoolContributions`) pour le scan et le sélecteur. La feuille de couverture
    reçoit l'admission du serveur (`poolEligible`) : pour un code refusé, ni case de partage, ni « partagée ». La seule contribution
    sur un UPC nu, au moment de la décision, porte un code que GCD ne connaît pas : elle n'est plus servie, et
    reste en base.
- Avant #397, les écritures stockaient le code brut. Le même fascicule vivait sous deux codes, « déjà dans ta
  bibliothèque » ratait les BD VO, et le pool de couvertures était coupé en deux. La migration
  `20261228140000_canonical_upc_barcodes` a réécrit les fiches et la boîte (29 fiches, aucune jumelle, mesuré en
  prod). Elle échoue plutôt que de deviner si une jumelle apparaît. Les 2 entrées du cache à zéro de tête (saisies
  manuelles sans supplément) restent mortes, pour la raison ci-dessus.
- Les contributions au pool (`cover_contributions`) lient leur code au chemin du fichier. Le script
  `covers:canonical-barcodes` copie le fichier sous le code canonique, puis réécrit la ligne. L'ancien fichier
  reste, car les fiches qui l'ont adopté pointent dessus.

### 5.2 La cascade de résolution

```
GCD, en base (identifie : comics VO + BD franco-belge)
  → BnF (identifie : tout ce qui est publié en France — BD, manga VF, romans)
    → Google Books (complète : couvertures + romans étrangers) — CLÉ OBLIGATOIRE
      → Metron (enrichit la VO : couverture + series_type)
        → saisie manuelle + photo (le filet ultime, toujours disponible)
```

> **Raffiné le 19/07/2026 (issue #55)** : même quand l'identification rate PARTOUT, la **chaîne couverture**
> (§5.4) est tentée sur un ISBN avant de rendre « introuvable » — mesuré : les libraires (epagine) distribuent
> des livres qu'aucune base bibliographique ne connaît (l'auto-édition française, ex. Northstar Comics). La
> saisie manuelle s'ouvre alors **avec l'image et son explication** (« la couverture vient des libraires, ce
> livre n'est répertorié nulle part — remplis ses infos ») : l'utilisateur saisit le reste, la couverture
> sous les yeux. Et une **saisie manuelle rattachée à un code-barres part dans `barcode_cache`**
> (`source: "manual"`) : le premier qui saisit un livre inconnu le saisit pour tous les rescans — et, à
> l'ouverture multi-utilisateur, pour les autres (faits bibliographiques, aucun droit en jeu — contrairement
> au pool de photos, §5.4). Une entrée d'une **vraie source n'est jamais écrasée** par du manuel, et la
> qualité (fautes de frappe propagées) sera à re-peser au multi-user : provenance affichée + correction.

**Chaque source apporte ce qu'aucune autre n'a.** On n'en ajoute pas une de plus : chacune coûte une
implémentation, un cas d'erreur et un test.

| Source | Ce qu'elle identifie | Mesuré |
|---|---|---|
| **GCD**, importé chez nous (~75 Mo) | Comics VO **et BD franco-belge** — match par code complet, **par préfixe**, ou **par ISBN**. Zéro réseau, zéro quota. | 559 516 lignes, dont **89 314 FR** |
| **BnF** (API SRU, **gratuite, sans clé**) | **Tout ce qui est publié en France** : BD, **manga VF**, romans. C'est le **dépôt légal** — la couverture est exhaustive **par obligation légale**. | **95 %** (19/20 sur des ISBN réels de BD et manga : Dargaud, Delcourt, Ki-oon, Kana, Kazé, Ankama…) |
| **Google Books** (**clé obligatoire**) | Les **couvertures** (la BnF n'en fournit pas) et les **romans étrangers**. | cf. l'avertissement ci-dessous |
| **Metron** | Enrichit la **VO** : couverture + `series_type`. | — |

> **⚠️ Google Books EXIGE une clé — ce n'est pas une optimisation.** Testé : **429 sur tous les appels** depuis
> une IP de datacenter, et **re-mesuré le 13/07/2026 : 429 aussi depuis une IP résidentielle**. Sans clé,
> Google Books est inutilisable **partout, même en dev local**. La clé est gratuite (1 000 req/jour), et
> **côté serveur** comme le reste. Clé créée et vérifiée le 13/07/2026.

**Open Library a été écartée** (cf. §13) : testée sur de la BD française, elle trouve **0 sur 6**. Elle n'apporte
rien que la BnF ne fasse mieux. *(Précisé le 27/12/2026, review #376 : l'écart vise l'**identification au scan**,
par code-barres. Il ne couvre ni les couvertures et « autres éditions » par titre, branchées depuis le 19/07/2026
(§5.4), ni la **recherche par titre** du backlog (§12), où OpenLibrary est une source parmi d'autres et où
l'identification repasse ensuite par la cascade ISBN.)* Branchée le 27/12/2026 (§4.21) : un résultat
OpenLibrary que la cascade ne connaît pas entre avec `metadata_source = open_library`.

**Le principe reste le même que pour la VO : une source identifie, une autre habille.**
GCD et la BnF **identifient** ; Metron, Google Books et — en dernier recours — **la photo** fournissent la
**couverture**.

**Contrainte d'architecture** : la résolution vit derrière une **interface de providers**
(`resolveByBarcode`, `resolveByIsbn`), implémentations interchangeables essayées en cascade. Changer ou ajouter
une source = un branchement, pas une réécriture.

Ni **League of Comic Geeks** (aucune API publique) ni **CLZ** (base propriétaire) ne sont exploitables : tous deux
maintiennent leur propre base — ils font exactement ce qu'on fait ici.

### 5.3 Ce que le scan capte, et ce que l'app en fait

Dégradation douce : **jamais d'échec sec**.

| Ce que le scan capte | Ce que fait l'app |
|---|---|
| Code complet (UPC + supplément) | **Issue exacte, zéro question** — GCD, sinon **Metron par code exact AVANT les listes par préfixe** (vécu : un indé absent de GCD dont le préfixe, partagé, aurait affiché des listes sans rapport — 14/07/2026) |
| 12 chiffres, préfixe net (**81,7 %** des cas) | Série connue → *« quel numéro ? »*, **un tap** (liste des numéros de la série, pas de clavier). **Dédupliquée par numéro** : GCD indexe chaque variante de couverture comme une ligne, or la variante n'a aucune importance au barème — le représentant gardé est la couverture principale (celle que Metron référence). Vécu sur Alias: Red Band, 14/07/2026. |
| 12 chiffres, préfixe partagé (18,3 %) | **Liste courte** des séries possibles → **deux taps** |
| ISBN | Résolution directe : GCD, puis **BnF** (dépôt légal français) |
| Rien / inconnu | **Saisie manuelle** série + numéro, série **mémorisée** (la 2ᵉ issue prend 3 secondes). *Périmètre décidé le 19/07/2026 (#35) : LA dernière série (+ sa catégorie), en `localStorage` — pas de liste, pas de table.* |

Rappel technique : **`BarcodeDetector` natif ne renvoie pas le supplément de 5 chiffres.** Et **mesuré le
14/07/2026 : le port JavaScript de ZXing (`@zxing/library`) non plus** — son décodeur d'extensions est cassé
(testé sur image synthétique parfaite, à tous les offsets : `NotFoundException` systématique). C'est
**zxing-wasm** (le ZXing C++ compilé en WebAssembly, maintenu) qui lit le supplément (`eanAddOnSymbol: Read`),
avec deux particularités mesurées : il rend l'UPC-A sous forme EAN-13 (zéro de tête, retiré par le routeur) et
ne cherche le supplément que dans une fenêtre d'écart stricte (~9-10 modules — les codes réels sont conformes).
Un test de non-régression sur codes synthétiques verrouille tout ça. Le supplément reste une lecture
opportuniste : on ne peut jamais compter dessus — d'où cette cascade. La fenêtre de grâce d'1,5 s du scanner ne vaut que pour les **UPC** (fascicules), où le supplément porte le numéro d'issue ; un **ISBN part au premier décodage**, son supplément étant le prix (fluidité #331, 23/09/2026). Quand un code part (grâce, verrou après émission, réarmement et sourdine de rafale, veille) est décidé par une machine pure, `components/scan/scan-emitter.ts` (#251, 30/12/2026), le composant caméra n'en exécute que les effets ; ses invariants (un code en grâce a toujours un timer, un scanner sourd n'a jamais de code en grâce, en rafale un code ne quitte la grâce qu'émis, muté ou consommé par la veille) sont vérifiés sur toutes les suites d'événements courtes. L'indice « cadre aussi les petits chiffres » montre le code en grâce **courant** : en scan unitaire, celui qui a remplacé le premier.

### 5.4 Les couvertures — la photo est la vraie réponse

**Constat vérifié : il n'existe aucune source de couvertures VO à la fois gratuite, fiable et utilisable
commercialement.** C'est logique — une couverture est une **œuvre sous copyright de l'éditeur**.

| Source | Verdict |
|---|---|
| **Comic Vine** | La plus grosse base d'images, indé compris — mais **usage commercial explicitement interdit** (clé révoquée), 200 req/h. ✅ **Ajoutée le 13/09/2026 (#279), l'app étant non commerciale** : source de **candidates** de la feuille seulement (jamais la cascade), **lien direct jamais rapatrié** (clause « ne pas reproduire »), lien retour au pied du Profil, **débranchable** en retirant `COMIC_VINE_API_KEY`. Mesuré sur *Absolute Green Arrow* #4 : 2 images là où Metron en a 8 — son apport, c'est l'indé. |
| **GCD** | Les scans existent sur le site mais **pas dans le dump** (vérifié : aucune table `cover`). Hotlinker = fragile et discourtois. |
| **Google Books** | Couvertures **par ISBN seulement** → parfait pour BD, manga, roman, TPB, omnibus. **Inutile pour les fascicules**, et **exige une clé** (429 systématique sans clé, même en résidentiel). |
| **BnF** | Identifie très bien (95 %) et, depuis le **17/02/2026**, expose un **Service Couvertures officiel** (bêta) — ✅ **ajouté le 19/07/2026** : par ISBN/EAN/ark, gratuit, sans clé, conditions BnF (source créditée). Mesuré : HEAD refusé (405), **image absente = HTTP 500** (pas 404), fonds récent clairsemé. |
| **Marvel API** | Gratuite et officielle, mais **Marvel uniquement** → ne résout pas l'indé. |
| **Metron** | Héberge des couvertures, gratuit — mais CGU « usage personnel », même limite qu'ailleurs. |
| **OpenLibrary** | ✅ **Ajoutée le 19/07/2026** — par ISBN, gratuite, **sans clé**, hotlink accepté. Mesuré : bonne sur les romans, correcte sur le manga VF, variable sur la BD. |
| **Inventaire.io** | ✅ **Ajoutée le 19/07/2026** — projet ouvert (données CC0), API par ISBN sans clé, images communautaires. Point fort mesuré : le fonds **francophone**. **Mesuré le 12/09/2026 (#270)** : leur cache de fichiers pleine taille (`/img/entities/<hash>`) sert des **200 image/webp de 0 octet**, immutables un an, alors que leur redimensionneur (`/img/entities/400x400/<hash>`, ratio préservé) régénère depuis la source → **la variante 400x400 est le chemin fiable** (provider ET rapatriement), l'URL nue le repli. |
| **League of Comic Geeks / CLZ / Bedetheque** | Vérifié le 19/07/2026 : **aucune API publique** — communautés fair use ou base propriétaire payante. Le problème est structurel, pas un trou de recherche. |
| **epagine (`images.epagine.fr`)** | ✅ **Ajoutée le 19/07/2026** — le CDN d'images des libraires français (Place des Libraires, leslibraires.fr) : **la mieux fournie en VF récente** (mesuré : seule source à avoir un Urban Comics 2022 absent partout ailleurs). **Pas d'API publique ni de licence affichée** : hotlink assumé, en **dernier cran seulement**, avec la réparation des couvertures comme filet (voir décision ci-dessous). Motif d'URL mesuré : `/{3 derniers chiffres ISBN}/{isbn}_1_75.jpg` ; **ISBN inconnu = HTTP 200 mais placeholder PNG** (2 687 o) — les vraies couvertures sont des JPEG. |

> **Comic Vine, décision du 19/07/2026** (*levée le 13/09/2026, #279 — voir « Comic Vine, débranchable » plus
> bas*) : différée. La plus riche des bases VO (indés compris) mais licence
> **non-commerciale stricte** (clé révocable). À rouvrir **sur mesure d'usage** : si le filet photo se déclenche
> trop souvent sur de la VO ancienne/indé, on tranchera alors la question « l'app restera-t-elle non
> commerciale ? ».

**Décision : cascade automatique, puis la photo.**

1. **Tentative automatique** : Metron (VO) puis, pour tout ISBN sans image, la chaîne **Google Books (avec
   clé) → OpenLibrary → Inventaire → BnF Couvertures → epagine** (décisions du 19/07/2026 — chaque cran ne
   s'exécute que si le précédent n'a rien trouvé : zéro coût sur le chemin heureux, et le résultat part en
   cache, payé une seule fois par code). epagine ferme la marche : la mieux fournie en VF mais la seule sans
   engagement d'ouverture — sollicitée uniquement quand tout le reste a échoué.
   Mesuré le 13/07/2026 sur un petit échantillon VF : Google Books a la **fiche** (pages, éditeur — utile pour
   deviner la catégorie) mais souvent **pas d'`imageLinks`** → les replis OpenLibrary/Inventaire comblent
   (mesuré 3/3 le 19/07/2026 sur manga VF, BD, roman).

> **Découverte mesurée (13/07/2026), CORRIGÉE le 12/09/2026 (#276) : les FILTRES Metron ne voient que la
> couverture principale — le DÉTAIL porte les variantes.** GCD indexe chaque variante (Nightwing #123 = 6
> codes-barres) ; chez Metron, le `gcd_id` **d'une variante** ne matche pas, et le filtre `?upc=` (match exact)
> non plus. Le supplément UPC encode la couverture en **4ᵉ position** (`…123`**`2`**`1` = cover B) : pour
> retrouver l'issue, **normaliser le supplément (4ᵉ chiffre → 1)**, sinon retomber sur série + numéro. Vérifié
> aussi : `?gcd_id=` **fonctionne** avec le gcd_id de la couverture principale. **Mais** le détail
> `/issue/{id}/` — déjà chargé par le provider pour `series_type` — expose `variants[]` avec `name`, `upc` et
> `image` (mesuré sur *Absolute Green Arrow* 2026 : #1 = 36 variantes dont 8 avec UPC, #4 = 7 dont 4). Depuis
> #276, **le code scanné choisit la variante** : la couverture posée est celle de l'exemplaire tenu, sans appel
> de plus. Une variante que Metron n'a pas (cover H du #4, mesuré) ou une exclusivité boutique sans UPC reste à
> choisir à la main dans le sélecteur, ou à photographier.
2. **Sinon, l'app propose de photographier la couverture** — la caméra est **déjà ouverte** pour le scan et le
   livre est **déjà dans la main**. Un tap.

Ce n'est pas un pis-aller, c'est meilleur qu'une API : **100 % de couverture** (y compris le Kickstarter tiré à
500 exemplaires), **zéro risque juridique même en commercialisant** (chacun photographie *sa* pile, aucune
redistribution), **zéro quota**, et c'est **l'exemplaire réel** avec sa vraie variante.

**Stockage** : Supabase Storage, **1 Go gratuit**. Compression **WebP côté client** (~150 Ko/couverture) →
**~6 000 bouquins**. Hors d'atteinte.

> **Décisions du 19/07/2026 (implémentées, issue #33)** :
> - **Bucket `covers` PUBLIC**, chemins `{user_id}/{book_id}.webp` — deux UUID, indevinables, pas de listing.
>   URL directe dans `books.cover_url`, comme les couvertures externes : zéro plomberie d'URLs signées, cache
>   `next/image` intact.
> - **Photos strictement PAR UTILISATEUR** (policies d'écriture par dossier). ~~Le **pool partagé** (« le
>   premier qui photographie, les autres en profitent ») est une piste multi-user volontairement non
>   ouverte~~ — **ouvert le 13/09/2026 (#278)**, l'app étant non commerciale : voir « Le pool partagé »
>   ci-dessous. Les policies par dossier restent ; la copie partagée vit dans `shared/`, écrite par le serveur.
> - ~~**La photo est le filet ULTIME**~~ — règle du 19/07/2026 (#33/#47 : proposée seulement quand
>   `cover_url` est vide, une couverture de **source** intouchable, seule une photo maison reprenable),
>   **abrogée le 12/09/2026 par #275** — voir « Choisir sa couverture » ci-dessous. Restent de cette époque :
>   l'URL versionnée `?v=` pour casser les caches, et l'**import galerie** à côté de la caméra (deux inputs
>   explicites, #50).
> - **Compression** : 800 px de grand côté, WebP qualité 0,8 (~60-150 Ko) ; un seul objet par livre, écrasé.

> **Choisir sa couverture — décisions du 12/09/2026 (epic #274, lot A livré en #275)**
>
> **L'app est non commerciale.** Décision structurante, prise avec Léna : elle lève l'argument « aucune
> redistribution » qui protégeait un usage commercial, et ouvre Comic Vine (lot C, #279) et le pool partagé
> (lot D, #278). Si ça change un jour : retirer la clé Comic Vine et fermer le pool.
>
> - **Toute couverture se remplace**, à volonté : photo ou import galerie, quelle que soit l'origine de
>   l'actuelle (source, rapatriée, photo, vide). Le « filet ultime » n'existe plus. *Constat qui a précipité la
>   décision* : depuis le rapatriement #208, les couvertures de source vivaient dans notre bucket et passaient
>   pour des photos maison — le verrou #47 était tombé en silence ; on l'a rendu volontaire.
> - **`books.cover_chosen_at`** : nul = automatique, daté = **choisie**. **Aucun automatisme ne remplace une
>   couverture choisie qui s'affiche** — réparation #53, rescan (`mergeBookFieldsOnRescan` ne la porte pas),
>   rapatriement #208 (il la rapatrie, ne la remplace pas), fusion (`merge_books` : la couverture choisie
>   gagne, quel que soit le côté ; deux choisies → celle du livre conservé). **Seule exception** : une
>   couverture choisie **confirmée morte** côté serveur est réparée comme les autres et repasse en
>   automatique — une image morte n'est le choix de personne ; le doute (vérification impossible) profite au
>   choix.
> - **« Revenir à l'automatique »** : vide le verrou, rejoue la chaîne (`findReplacementCover`), pose le
>   résultat — éventuellement rien. Métré comme la réparation (`cover_repair`, 5/min).
> - **Une seule feuille, autonome.** « Changer la couverture » s'ouvre au tap sur la vignette — en Biblio **et
>   au Journal** — et depuis la fiche d'édition (§4.12). *Corrigé en review #280* : « un seul lieu, la Biblio »
>   supposait que tout livre y a une fiche, ce qui est faux pour un **emprunt lu** (hors inventaire, #152) ; le
>   Journal est son seul écran, comme pour la catégorie. La feuille **relit l'état réel du livre à
>   l'ouverture** (`getCoverState`) : la vue `journal_entries` ne porte pas `cover_chosen_at`, et l'écran de fin
>   de scan ne sait pas ce qu'un livre déjà connu avait. Le Journal garde un lien « Modifier la fiche dans la
>   Biblio » pour le reste de la fiche (`/bibliotheque?vue=tous&livre=<id>`). Le scan à l'unité a sa porte sur
>   l'écran de fin (le livre est dans la main) ; **rien en rafale** — la chaîne ne s'arrête jamais (§4.13).
> - **Invariant en base** (review #280) : `check (cover_chosen_at is null or cover_url is not null)` — une
>   couverture choisie est forcément une couverture ; `merge_books` peut prendre `merged.cover_url` sans
>   `coalesce`.
> - **Le cercle suit le choix** : un trigger dédié (`books_bump_fact_version_cover`) périme les bilans quand
>   une couverture **choisie** change, ou cesse de l'être — jamais pour le rapatriement nocturne d'une
>   automatique (le trigger historique ignore `cover_url` exprès).
> - **`isHouseCoverPhotoUrl` dit « chez nous », pas « photo »** : photo, photo de rafale et rapatriée sont
>   traitées pareil (pas d'optimiseur, pas de réparation, jamais dans le cache partagé) ;
>   `isInternalizedCoverUrl` ne sert qu'à l'étiquette de la feuille.
> - **Le sélecteur (lot B, #276, livré le 12/09/2026).** La feuille montre les **candidates** de toutes les
>   sources, chargées **à la demande** à son ouverture (jamais au scan : zéro coût sur le chemin heureux), **en
>   parallèle** sous le budget de résolution (7 s) — une source en panne n'empêche pas les autres, la feuille dit
>   « certaines sources n'ont pas répondu » et propose de réessayer. VO : Metron, principale puis chaque
>   variante étiquetée par son nom, **la variante scannée entourée** (et posée au scan, voir l'encadré Metron).
>   ISBN : Google Books, OpenLibrary, Inventaire (variante 400x400, #270), BnF Couvertures, epagine, étiquetées
>   par source. Un tap = `chooseCover` : garde SSRF `isKnownCoverImageUrl`, écrit `cover_url` +
>   `cover_chosen_at` sur le **livre, jamais dans `barcode_cache`** ; le job #208 rapatrie la nuit suivante,
>   avec **`?v=` sur l'URL rapatriée** (chemin déterministe + cache d'un an : sans version, un second choix
>   serait invisible). Les candidates ne passent **pas par `next/image`** (`<img>` brut, `loading="lazy"`,
>   `referrerpolicy="no-referrer"`) — seule la couverture choisie, rapatriée, repasse par l'optimiseur ; une
>   candidate dont l'image ne charge pas disparaît de la grille. Quota **`cover_candidates`, 10/min** par
>   utilisateur (seuil en SQL). Hors ligne : « Pas de réseau — la photo reste possible ». Rattrapage prod : les
>   4 entrées de `barcode_cache` de variantes (cover A stockée sous un code de cover B) purgées après
>   déploiement.
> - **Les autres éditions (lot E, #277, livré le 13/09/2026).** Pour BD, manga et roman, une édition = un ISBN :
>   ce qu'on scanne est l'édition tenue. Le trou réel est le livre que personne n'a en image (réédition VF,
>   intégrale, collector, tome N quand la source s'arrête à N-1) et le **livre sans code-barres** (saisie
>   manuelle). OpenLibrary modélise l'œuvre et ses éditions, sans clé : `search.json?title=&author=` puis
>   `/works/{id}/editions.json` (3 œuvres, 20 éditions chacune, lues en parallèle ; image par
>   `covers.openlibrary.org/b/id/{id}-L.jpg`, éditeur et année extraits de la date libre). **Proposées, jamais
>   imposées** : ni la cascade ni la réparation n'y touchent (test) — les romans changent souvent de couverture
>   entre éditions, poser celle d'une autre serait un mensonge muet. Dans la feuille, section « Autres éditions »
>   avec **requête modifiable** (titre + auteur pré-remplis ; l'auteur BnF « Fléchais, Amélie (1989-....).
>   Auteur du texte » est nettoyé en « Fléchais »), chargée **au tap seulement**, étiquettes « Autre édition ·
>   Gallimard 2015 ». Un livre sans code ouvre directement sur cette section (la « Proposées » se tait). Même
>   quota que les candidates. **Google Books `intitle:` exclu** (quota global 900/j). **Mesure du 13/09/2026**
>   sur les 14 livres sans couverture de la prod + 3 témoins VF : **2/14** en prod (un omnibus Marvel VO, *The
>   Vampire Slayer* — 7 images, mais celles de la série Dark Horse 2014, pas de Boom 2022 : l'étiquette « autre
>   édition » n'est pas décorative), **0/5** sur les albums jeunesse Marvel VF, 0/1 sur *L'abîme* (BD Fnac),
>   1 timeout (`search.json` > 4 s) ; **3/3** sur les témoins (*La Horde du Contrevent* 5 images, *One Piece* 41,
>   *Astérix* 18). Verdict : OpenLibrary est solide sur le fonds classique (roman, manga, BD patrimoniale) et
>   maigre sur le récent VO grand format et la jeunesse VF. Le cran **Inventaire** (œuvres → éditions) reste à
>   mesurer sur la BD franco-belge récente avant d'être ajouté — pas dans ce lot.
> - **Le pool partagé (lot D, #278, livré le 13/09/2026).** Le paragraphe « pool partagé volontairement non
>   ouvert » plus haut est **caduc** : l'app étant non commerciale, une couverture photographiée ou choisie peut
>   être proposée aux autres pour le **même code-barres exact** (`barcode_raw`, supplément compris — une cover B
>   ne se propose qu'aux cover B). **Une contribution est une candidate de plus** dans la feuille, étiquetée
>   « Photo de {pseudo} » si le contributeur a rejoint le cercle (§4.14 : le pseudo n'est cherchable qu'à
>   l'entrée au cercle, les défauts Google/email ne fuient jamais — la fonction `get_cover_contributions`,
>   `security definer`, rend `null` sinon → « Photo d'un·e lecteur·ice »). Elle ne devient couverture par
>   défaut **au scan** que pour un code qu'aucune source ne couvre (appliqué par la route APRÈS la cascade, sur
>   le résultat rendu — **jamais dans `barcode_cache` ni `barcode_misses`**). **Opt-in pour une photo** (case
>   décochée, « vérifie qu'on n'y voit rien de personnel »), **cochée par défaut pour une rapatriée** d'une
>   source ; « Ne plus partager » = retrait doux, ceux qui l'ont prise la gardent ; changer sa couverture rend
>   la contribution « périmée » (`source_cover_url`), la case propose « Partager la nouvelle couverture ». **La
>   copie vit dans un dossier COMMUN** `covers/shared/{barcode}/{uuid}.webp` (copie serveur, aucun client n'y
>   écrit) : elle **survit à la suppression du compte** du contributeur — la ligne part par cascade, le fichier
>   reste tant qu'un livre le référence, puis la purge #205 le ramasse (`cover_contributions.cover_url` compte
>   comme référence). Table `cover_contributions` (RLS : **lecture des siennes seulement** — les autres passent
>   par la fonction —, écriture des siennes, pas de DELETE), **cloisonnement prouvé en CI** (B lit la
>   contribution de A par la fonction seulement, ne l'écrit ni ne la modifie ; le CHECK, **ancré**, refuse une
>   URL hors de `shared/`, d'un autre code, ou avec le chemin caché en query ; les colonnes techniques sont hors
>   de portée du client). Export : mes contributions. **Un UPC nu n'y entre, et n'en sort, que s'il est propre à un
>   fascicule** (#399, §5.1).
>   **Durci après l'audit du 13/09/2026** : le pseudo n'est montré qu'entre **amis acceptés** (même critère que
>   les bilans du cercle — « Léna possède ce livre » n'est pas pour des inconnus) ; le partage est **métré**
>   (`cover_share`, 5/min — une copie Storage par appel) et ne recopie rien si la contribution vivante reflète
>   déjà la couverture ; le partage **automatique** d'une rapatriée à l'ouverture de la feuille est **silencieux**
>   (pas de re-rendu de la Biblio) ; les consommateurs (route de scan, candidates) ne proposent qu'une URL de
>   `shared/` quoi que la table contienne ; une copie partagée **morte** se répare comme une source ; le code
>   brut est validé partout (`^\d{8,18}$` — 18 = ISBN + supplément prix) ; `chooseCover` accepte une copie du
>   pool ; Metron est lu par **identifiant** (un tick) quand le livre le porte.
> - **Comic Vine, débranchable (lot C, #279, livré le 13/09/2026).** L'encadré « différée » du 19/07/2026 est
>   levé par la décision non commerciale. Conditions relues le 12/09/2026 : clé gratuite, non commercial strict,
>   **200 req/ressource/h** (quota global `comic_vine_hourly` 150/h en SQL), mise en cache et **lien retour**
>   obligatoires, « ne pas reproduire sur un autre support ». D'où : **candidates de la feuille seulement** (la
>   cascade et la réparation ne l'appellent jamais — testé), **lien direct, jamais rapatrié** (`covers-internalize`
>   l'exclut dès la sélection ; l'hôte est dans `remotePatterns` et la garde SSRF pour l'affichage et la
>   re-vérification), légende « Comic Vine · {caption} », ligne d'attribution au pied du Profil **si la clé est
>   posée**. Pas de code-barres chez eux : volume cherché par **nom de série normalisé puis année de début la plus
>   proche** (celle de la série GCD), issue par numéro ; `image` + `associated_images[]` (variantes légendées),
>   jamais présélectionnées. **Muet sans `COMIC_VINE_API_KEY`** (motif Google Books) — retirer la variable sur
>   Vercel débranche ; `scripts/covers-comicvine-detach.mts` re-résout ensuite les livres qui pointaient chez eux
>   et les repasse en automatique. La clé se pose **sur décision explicite**, le lot est livrable clé absente.

> **Décisions du 19/07/2026 (deuxième vague — le trou VF)** — déclencheur : *Batman : La Cour des Hiboux*
> (Urban Comics 2022, 9791026820963), fiche Google Books **sans image**, inconnu d'OpenLibrary, d'Inventaire
> et du Service Couvertures BnF ; seule epagine l'avait.
> - **Deux crans ajoutés** à la chaîne ISBN : **BnF Couvertures** (API officielle, légitime) puis **epagine**
>   (le mieux fourni en VF, mais hotlink sans garantie — dernier cran, voir tableau).
> - **Une entrée de cache sans couverture n'est plus figée** : au rescan, la chaîne couverture est retentée
>   et l'entrée **réparée** si elle rapporte — les crans s'étoffant avec le temps, les livres déjà scannés
>   en profitent sans repayer l'identification.
> - **Livré (issue #53, 19/07/2026) — la réparation des liens cassés**, la contrepartie du hotlink epagine :
>   l'image qui ne charge plus (`onError` client, anti-boucle par session) déclenche la re-résolution serveur
>   de la chaîne couverture → `books.cover_url` et l'entrée `barcode_cache` sont réparés, la vignette se
>   remplace sur place. **Le doute profite toujours à l'existant** : la couverture n'est vidée (retour au
>   filet photo #33) que si la chaîne n'a rien ET que l'URL actuelle est CONFIRMÉE morte côté serveur — un
>   `onError` client peut n'être qu'un problème de réseau local. Les photos maison ne passent pas par là
>   (elles sont chez nous). Décision pure et testée (`lib/books/cover-repair.ts`).

### 5.5 Deviner la catégorie du barème

La catégorie est **proposée**, jamais imposée. Ordre des signaux, du plus fiable au moins fiable :

| Signal | Catégorie proposée |
|---|---|
| `series_type` Metron = Single Issue / One-Shot / Annual | `issue` |
| `series_type` Metron = Trade Paperback / Hardcover / Graphic Novel | `comics` |
| `series_type` Metron = Omnibus | `omnibus` |
| Code **UPC-A** (donc fascicule VO) sans autre signal | `issue` |
| Éditeur manga FR renvoyé par la BnF (Glénat, Kana, Pika, Kurokawa, Ki-oon, Kazé, Ankama…) | `manga` |
| Éditeur franco-belge renvoyé par la BnF (Dargaud, Dupuis, Le Lombard, Casterman, Delcourt, Bamboo…) | `bd` |
| Éditeur comics VF (Panini, Urban Comics…) | `comics` |
| Aucun signal illustré, catégorie Google Books « Fiction » / « Literary » | `roman` |

**Point faible connu et assumé** : pour la **VF**, on n'a que des indices (éditeur, pages, langue). Ça se
trompera parfois. **C'est pour ça que la correction en un tap n'est pas une option mais une exigence.**

### 5.6 La date de parution — celle de l'édition (#357, décisions du 06/12/2026)

Stockée en **ISO partiel** (`books.published_date` : `2023`, `2023-10` ou `2023-10-18`, CHECK en base) : **jamais
de « 1er janvier » fabriqué**, une année seule reste une année seule. Tout passe par `normalizePartialDate`
(`lib/books/published-date.ts`), qui lit les formes réelles mesurées — ISO, ISO avec heure et fuseau (Google
Books chez Gallimard : le jour ÉCRIT est gardé), zéros GCD (`2025-05-00` → `2025-05`, `0000-00-00` → rien),
texte libre BnF (`DL 2023`, `cop. 2019` → l'année).

| Source | Ce qu'elle donne | Précision |
|---|---|---|
| **GCD `on_sale_date`** | La **mise en vente** (comics VO) — ignorée si GCD la marque incertaine | jour, souvent |
| **Metron `store_date`** | La sortie en boutique (VO) | jour |
| **Google Books `publishedDate`** | La date de l'édition (VF et VO) — parfois celle d'une AUTRE édition sous le même ISBN | jour, souvent (au mois ou mieux pour 80 % des ISBN interrogés, mesuré le 06/12/2026) |
| **Inventaire.io** `wdt:P577` (#361) | La date de publication de l'**édition** — communauté francophone, bon sur la VF récente | jour, souvent ; parfois l'année |
| **OpenLibrary** `publish_date` (#361) | La date de l'édition, en **forme libre** (« Sep 23, 2015 ») — lue par `normalizeFreeTextDate` ; un **1er** y est un remplissage (31 % des jours mesurés, contre ~3 % attendus) : il ne vaut que le mois, et `1970-01-01` rien | variable |
| **GCD `key_date`** | La date de **couverture** — en retard sur la sortie réelle ; **jamais en concurrence avec `on_sale_date`**, même plus précise | mois, au jour pour 26 % (mesuré) |
| **Metron `cover_date`** (#361) | La date de **couverture** d'un fascicule Metron — repli quand `store_date` manque, comme la `key_date` GCD ; jamais une mise en vente. Servie **toujours au 1er** (`2022-11-01`) : ramenée au mois | mois |
| **BnF** (UNIMARC 100 `$a`, sinon 214/210 `$d`) | Le **dépôt légal** — l'autorité VF ; un 100 de périodique n'est pas contourné par le 214/210 (son `$d` est l'année de début) ; une date 100 inconnue retombe sur le 214/210 | année (le jour quand la notice le code, type `j`) |

**Le choix** (`pickPublishedDate`) : **la plus précise gagne** ; à précision égale, l'ordre du tableau. Au scan,
l'affinage (`refinePublishedDate`) sait d'où vient la date en place : une **mise en vente** (GCD `on_sale_date`,
Metron) ne cède qu'à **plus précis** ; une date de couverture ou un dépôt légal cède à précision égale
(`ResolvedBook.publishedDateIsSaleDate` ; une date lue dans le cache depuis GCD ou Metron est traitée en mise en
vente, par prudence). **L'autorité borne l'année** — GCD pour la VO, la BnF pour la VF : une candidate d'une
AUTRE année n'est gardée qu'à **trois mois du changement d'année** (année−1 d'octobre à décembre, année+1 de
janvier à mars), et jamais en année seule. La fenêtre, pas « ±1 an » (review #358 : onze mois d'écart passaient) :
le dépôt légal se fait au plus tard à la mise en vente — « DL 2022 » pour une sortie au `2023-01-05` —, et une
date de couverture a deux ou trois mois d'avance sur la boutique.

**L'objectif : au moins le mois, pour tous les livres (#361, décision du 06/12/2026).** Le jour est un bonus.
**On n'invente jamais un mois** : une date n'est retenue que si une source la DONNE pour ce livre. Écarté sur
mesure : la date de **création de la notice BnF** (100 `$a`, positions 0-7) — comparée à 150 dates Google au mois,
elle ne tombe sur le bon mois que dans **31 %** des cas (±1 mois : 63 %) : c'est la date du catalogage, pas de la
parution. Même règle à la lecture d'OpenLibrary : un « 03/04/2015 » (3 avril ou 4 mars ?) ne rend que l'année ; un
chiffre n'est lu comme jour que s'il ne peut pas être un mois. Inventaire et OpenLibrary **précisent seulement**,
comme Google Books : l'autorité borne l'année (One Piece 21 : OpenLibrary dit juillet 2013, le dépôt légal 2014 —
écartée). **Une mise en vente ne cède qu'à une date qui la PROLONGE** (review #362) : `2019-10` → `2019-10-16`, jamais
`2019-12-01` d'une autre source — seule une autre mise en vente (Metron contre GCD) la concurrence à la précision.
Ce qu'aucune source ne date se complète à la main dans la fiche (le rattrapage dit combien il en reste).

**Le scan à deux temps** (`deferCover`, l'essentiel du scan unitaire VF) : la BnF répond d'abord (l'année) ; la
phase couverture (`/api/lookup/[barcode]/cover`) interroge Google Books de toute façon et **précise la date au
passage** — fusionnée dans la feuille si elle est encore ouverte sur ce code, et **adoptée par le livre déjà
enregistré** depuis ce code (`adoptResolvedPublishedDate`, comme la couverture tardive). Si le mois manque
encore après Google, **Inventaire puis OpenLibrary** sont interrogés (#361) — dans le budget du scan, sans jamais
le bloquer, et sans rendre « dégradé » le verdict couverture s'ils échouent ; Inventaire partage sa requête avec
la chaîne couverture (une seule par ISBN). Même affinage dans la cascade non différée. **La date ne coûte jamais le
verdict couverture** (review #362) : un appel de date ne part que s'il reste au budget de quoi faire un appel
entier (son timeout), et le verdict « vérifiée sans image » est figé avant — sans ça, une date lente faisait
passer les 7 s et privait le livre de son tampon #176. Toute écriture de date
dans `barcode_cache` ou sur un livre hors du formulaire est un **compare-and-swap** sur la valeur lue
(`cache.setPublishedDate`) — jamais dans l'upsert d'une entrée lue avant les appels réseau, qui écraserait une
couverture posée entre-temps.

**Le rattrapage** (`npm run books:published-backfill`, dry-run par défaut, `--apply` pour écrire) : GCD chez nous
(par `gcd_id`, ISBN ou code — match **unique** seulement, chaque livre avec SON fascicule), puis la BnF, puis —
**tant que le mois manque** — Inventaire et OpenLibrary (gratuits), puis Google Books en dernier, **sous le quota
global partagé et un plafond par run** (`--google-max`, 300) : son quota est celui des scans du jour (#361). Les
fascicules résolus chez Metron sans date l'interrogent (`store_date`, sinon `cover_date` ; un tick du quota partagé
par appel). **Le débit est contrôlé, source par source** (#361, consigne de Prem : « faut contrôler le débit quand
on fait des scripts ») : `lib/net/rate-limiter.ts` impose un écart minimal entre deux appels (`RATE_LIMITS` :
Google, Inventaire, OpenLibrary 1 s ; BnF 250 ms ; Metron 5 s) et, sur un **429**, attend puis reprend
(`Retry-After` respecté) ; une source qui reste indisponible est laissée de côté pour le run, les autres
continuent (la BnF reprend aussi ses 5xx passagers). Le 06/12/2026, sans ce contrôle, Google coupait en 429 après
100 à 180 appels enchaînés. Le plafond Google compte les **tentatives**, reprises comprises — chacune consomme un
tick du quota partagé. **Sans réponse de la BnF, un ISBN attend le run suivant** (review #362) : sans l'autorité
qui borne l'année, une date OpenLibrary d'une autre édition passerait. La mémoire est sauvegardée tous les 25
ISBN, et un run où une source est restée indisponible sort en erreur. **Mesuré au dry-run du 06/12/2026** (avant
les règles de la review) : **636 → 323 livres sous le mois** sur 1 690 — fascicules 99 % datés (Metron), comics
98 %, BD et manga 97 %, roman 95 %. Les réponses
sont **mémorisées** (`data/published-date-backfill-answers.json`, gitignoré ; `--refresh` les oublie —
obligatoire après un changement d'un parseur de date, la mémoire stocke des dates parsées) : un ISBN n'est
interrogé qu'une fois, relancer le lendemain reprend vraiment. **Règle d'écriture** : **combler** un vide,
**préciser** une date que la nouvelle prolonge (`2023` → `2023-10-18`), **remplacer** une date qu'une machine a
posée — reconnue parce qu'elle vaut exactement ce qu'une source donne —, et **ne jamais contredire** une date
qu'aucune source ne donne (saisie à la main). Chaque écriture est un compare-and-swap sur la valeur lue ; même
planificateur sur `barcode_cache` (clé : l'EAN-13 pour un ISBN). `published_date` ne périme aucun bilan
(absente du trigger des versions de faits). **Mesuré au dry-run du 06/12/2026, sans
Google** : 1 506 livres datés sur 1 690 (89 %) — BD 93 %, comics 94 %, manga 95 %, roman 75 %, fascicules 76 %.

⚠️ `gcd_issues.on_sale_date` n'est rempli qu'après un `npm run gcd:load` sur un export régénéré
(`scripts/gcd-export.mjs` l'exporte désormais ; `gcd:load` refuse un CSV à l'ancien en-tête) ; avant, GCD ne
donne que sa date de couverture. Entre deux rechargements, `series:gcd-live` insère les fascicules nouveaux AVEC
leur `on_sale_date` (l'API la sert, sans drapeau « incertaine »). **L'ordre des runs est indifférent** : une date de
couverture écrite avant le rechargement est une écriture machine, remplacée au run suivant (review #358) ;
recharger d'abord épargne seulement des appels Google.

---

## 6. Les données GCD — mesuré, pas supposé

Mesures réelles sur le dump du **2026-07-01** (3,76 Go), via `scripts/gcd-inspect.mjs` et
`scripts/gcd-barcodes.mjs`, qui lisent le dump **en flux** sans jamais le charger en mémoire.

| Mesure | Valeur |
|---|---|
| Issues au total | 2 585 543 |
| Séries / éditeurs | 231 107 / 17 619 |
| **Issues avec un code-barres** | **423 907** |
| **Issues avec un ISBN** | **231 792** |
| **Lignes exportées (code-barres OU ISBN)** | **559 516** |
| **Poids de la table réduite, index compris** | **~75 Mo** (1/6 du plafond gratuit Supabase) |

**0. GCD n'est pas qu'américain — et ça change tout pour la VF.** Répartition des issues identifiables (ISBN ou
code-barres) **par langue de la série** :

| Langue | Avec ISBN | Avec code-barres |
|---|---|---|
| Anglais | 75 039 | 340 733 |
| **Français** | **89 314** | 8 162 |
| Néerlandais | 21 077 | 21 395 |
| Allemand | 15 830 | 12 705 |

**Il y a plus d'issues françaises avec ISBN que d'anglaises** : GCD indexe massivement la **BD franco-belge**
(Dargaud, Dupuis, Le Lombard, Casterman…). Conséquence directe : **la BD se résout en base, sans appel réseau**,
au même titre que les comics VO.

> **Piège évité de justesse** : le premier export ne gardait que les issues **avec un code-barres** — or la BD
> française est le plus souvent indexée **par ISBN seul**. On jetait **134 439 lignes**, dont l'essentiel de la
> BD. Or **un code-barres de BD *est* son ISBN** (EAN-13) : ces lignes sont parfaitement scannables. L'export
> garde désormais tout ce qui a **un code-barres OU un ISBN**.

**1. Le supplément est présent dans 67 % des codes stockés** (17-18 chiffres). Donc GCD connaît les codes
complets → une **recherche par préfixe sur les 12 premiers chiffres** retrouve la série même quand le scan rate
le supplément. **C'est ce que l'API Metron ne sait pas faire** (son filtre `?upc=` est un match exact).

**2. L'indé est massivement couvert.** Marvel (95 288) et DC (74 119) ne pèsent que **40 %** des issues
code-barrées. Le reste : Image (20 850), IDW (18 543), Dynamite (18 201), Boom! (12 896), Dark Horse (11 984),
Titan, Zenescope, Valiant, Avatar Press, Action Lab… **6 issues sur 10 ne sont ni Marvel ni DC.**

**3. La base est vivante** : 15 000 à 20 000 issues indexées par an depuis 2015, dont déjà 8 614 pour 2026.
**Et elle se lit en direct (#308)** : l'API REST publique (`https://www.comics.org/api/series/{id}/?format=json`,
`/api/issue/{id}/`) sert la série (nom, années, fascicules actifs, descripteurs « 2 - Le fils du démon ») et le
fascicule (numéro, titre, `key_date`, ISBN avec tirets, code-barres, pages en décimal) — sans clé, sans
recherche (les filtres `?name=` sont ignorés, `/api/issue/?isbn=` = 404), derrière Cloudflare. Le dump reste
la référence (rechargé à la main, trimestriellement — `npm run gcd:refresh`, ci-dessous) ; l'API rafraîchit toutes les heures ce qui est relié (§4.17-4).

**4. Le préfixe UPC-A identifie bien la série.** Sur 41 425 préfixes distincts : **93,9 % ne pointent que vers
une seule série** (81,7 % si on raisonne en issues). Les 6 % ambigus sont **structurels** — les éditeurs
recyclent un code fourre-tout pour les promos, le Free Comic Book Day, les one-shots (`Rick and Morty
Presents: …` = 22 séries sous un code), les collections scolaires. **Les séries régulières ont un préfixe
propre.**

### Import et rafraîchissement

- **Source** : le dump sur [comics.org/download](https://www.comics.org/download/) — une base **SQLite** (`.db`,
  7,4 Go décompressée, depuis décembre 2026 ; l'ancien dump MySQL `.sql` se lit toujours, #359), régénérée
  **toutes les 2 semaines**, **compte gratuit requis**.
- **Téléchargement : MANUEL** (#360, 30/12/2026). comics.org est un site bénévole derrière Cloudflare : on ne
  le contourne pas (le rejeu d'un cookie de session prenait des 403, les IP des runners sont les premières
  bloquées). Un clic sur « Download » dans le navigateur, vers `~/Downloads/current.zip`.
- **Tout le reste en une commande : `npm run gcd:refresh`** (`scripts/gcd-refresh.mts`, `--zip <chemin>` pour
  une autre archive). Dans l'ordre, et **rien n'est chargé si un contrôle échoue** :
  - le dump est lu dans l'archive **sans la décompresser** (`tar -tf`), exactement un `AAAA-MM-JJ.db` ;
  - **fraîcheur** : sa date doit être **strictement postérieure** au dernier chargé (`gcd_imports`) — `--force`
    passe outre ;
  - décompression sous `os.tmpdir()` (jamais dans le dépôt), puis l'**export** `scripts/gcd-export.mjs` →
    `data/gcd_issues.csv` (584 222 lignes) et `data/gcd_series.csv` (124 950 séries), `data/` gitignoré ;
  - **rien ne se perd** : chaque fascicule **nouveau** inséré en direct par l'API (#308) depuis le dernier dump
    (`gcd_id` au-delà de son `max_gcd_id`), relu **après** l'export, au plus près de la bascule, doit figurer
    dans le nouveau CSV — sinon la commande liste les manquants et s'arrête. Un fascicule disparu chez GCD (ou
    qui a perdu ses codes) manquerait à tous les dumps suivants : après vérification sur comics.org,
    `--accept-missing` charge quand même, le dump faisant foi. Un fascicule **ancien** (id sous le seuil) qui
    a reçu un code entre deux dumps n'est pas contrôlé : le dump suivant le porte, ou l'API le réinsère ;
  - le **chargement** (`gcd-load.mjs`) : staging pendant que la prod sert, garde à 90 % des lignes, bascule
    en une transaction courte. C'est une **table jetable**, reconstructible depuis le dump ;
  - sa **trace** dans `gcd_imports` (§7) **aussitôt après la bascule** — la base porte le nouveau dump, la trace
    le dit, même si la suite échoue —, puis les faits de série ;
  - le dossier décompressé supprimé, **même après un échec ou un Ctrl+C** (et un orphelin d'un run coupé est
    purgé au démarrage suivant). Le dernier dump est celui **chargé** en dernier (`loaded_at`).
  - `npm run gcd:load` reste lançable seul, mais **sans trace** : le rappel et la fraîcheur croiraient le dump
    d'avant.
- **Le rappel** : un job mensuel (`gcd-dump-reminder.yml`, le 2 du mois) lit le dernier `gcd_imports`. Au-delà
  de **90 jours**, il ouvre une issue « Dump GCD à rafraîchir » avec la marche à suivre, jamais une seconde tant
  que la première est ouverte ; le reste du temps, il ne fait rien.

### Le rafraîchissement n'est pas un problème — et voici pourquoi

**On n'aura presque jamais besoin de le refaire.** Ce qui manque dans une base GCD vieille de trois mois, ce sont
les **nouveautés** — ~1 500 issues par mois. Or les nouveautés, c'est exactement ce que **Metron** couvre le mieux
(il est alimenté chaque semaine sur les sorties).

**Donc la base se complète toute seule à l'usage :**

| Source | Rôle |
|---|---|
| **GCD** (import massif) | Le **fonds historique** : 559 000 lignes — comics VO, indé, rétro **et BD franco-belge** |
| **Metron** (à la demande) | Les **nouveautés** que GCD n'a pas encore, résolues au moment du scan |
| **Notre cache** | Chaque résolution réussie **enrichit notre base pour toujours** |

Le rafraîchissement du dump devient un **confort, pas une nécessité** : **trimestriel suffit**.

> **⚠️ Conséquence structurelle : deux tables, jamais une seule.**
> `gcd_issues` est un **pur import**, écrasé à chaque refresh. Notre **cache de résolutions** (les comics
> découverts via Metron) est une **table séparée, jamais écrasée**. Si on écrivait les résolutions Metron dans
> `gcd_issues`, **chaque rafraîchissement les détruirait** — et on perdrait du terrain à chaque fois qu'on croit
> en gagner.

**Automatisation** : une **commande locale** (`npm run gcd:refresh`, livrée par #360), lancée quand ça arrange.
Le chargement n'est pas une GitHub Action : il commence par un téléchargement qu'on ne scripte pas (Cloudflare),
et une CI pour un job **quatre fois par an** serait de l'ingénierie pour l'ingénierie. La CI ne fait que s'en
**souvenir** (le rappel à 90 jours).

### Licence — obligation, pas option

Données **GCD** et **Metron** en **CC BY-SA 4.0** → l'app **doit créditer les deux bases** (mention visible +
lien). Commercialisation possible à cette condition — **mais l'app est non commerciale depuis le 12/09/2026**
(§5.4), ce qui a ouvert **Comic Vine** (#279) : ses conditions exigent un **lien retour** (au pied du Profil, dès
que la clé est posée) et interdisent l'usage commercial et la reproduction (couvertures en lien direct, jamais
rapatriées). Revenir au commercial = retirer la clé Comic Vine, jouer `scripts/covers-comicvine-detach.mts`,
et fermer le pool partagé (#278).

---

## 7. Modèle de données

RLS activée **partout**, `user_id` sur **chaque** table utilisateur.

> **⚠️ Toutes les dates de lecture et d'achat sont des `date`, jamais des `timestamptz`.**
> Le bilan est **mensuel**. Avec un timestamp, une lecture terminée le **31 juillet à 23 h** en France bascule
> **en août** une fois convertie en UTC — le bilan qu'on lit à l'antenne serait faux d'un ou deux bouquins, et
> personne ne comprendrait pourquoi. Une lecture se termine **un jour**, pas à un instant : `date` est le bon
> type, et il supprime la classe de bugs entière.

> **⚠️ Suppression douce partout — la vision (§1) l'exige, le schéma doit le fournir.**
> `books`, `readings` et `purchases` portent un **`deleted_at`** (timestamptz, nullable). « Supprimer » = le
> renseigner ; toutes les requêtes de l'app filtrent `deleted_at IS NULL`. **Aucun `DELETE` SQL sur les données
> utilisateur, jamais** — une lecture enregistrée par erreur se marque, elle ne se détruit pas. L'export (§4.10)
> inclut aussi les lignes supprimées : ce sont les données de l'utilisateur, toutes.
> **Le « jamais » vaut pour les FAITS** (livres, lectures, achats, possessions), pas pour les choix qui se
> dédisent sans trace : les distinctions du mois et l'œuvre de l'année (`monthly_picks`, `yearly_picks`), les
> liens d'amitié (`friendships`), les agrégats rematérialisables (`monthly_reports`) ont une policy DELETE
> **voulue**, nommée dans leur entrée ci-dessous. Ne pas la « corriger » : c'est ainsi que le « Retirer » des
> distinctions s'est cassé en silence (`20260815100000`, #422).

### Tables utilisateur

**`profiles`** — un par utilisateur (`id` = `auth.users.id`, `display_name`).

**`books`** — le bouquin en tant qu'objet, tel que l'utilisateur l'a enregistré.

| Colonne | Rôle |
|---|---|
| `user_id` | RLS |
| `title`, `series_name`, `issue_number`, `authors`, `publisher`, `page_count` | Métadonnées d'affichage |
| `category` | **enum** : `issue` / `manga` / `bd` / `comics` / `omnibus` / `roman` |
| `barcode_raw` | Le code **tel que scanné**, supplément inclus |
| `barcode_type` | `isbn` / `upc` |
| `barcode_prefix` | Les 12 premiers chiffres — **indexé** |
| `isbn` | Si applicable |
| `cover_url` | Couverture distante (Metron / Google Books) **ou** chemin Supabase Storage si photo |
| `cover_chosen_at` | **Nul = automatique, daté = choisie** par l'utilisateur (#275) : aucun automatisme ne la remplace tant qu'elle s'affiche (§5.4) |
| `published_date` | Date de parution de l'**édition** (#357), **ISO partiel** `AAAA` / `AAAA-MM` / `AAAA-MM-JJ` (CHECK) ou NULL — §5.6. Le rescan et la fusion (`merge_books`) comblent, n'écrasent pas |
| `metadata_source` | `gcd` / `bnf` / `google_books` / `metron` / `open_library` (un résultat de la recherche catalogue que la cascade ne connaît pas, §4.21) / `manual` |
| `metadata_source_id` | L'identifiant chez la source (dont le **`gcd_id`**) — permet de re-résoudre plus tard |

**Contrainte d'unicité : `(user_id, barcode_raw)`.** Un rescan réutilise le livre existant, il n'en crée jamais
un second (cf. §4.2). Les livres **saisis à la main** ont un `barcode_raw` **nul** : en PostgreSQL les `NULL` ne
s'égalent pas, donc la contrainte **ne les bloque pas** — deux saisies manuelles restent possibles, ce qui est le
comportement voulu (on ne peut pas dédupliquer ce qui n'a pas de code).

> **Pourquoi stocker `barcode_raw` et `barcode_prefix` :** si on change de source demain, on **re-résout tout
> l'historique sans re-scanner un seul bouquin**. C'est le pont qui rend toute décision de source réversible.
>
> **Pourquoi stocker le `gcd_id`** : c'est le filtre le plus précis pour aller chercher **la bonne couverture**
> chez Metron (`?gcd_id=`) — bien plus fiable qu'une recherche par titre, qui confond les variantes de couverture.

**`readings`** — une lecture.

| Colonne | Rôle |
|---|---|
| `user_id`, `book_id` | |
| `status` | **enum** : `reading` / `finished` / `abandoned` — l'état **courant** |
| `started_at` | date, **librement saisissable** |
| `finished_at` | date, nullable — **c'est elle qui date les points** |
| `rating` | note sur **5**, demi-étoiles permises (`numeric(2,1)`, 0,5 → 5), **nullable** |
| `comment` | avis libre, **nullable** |

> `rating` et `comment` sont **facultatifs** : une lecture terminée sans note rapporte ses points normalement.
> Mais les **colonnes existent dès la première version** — une note non capturée est perdue pour toujours.

> **⚠️ `started_at` et `finished_at` sont nullables — décision du 20/07/2026 (#101), et elle a un prix.**
> Le geste « j'ai déjà lu » (§12) doit pouvoir enregistrer une lecture de l'étagère d'avant **sans inventer de
> date**. Deux contraintes d'origine sont donc tombées : `readings_finished_has_date` et le `NOT NULL` sur
> `started_at`. La règle « pas de date → pas de points » est désormais portée par le **moteur** (les points sont
> datés par `finished_at`, §3 règle 1), plus par le schéma.
>
> **Ce que ça coûte, et ce qui le compense.** La base ne rattrapait plus une lecture normalement suivie dans
> l'app qui perdrait sa date de fin — des points disparus du bilan, en silence. Un filet **affiné** l'a
> remplacée : *une lecture terminée sans date de fin doit aussi être sans date de début*
> (`readings_undated_finish_has_no_start`). Une lecture commencée dans l'app a forcément un `started_at` : le
> seul cas fautif casse, les quatre cas légitimes passent (en cours ; suivie de bout en bout ; « déjà lu » avec
> fin connue ; « déjà lu » sans rien). Les gardes applicatives restent en première ligne.
>
> Corollaire sur `reading_events.occurred_at`, que le trigger dérive de ces deux colonnes : **nullable** aussi.
> Un événement sans date reste au journal (rien n'est jamais effacé) mais **ne compte dans aucun mois** — une
> date inventée polluerait les comptages d'abandons et de reprises (§4.5), et plus rien ne la distinguerait
> ensuite d'une vraie.

**`reading_events`** — le **journal d'états, en append-only** : `reading_id`, `status`, `occurred_at`. Une ligne
à chaque changement, **jamais d'effacement**. C'est lui qui permet de compter les **abandons** et les
**reprises**, et de supporter plusieurs cycles sur un même bouquin. `readings.status` n'est que le **dernier
état connu** — une commodité de lecture, pas la vérité historique.

**`purchases`** — un achat : `user_id`, `book_id`, `purchased_at` (date).

**`ownerships`** — la **possession déclarée** (§4.13), indépendante de l'achat.

| Colonne | Rôle |
|---|---|
| `user_id`, `book_id` | |
| `owned_since` | date **nullable** — l'étagère d'avant n'a pas de date d'acquisition connue. Renseignée : le livre entre dans la courbe et les flux ; vide : il compte dans le **stock** seulement |
| `disposed_at` | date **nullable** — renseignée = « je ne le possède plus » (don, revente, perte) |
| `reopened_after` | date **nullable** (#413, 30/12/2026) — la **frontière d'épisode** : la dernière cession refermée par une réouverture. Les acquisitions datées au plus tard ce jour-là appartiennent à l'épisode clos |

**Une seule déclaration active par livre** (index unique partiel sur `(user_id, book_id) where deleted_at is
null`) : la possession est un **état**, pas un historique d'exemplaires. Quand elle existe, elle **fait
autorité** sur la possession — elle seule sait dire « je ne le possède plus » d'un livre pourtant acheté ;
sinon, un achat actif vaut possession.

> **Aucune lecture de cette table par le moteur de score.** C'est ce qui garantit qu'une possession ne peut
> pas peser sur le barème, quoi qu'il arrive ensuite.

**`wishlist_items`** (§4.22, #384) — une **envie** : `user_id`, `book_id`, `origin`
(`scan`/`title_search`/`manual`/`release`/`import`/`loan`), `wished_at` (date du repérage), puis `closed_at`,
`close_reason` (`purchased`/`owned`/`dropped`) et `purchase_id` (l'achat qui l'a close), soft delete.

- Une seule envie **ouverte** par livre (index unique partiel).
- La clôture est cohérente par CHECK : `closed_at` et `close_reason` vont ensemble, et `purchase_id` n'existe
  que pour `purchased`.
- RLS « own » : le livre et l'achat liés doivent être à soi, et pas de DELETE.
- Ni la règle de pile ni le moteur de score ne lisent cette table : une envie n'est pas de l'inventaire.

**`loans`** (§4.13, #164, #439) — **tout emprunt**, en cours ou clos : `user_id`, `book_id`, `borrowed_at`
(date **facultative**), puis `ended_at` et `end_reason` (`started`/`returned`/`acquired`), `created_at`, soft
delete. Depuis #439 : `lender_kind` (`library`/`person`, null = non précisé), `lender_name` (1 à 80 caractères),
`due_at` (date de retour prévue) et `reading_id` (la lecture que l'emprunt est devenu).

- Un seul emprunt **ouvert** par livre (index unique partiel) ; `ended_at` et `end_reason` vont ensemble (CHECK).
- CHECK : un nom jamais sans source ; l'échéance jamais avant la date d'emprunt ; `reading_id` seulement pour
  `started`.
- RLS « own » : le livre lié doit être à soi (et vivant pour un nouvel emprunt), la lecture rattachée doit être
  du même livre et du même compte (#439), et pas de DELETE.
- Ni la règle de pile ni le moteur de score ne lisent cette table : un emprunt n'est pas de l'inventaire.

**`monthly_picks`** (P1) — les **distinctions du mois** : `user_id`, `month` (1er du mois), `kind` (**enum** :
`favorite` / `good_surprise` / `bad_surprise`), `reading_id`, `comment`. Une distinction de chaque type par mois
au maximum (unicité sur `(user_id, month, kind)`). RLS « own » (la lecture doit être à soi) ; le DELETE est permis
depuis le 30/12/2026 : retirer une distinction (§4.4).

**`yearly_picks`** (#373, §4.19 décision 15) — **l'œuvre de l'année** : `user_id` (cascade RGPD), `year`
(smallint, 2000-2100), `reading_id`, `comment` (≤ 500 caractères), `created_at`. Une par année au plus (unicité
sur `(user_id, year)`). RLS « own » : la lecture élue doit être à soi, et le DELETE est permis (un choix
éditorial se dédit, comme `monthly_picks` depuis le même jour). Privée : aucune RPC du cercle ne la lit. Exportée
(§4.10).

**`monthly_objectives`** (P1) — `user_id`, `month` (1er du mois).
**`objective_targets`** (P1) — `objective_id`, `category`, `target_count`.

**`friendships`** (§4.14, lot A) — le lien du cercle, en **paire canonique** (`user_low < user_high`,
unicité sur la paire : une seule ligne possible par duo — la demande croisée se cogne dessus et devient
acceptation) : `id`, `user_low`, `user_high`, `requester_id` (départage reçu/envoyé), `status`
(`pending`/`accepted`), `created_at`, `accepted_at`. RLS : chaque membre de la paire lit ; seul le
demandeur insère (`pending`, les **deux** comptes entrés au cercle — vérifié par `is_circle_member()`,
`security definer`) ; seul le **destinataire** accepte, et l'update ne peut toucher que
`status`/`accepted_at` (GRANT par colonnes — la paire est infalsifiable) ; refuser/annuler/retirer =
DELETE par l'un ou l'autre, **silencieux**. Exception assumée à « suppression douce partout » : un lien
est un état relationnel, pas une donnée de lecture. `profiles` gagne `circle_joined_at` (la porte §4.14)
et un **index unique sur `lower(display_name)`**. Les fonctions `security definer` du cercle — la SEULE
porte vers les données d'autrui, `profiles_select_own` et les policies `monthly_reports` ne bougent pas :
`search_circle_profiles(prefix)` (préfixe ≥ 2, 10 résultats, sous quota, comptes entrés au cercle
seulement, jokers LIKE échappés), `get_circle_profiles()` (pseudo + photo des comptes liés à l'appelant),
`get_circle_monthly_reports()` (lot B — les lignes d'agrégat des amis **acceptés ou de soi-même**
(#252, mode spectateur), jamais une lecture brute) et `get_circle_monthly_picks()` (lot B — type +
lecture des distinctions des **mois clos** des amis acceptés ou de soi-même, filtre UTC comme la
synchro #214). S'y ajoute `count_pending_friend_requests()` (`security invoker` — la
RLS fait autorité) : la pastille de la nav en un seul appel, l'identité lue dans le jeton. **Le reveal
(#243)** : table `monthly_reveals` (`user_id`, `month` au 1ᵉʳ, `revealed_at` — SELECT/INSERT own, mois
clos seulement, **aucune policy UPDATE/DELETE** : sens unique structurel) et prédicat
`is_month_revealed(owner, month)` (`security definer`, réutilisé par les deux RPC du cercle) : révélé
manuellement OU un mois entier écoulé depuis la clôture.

**Le référentiel de séries (§4.17, lot A #291, 14/09/2026)** — commun à tous les comptes, comme GCD :
`series` (`id`, `name` canonique, `name_normalized` entretenu par trigger — `normalize_series_name()`,
miroir SQL de `lib/series/normalize.ts` —, `category`, **le fait** : `total_volumes` OU `is_ongoing`
(CHECK exclusif), `fact_declared_by`/`fact_declared_at`, `fact_source` human | gcd — un fait posé par la
synchronisation `sync_series_facts_from_gcd()` (service role, job `series:gcd-facts` chaque nuit et derrière
`gcd:load`) ou `anilist` (`declare_series_fact_from_source()`, job `series:anilist-facts`) n'écrase jamais un fait
humain, et `merge_series` le recopie avec le reste —, `anilist_searched_at`, `created_by`) ; `series_external_ids`
(`series_id`, `source` bnf/gcd, `external_id`, clé primaire (source, id) — **plusieurs par série**, une
notice BnF par édition ; depuis #299 le plancher VF par édition : `known_max`, `known_max_label`,
`known_max_checked_at`, posés par le job de nuit en service role, index partiel sur l'ancienneté) ; `series_events` (historique **en ajout seul** : `kind` declare_total /
declare_ongoing / rename / merge, valeurs, `user_id` en `set null` à la suppression du compte — l'événement
reste, anonymisé). Les trois tables : SELECT pour tout authentifié, **aucune policy d'écriture** — seules les
RPC `security definer` écrivent, en vérifiant l'appelant : `find_or_create_series(name, category, bnf?, gcd?)`
(identifiant d'abord, nom normalisé ensuite — sans conflit d'identifiant GCD —, création sinon ; verrou
consultatif sur le nom ; appelable en service role pour le rattachement du parc), `link_book_series`,
`declare_series_fact`, `rename_series` (le `series_name` des livres suit, tous comptes), `merge_series`
(refus si deux identifiants GCD ; livres, identifiants et historique migrent, le fait de la conservée
l'emporte) — les trois derniers sous quota `series_write` (30/min). `books.series_id` (nullable, `set
null`) est le lien de l'utilisateur ; `merge_books` le comble comme les autres champs. L'indice GCD vivant
= `gcd_series_max_issue_numbers(ids)`, jamais stocké. Export : `series_events` de l'utilisateur seulement
(le référentiel n'est pas une donnée personnelle). Cloisonnement prouvé en CI (test d'isolation étendu).

### Tables de référence (GCD, en lecture seule)

**`gcd_issues`** — **`gcd_id`**, `barcode` *(indexé)*, `barcode_prefix` *(indexé)*, `series_id`, `number`,
`isbn` *(indexé)*, `page_count`, `key_date`, `on_sale_date` (#357, vide si GCD la dit incertaine), `title`. **559 516 lignes** — tout ce qui a **un code-barres OU un
ISBN** (donc la BD franco-belge, indexée par ISBN).

**`gcd_series`** — `id`, `name`, `format`, `year_began`, `publisher`, `language_id`, et depuis le 14/09/2026
`is_current`, `year_ended`, `issue_count`, `last_number` (le `number` du fascicule `last_issue_id` s'il est numérique —
58 526 séries — le total d'une série close, §4.17-4). 121 308 lignes.

Ces deux tables sont **jetables** : écrasées à chaque rafraîchissement du dump, entièrement reconstructibles.

**`gcd_imports`** (#360) — la trace des chargements, **en ajout seul** pour les rôles de l'API (update,
delete et truncate révoqués à anon, authenticated et service_role ; `postgres`, propriétaire, garde la main) :
`dump_date` (lue dans le nom du `.db`), `loaded_at`, et les comptes **du dump** — `issue_count` en **lignes** de
`gcd_issues` (un fascicule à plusieurs codes en a plusieurs : 584 222 lignes pour 582 873 `gcd_id`, celles de la
garde à 90 %), `series_count`, `max_gcd_id`. Le dernier donne la fraîcheur à `gcd:refresh` et l'âge au rappel ; au-delà de son `max_gcd_id`,
les fascicules de `gcd_issues` sont les insertions en direct (#308). Une table **à part**, jamais une colonne de
`gcd_issues` : le staging naît par `CREATE TABLE LIKE` et la bascule la remplacerait. RLS **sans policy** :
le script et le job y accèdent en service role. Amorcée avec le dump du 01/12/2026 (chargé le 06/12).

**`barcode_cache`** — **notre** table, celle qui grossit toute seule : les résolutions obtenues **auprès de la
BnF, de Metron ou de Google Books** (tout ce que GCD n'a pas). `barcode` (UPC ou ISBN), métadonnées normalisées,
source, `resolved_at`, et depuis #357 `published_date` (même format que sur `books`, précisée par la phase
couverture du scan et par le rattrapage).

> **⚠️ Elle est séparée de `gcd_issues`, et ce n'est pas un détail** : si on écrivait les résolutions Metron dans
> la table d'import, **chaque rafraîchissement du dump les effacerait**. Séparées, la table jetable reste jetable
> et notre cache est **définitif**.

Pas de `user_id` sur ces trois tables : **données publiques**. **RLS activée quand même**, avec une politique
**lecture seule pour les utilisateurs authentifiés** et **aucune écriture depuis le client** — seul le serveur
écrit (import et cache).

### Ce qu'on ne stocke pas

**Le score.** Il est **toujours dérivé** des lectures, des achats et du barème. Aucune colonne `points`, aucune
table `scores`. Changer le barème ne demandera **aucune migration** — juste une constante et un redéploiement.

---

## 8. Fiabilité & performance

Ce qui rend cette app fiable n'est pas une optimisation exotique, c'est une poignée de choix structurels :

**Le calcul du score vit en TypeScript** (`lib/scoring/`), pas en SQL, pas en base. La base ne stocke que des
**faits** (lectures, achats, objectifs). Conséquences : testable au **Vitest** (une fonction pure, des cas
d'entrée, des points attendus), modifiable sans migration, et impossible à désynchroniser.

**Combien d'appels réseau pour identifier un bouquin ? Ça dépend du bouquin — et il faut être précis.**

| Ce que je scanne | Résolu où | Appels réseau | Latence |
|---|---|---|---|
| **Comic VO** (fascicule, TPB, omnibus) | **GCD, en base** | **0** | quelques **ms** |
| **BD franco-belge** | **GCD, en base** (par ISBN — 89 314 issues FR indexées) | **0** | quelques **ms** |
| **Manga VF, roman FR, BD absente de GCD** | **BnF** (dépôt légal, 95 %) | **1** | ~300-800 ms |
| **Nouveauté / roman étranger** | Metron ou Google Books, puis cache | **1** | ~300-800 ms |
| **Déjà scanné une fois** (n'importe quoi) | **notre cache** | **0** | quelques **ms** |

**L'essentiel se résout en base, sans réseau** : 559 516 lignes, c'est petit pour Postgres — trois index
(`barcode`, `barcode_prefix`, `isbn`) et la recherche prend quelques millisecondes.

**Quand il y a un appel réseau, il coûte ~300-800 ms** — imperceptible au milieu du geste de scan (on est en
train de cadrer un code-barres) — et il n'a lieu **qu'une seule fois par bouquin** : la résolution part ensuite
dans `barcode_cache`, définitivement.

**Aucune source n'est un point de rupture.** Si la BnF ou Google Books tombent, on descend d'un cran dans la
cascade, jusqu'à la saisie manuelle. Le scan ne peut pas échouer.

**Toute résolution externe est mise en cache.** Un bouquin n'est jamais résolu deux fois. Avec 4-5 utilisateurs,
on parle de quelques dizaines d'appels par mois — tous les quotas sont hors d'atteinte. Depuis l'issue #55,
« jamais résolu deux fois » vaut aussi pour la **saisie manuelle** : rattachée à un code-barres, elle entre
dans `barcode_cache` (`source: "manual"`) et le rescan la restitue sans rien redemander.

**Les secrets ne quittent pas le serveur.** Metron s'authentifie en **HTTP Basic Auth** (pas de clé API : les
identifiants d'un **compte de service** dédié). Ils vivent en variables d'environnement serveur, **jamais
préfixées `NEXT_PUBLIC_`**. Le client n'appelle jamais Metron : il passe par un **Route Handler**
(`/api/lookup/[barcode]`) qui interroge et renvoie un résultat normalisé.

**Le scan ne peut pas échouer.** Chaque étape a une porte de sortie, jusqu'à la saisie manuelle. L'utilisateur
n'est jamais bloqué devant un « livre introuvable ».

**La recherche catalogue (§4.21) attend sa source la plus lente**, et c'est toujours une source externe : la BnF
(1,2 à 2,6 s) et OpenLibrary (1,1 à 2,5 s), sous un délai de 4,5 s chacune. Ce qui est chez nous ne pèse rien à
côté, **à condition d'être borné** — la leçon de la review #391. Les séries GCD (124 950) n'avaient aucun index sur
le nom : un parcours complet par frappe, 33 à 288 ms limité à 10 et 962 ms sans limite (mesuré le 27/12/2026).
- Un index trigramme seul ne suffit pas : il trouve vite (les 2 416 « batman » en 3,5 ms), mais classer TOUT ce
  qu'il trouve recalcule `unaccent` sur chaque ligne. Un mot courant coûtait des secondes : « the » 1 928 ms
  (~20 600 séries), « man » 248 ms, « ... » 475 ms (sans trigramme, l'index entier).
- **Le coût est donc borné par construction** (migration 20261228120300). Les préfixes viennent d'un index B-tree
  ordonné sur la clé (`gcd_series_search_key_prefix_idx`, collation `"C"`), qui s'arrête à 50 lignes. Les
  « contient » viennent du trigramme (`gcd_series_search_key_trgm_idx`), 200 au plus. Seules ces candidates sont
  classées. Trois lettres ou chiffres sont requis.
- Mesuré en prod, chaque appel dans une session neuve (compilation de la fonction comprise) : **8 à 20 ms** pour
  the, man, les, batman, spider-man, asterix, blacksad et les tuniques bleues ; « ... » 4 ms. La requête interne
  seule : 6,5 ms pour asterix.
- Le chargement mensuel recrée les deux index sur son staging (`LIKE … INCLUDING ALL`) et leur rend leur nom
  canonique à la bascule.

**Les index qui comptent** : `readings (user_id, finished_at)` et `purchases (user_id, purchased_at)` — le bilan
mensuel est une requête par mois, sur ces deux tables, et rien d'autre.

**Aucune lecture de liste n'est tronquée** (#377). PostgREST plafonne toute réponse à `max_rows` (1 000)
**sans erreur** : une liste non bornée rend les 1 000 premières lignes, et ni le build ni les tests ne le voient.
Toute lecture de liste passe donc par `fetchAllRows` / `fetchAllRowsOrError` (`lib/supabase/pagination.ts`).
Les pages font 1 000 lignes, sont **triées** (`.order`, sur l'`id` le plus souvent), et un seul aller-retour
suffit sous le seuil. `maxRows` sert aux fenêtres, comme le « Charger plus » du Journal (5 000 lectures au plus :
au-delà, la liste le dit et renvoie aux filtres). La pagination par offset ne voit pas les écritures concurrentes :
une ligne insérée ou supprimée entre deux pages peut décaler la suivante — assumé pour l'affichage, qu'un
rechargement corrige. La purge, elle, pagine **par clé** (`fetchAllRowsByKey`, `id > dernier vu`) et lit la
boîte de finition AVANT les livres : un item terminé crée son livre avant de passer `completed`, donc la
couverture qui change de mains en cours de lecture est vue au moins une fois. C'est le cas :
- des Stats, de la Pile, de la Biblio « Tous », des séries et de la boîte de finition ;
- de la fenêtre et des filtres du Journal ;
- des bilans et coups de cœur du cercle ;
- des scripts qui lisent le référentiel partagé (dont le job horaire `series:gcd-live`) ;
- de la purge mensuelle, où une ligne sautée serait une couverture vivante supprimée.

Le contrat `lib/supabase/unbounded-reads.test.ts` lit le code par l'analyseur de TypeScript. Toute lecture
`.select(` ou toute RPC qui rend une table (déduit des types générés) doit être bornée ou **justifiée, au nombre
exact d'occurrences**. Tout `.range` doit être trié et ne prendre que les bornes de sa page, et aucun `.limit`
littéral ne dépasse le plafond. Un `.from` sans opération dans sa chaîne et une RPC nommée par une variable
comptent comme des lectures à justifier. Que la clé de tri soit **unique**, le contrat ne le sait pas : c'est la
review. Limites assumées : une requête construite en plusieurs instructions n'est vue qu'à sa racine (justifiée
à la main, vérifiée en review), et un compte par clé laisse passer l'échange d'une lecture contre une autre dans
le même fichier — le contrat attrape la dérive ordinaire, pas la malveillance. Enfin, `supabase/config.toml` ne règle que le local : le plafond **de la prod** (1 000,
vérifié le 27/12/2026) est mesuré chaque jour par `lib/supabase/max-rows.integration.test.ts`. Une prod
plafonnée plus bas ferait passer chaque page pour la dernière. Mesuré le 27/12/2026 : 788 livres pour le plus
gros compte, 545 séries et 530 identifiants au référentiel.

**Les longues listes se rendent par fenêtres de 50** (#333, item 5, 29/12/2026) — la Biblio « Tous » et la Pile.
Toutes les lignes arrivent sur l'appareil (les pages ci-dessus) : la recherche (#382), le tri, la roulette (§4.16)
et la sélection groupée (§4.6) travaillent sur la liste entière, sans aller-retour serveur. Seul le **rendu**
s'arrête aux 50 premières lignes, avec « Voir plus (N livres restants) » — le libellé de la loupe : les lignes
sont déjà là, « Charger plus » reste au Journal, qui va les chercher — qui ajoute un pas sans rien charger
(`useListWindow`, `lib/hooks/use-list-window.ts`). Une nouvelle recherche, un nouveau tri ou le filtre du mois
repartent d'un pas. La fiche **ouverte** (édition, fusion — dont celle d'un lien `?livre=`) reste toujours rendue,
sinon un tri ou une frappe démonterait son formulaire. Un livre sélectionné hors de la fenêtre reste sélectionné
(la confirmation annonce le compte). Un lecteur d'écran entend le nouveau compte après « Voir plus », et le focus
reste en bas de la liste quand le dernier lot s'affiche. Pourquoi pas une pagination serveur, comme le Journal :
elle aurait renvoyé la recherche, le tri et la roulette au serveur (une requête par frappe), alors que la
troncature qu'elle devait régler l'est déjà, et que le coût mesuré était le rendu : 11 833 éléments (1,43 Mo de
HTML) pour 788 livres, 764 (92 Ko) avec la fenêtre. Les **props** des 788 livres, elles, voyagent toujours : elles
portent la recherche sur l'appareil. Retirer les champs d'édition de la liste (#333, item 4) est **abandonné** :
depuis #382, la recherche fouille l'auteur et l'éditeur, il n'en resterait que le nombre de pages.

**La frappe ne fait que filtrer** (#333, item 6, 29/12/2026). La Biblio et la Pile **indexent une fois** par liste
(`buildSearchIndex`, #382), **trient l'index** quand l'ordre change (`sortWrappedEntriesBy` : les mêmes enveloppes,
réordonnées, sans renormaliser), et la frappe ne fait plus que filtrer un ordre prêt, sans retrier. Les dates ISO se
comparent par l'ordre des caractères — c'est l'ordre chronologique, sans collation à payer, tant qu'une colonne n'a
qu'un format et qu'un fuseau (dates de parution contraintes en base, horodatages PostgREST en `+00:00`) —, les
titres par la collation de l'app (`compareText`, §4.18). Mesuré sur 788 livres (PC) : un tri par date passait de 5 à
6,6 ms à 0,3 ms, et ne repasse plus à chaque lettre ; changer d'ordre ne renormalise plus (~1,4 ms épargnées) ; le
filtre coûte 0,05 ms. Pas de temporisation à délai fixe : la saisie est **différée** (`useDeferredValue`, comme la
loupe) — le champ répond d'abord, la liste de 50 lignes suit dès que l'appareil a le temps, sans latence imposée sur
un téléphone rapide.

**Le serveur n'est pas le goulot, mesures à l'appui** (#333, décision du 29/12/2026). Sur le plus gros journal
(484 lectures, 788 livres), sous le rôle `authenticated` et la RLS, cache chaud : la page du Journal ~2 ms, une
page profonde ~2,8 ms, le comptage exact ~1,3 ms, les options de filtre ~2 ms, la recherche ~5,7 ms. Les
requêtes du Journal sont bornées par utilisateur (index `readings_user_finished_idx`, `books_user_id_idx`) ; celles
du cercle parcourent encore les bilans matérialisés de tous les comptes, dont le coût suit leur nombre total
(24 aujourd'hui, ~1 200 par an à 100 comptes). La base entière compte 914 lectures, 1 721 livres, 24 bilans de mois
et 3 amitiés. Les chantiers base du lot 3 (colonnes générées et curseur du Journal, RPC d'options, trigramme, RPC du
cercle réécrites, RPC de la carte) sont **clos** : 2 à 6 ms côté base (cache chaud) ne se voient pas derrière un
aller-retour réseau. **Seuil de réouverture** : un journal au-delà de
~5 000 lectures, ou une requête du Journal ou du cercle au-delà de 50 ms côté base, remesurée de la même façon.

**Les images sont compressées côté client** (WebP, ~150 Ko) avant l'upload : pas de photo de 5 Mo qui plombe le
Go gratuit et la bande passante mobile.

**La politique de sécurité du contenu, en observation d'abord** (#216, 31/12/2026). C'est une défense en
profondeur contre l'injection de script, sans vecteur connu aujourd'hui.

- **Où elle se construit.** `lib/security/content-security-policy.ts` construit la politique, et cette
  fonction est pure et testée. `proxy.ts` tire un **nonce neuf à chaque requête** et le pose à la fois sur
  la requête et sur la réponse : Next le pose sur ses propres scripts, le layout racine sur le sien.
- **Le script.** `script-src` n'accepte ni `'unsafe-inline'` ni un hôte tiers : seulement le nonce et
  `'strict-dynamic'`, plus `'wasm-unsafe-eval'` pour le scanner.
- **Les ouvertures assumées.** Les styles gardent `'unsafe-inline'` (les attributs `style=`). Les images
  acceptent `https:`, puisque les couvertures viennent d'hôtes non listés. `connect-src` se limite à l'app,
  Supabase et Sentry.
- **Le prix : toutes les pages sont dynamiques.** Une page prérendue n'aurait pas de nonce ; seules /login et
  la 404 étaient statiques.
- **Un contrat dans ESLint.** Chaque `<script>` des sources porte le nonce, un script ne s'injecte pas par
  `createElement`, et `next/script` se justifie sur place. Le lint tourne désormais en CI : le build de Next 16
  ne le lance plus.
- **Elle est servie en `Content-Security-Policy-Report-Only`.** Elle ne bloque rien.
  - **Un quart** des documents envoie ses violations à Sentry (`CSP_REPORT_SAMPLE_RATE`) : le quota gratuit
    est de 5 000 erreurs par mois.
  - **Les rapports portent l'environnement que le SDK donne aux erreurs** (`vercel-production`,
    `vercel-preview`). Il n'y a aucun rapport hors de Vercel, même avec le DSN de `.env.local`.
  - **À 100 comptes**, une violation systématique coûterait ~6 000 rapports par mois même échantillonnée (8 documents par jour et par compte), au-delà du quota. Il faudra revoir le taux,
    ou donner aux rapports CSP une clé DSN à part, limitée en débit côté Sentry.
  - **Les previews ne font pas foi.** La Vercel Toolbar y injecte un script sans nonce (`vercel.live`) : ce
    bruit est attendu. Seul `vercel-production` compte pour la période muette.
  - **La bascule en mode strict** se fait quand Sentry reste muet pendant un mois d'usage. Elle change
    d'en-tête et ajoute `frame-ancestors 'none'` et `upgrade-insecure-requests`, que le Report-Only ignore.
- **Deux en-têtes sont appliqués dès maintenant**, sans phase d'observation, dans `next.config.ts` :
  - `frame-ancestors 'none'`, l'anti-clickjacking ;
  - la **`Permissions-Policy`**, qui réserve la caméra à l'origine de l'app (le scanner) et ferme le micro, la
    géolocalisation, le paiement, l'USB et la capture d'écran.

**Mobile-first, a11y, pas de valeur magique.** Le barème dans une constante unique. Les composants réutilisables.

---

## 9. Stack

| Couche | Tech |
|---|---|
| Front | Next.js 16 (App Router) + Tailwind 4 |
| Back | Server Actions + Route Handlers |
| Base | PostgreSQL via Supabase |
| Auth | Supabase Auth — **Google OAuth** (⚠️ `redirectTo` sur l'origine réelle, cf. §4.8) |
| Stockage images | Supabase Storage (1 Go gratuit) |
| **Identification d'un scan** | **GCD importé chez nous** — 559 516 lignes, match par code complet, **par préfixe**, ou **par ISBN** |
| **Identification VF** | **BnF** — API SRU, gratuite, sans clé, **dépôt légal** (95 % mesuré) |
| Couvertures VF, romans étrangers | Google Books — **clé obligatoire** (429 sans clé, partout) |
| Enrichissement VO | Metron — **couverture** + `series_type` (Basic Auth, **côté serveur**) |
| Scan | **zxing-wasm** (ZXing C++ en WebAssembly — seul à décoder le supplément 5 chiffres ; le port JS de ZXing a un décodeur d'extensions cassé, mesuré) |
| Hébergement | Vercel |
| Tests | Vitest (logique de scoring) |

**Plan gratuit Supabase** : 500 Mo de base (on en utilise ~75), 1 Go de stockage, **2 projets** (BoxBox +
celui-ci), pause après 7 jours d'inactivité (sans conséquence : l'app est utilisée).

---

## 10. Portabilité & coûts — pouvoir partir quand on veut

**Exigence de premier rang, au même titre qu'une feature** : on doit pouvoir **changer d'hébergeur et de base
sans réécrire l'app**. Le lock-in ne vient jamais de l'outil, il vient de ses **fonctionnalités propriétaires**.

### Interdits (chacun est un clou dans le cercueil)

| Interdit | Pourquoi | Ce qu'on fait à la place |
|---|---|---|
| **Vercel Cron** | Ne tourne que chez Vercel | **Aucun besoin** : le score et le malus se recalculent à la volée pour n'importe quel mois passé. **L'app n'a aucune tâche planifiée.** |
| **Vercel Blob / KV / Edge Config** | Stockage propriétaire | Supabase Storage (S3-compatible) et Postgres |
| Paquets **`@vercel/*`** | Adhérence directe | Rien, ou un équivalent standard |
| **Supabase Edge Functions** | Runtime Deno propriétaire | **Route Handlers Next.js** — ils tournent partout |
| Extensions Postgres exotiques | Bloquent la migration vers un autre Postgres | SQL standard |

### Ce qui garantit la sortie

- **Base** : PostgreSQL **standard**. Un `pg_dump` et on part chez Neon, Railway, ou son propre serveur. Les
  migrations sont des **fichiers SQL bruts** (`supabase/migrations/`), pas des clics dans une console.
- **Supabase est open source et auto-hébergeable** (Docker) — auth, storage et RLS compris. On peut emporter la
  stack entière.
- **Next.js tourne partout où Node tourne** : `next start`, Docker, Coolify sur un VPS, Railway, Fly. Vercel est
  un confort, pas une dépendance.
- **Stockage des couvertures derrière une interface** : Supabase Storage aujourd'hui, S3 / R2 / MinIO demain,
  sans toucher au reste.
- **Export utilisateur** (§4.10) : les données sortent de l'app en un clic.

### Coûts — tout est gratuit, avec un seul astérisque

| Poste | Coût | Plafond |
|---|---|---|
| Supabase | **0 €** | 500 Mo de base (on en utilise ~75), 1 Go de stockage, 2 projets |
| Vercel | **0 €** | Plan Hobby |
| GCD | **0 €** | Dump libre (CC BY-SA) |
| Metron | **0 €** | 20 req/min — hors d'atteinte avec le cache |
| BnF | **0 €** | API SRU publique, sans clé |
| Google Books | **0 €** | 1 000 req/jour **avec clé** (sans clé : 429, partout) |

> **⚠️ L'astérisque : le plan Vercel Hobby interdit l'usage commercial.** Le jour où l'app rapporte un euro, il
> faut passer à **Vercel Pro (20 $/mois)** ou **s'auto-héberger** (VPS + Coolify, ~5 €/mois). À savoir
> **avant** de monétiser, pas après. Rien dans le code n'empêchera cette bascule — c'est tout l'objet de cette
> section.

## 11. TBD

- **Bonus objectif** : all-or-nothing (+3 si toutes les cibles sont atteintes) — à retester à l'usage,
  l'alternative étant +3 par catégorie remplie.
- **Frontière comics / omnibus** pour la VF : le seuil de pages est arbitraire, à caler sur de vrais bouquins.
- **Fonctionnement hors ligne** : jusqu'où ? Enregistrer une lecture sans réseau et synchroniser ensuite serait
  confortable (métro, librairie) mais demande une file d'attente locale. À trancher quand le scan tournera.
- **L'affichage des stats** (graphes, mise en page, quoi met-on en avant) : à décider **en voyant les premières
  vraies données**, pas avant. Ça ne coûte rien de changer, puisque tout est **dérivé**.
  ⚠️ En revanche **ce que la base capte n'est pas rattrapable** : une donnée non enregistrée est perdue pour
  toujours. Revue faite — volume, pages, rythme, PAL, éditeurs, séries, abandons et reprises sont tous couverts
  par le schéma. **Refaire cette vérification avant d'ajouter une stat.**

## 12. Backlog — gardé en tête, pas construit

- **Import rétroactif** : ressaisir les lectures des mois déjà passés à l'antenne pour avoir des courbes
  historiques. Écarté au lancement (on démarre à zéro), mais le modèle de données **doit rester compatible** :
  dates de lecture toujours libres, jamais figées à la date de saisie. **Le geste « déjà lu » (#101) en livre
  le socle** (une lecture rétroactive datée crédite son mois passé) ; seul l'outillage de ressaisie **en
  masse** reste ici.
- **« Je possède » et « j'ai déjà lu »** — **livrés le 20/07/2026**, voir **§4.13**. Le **lot C** aussi : le
  mode **rafale** (scan d'étagère qui ne s'arrête jamais), la **boîte de finition** persistante (`scan_inbox`)
  pour les scans à compléter, et la **correction de catégorie inline** dans la liste de session. Le neuvième
  et dernier cas de la rafale — le **livre sans code-barres photographié dans la boucle** (#108) — a suivi le
  même jour. Les 9 cas de la rafale sont analysés dans l'issue #101.
- **Recherche + envies — proto de référence unifié : `docs/protos/proto-search-wishlist.html`** (27/12/2026). Il
  déroule tout le parcours avec les arbitrages ci-dessous intégrés : la loupe et son index en mémoire, le catalogue
  (BnF, OpenLibrary, GCD à la frappe ; Google Books au tap), la fiche résultat et ses cinq gestes, la liste d'envies
  et ses origines, le compteur « J'ai résisté », « ♡ sur ta liste » au scan, les envies dans une fiche série et
  « Je le veux » sur une sortie. Les maquettes d'origine (ci-dessous) restent comme historique, avec un bandeau.
- **Wishlist et favoris** : scanner en librairie un bouquin qu'on ne prend pas (wishlist), marquer ses coups de
  cœur (favoris). **L'architecture les accueille déjà** — ce sera un bouton de plus sur la feuille du scan et une
  table par action. Et la wishlist nourrit la santé de la PAL : *ce que je convoite* vs *ce que j'achète* vs *ce
  que je lis*, c'est le récit complet de l'émission. Maquettes : `docs/protos/proto-resist-price.html` (« J'ai
  résisté »), `proto-releases-push.html` (« Je le veux » sur une sortie), `proto-onboarding-import-offline.html`
  (import Goodreads) — supersédées par `proto-search-wishlist.html`. **Arbitré par Prem le 27/12/2026** (review #374) :
  - **Une envie est une fiche livre.** `wishlist_items.book_id` (NOT NULL) pointe sur une fiche `books` créée par
    `findOrCreateBook`, jamais une envie sans fiche. `origin` ∈ `scan | title_search | manual | release | import`.
    « Je le veux » sur un tome à paraître crée une fiche série + numéro sans ISBN (`books.isbn` est nullable),
    `origin = release`. Un tome non paru ne s'achète pas : l'envie est sur la **liste** dès le tap, mais n'entre
    dans le **compteur** « J'ai résisté » qu'à partir de sa date de sortie.
  - **Une envie importée prend la date de l'import**, pas la « Date Added » de Goodreads, avec `origin = import`.
    Les envies importées sont exclues du **compteur** « J'ai résisté » (elles restent sur la liste) : ni « J'ai
    résisté à 85 livres » le mois de l'import, ni résistance rétroactive dans un mois clos.
  - **Tranché par Prem le 27/12/2026 — une envie s'affiche, ni comptée ni manquante** (I7). Dans la recherche
    globale, une envie s'affiche « ♡ Envie ». Au scan d'un livre déjà en envie : « ♡ sur ta liste ». Une envie ne
    compte **jamais** dans le seuil d'une série (2 livres, §4.17) et ne déclenche **jamais** « il te manque le
    T.2 ». Vérifié dans le code : le seuil de `deriveSeriesProgress` ne compte que lus + pile (une envie y serait
    en état `"other"`), mais `isVisible` est aussi vrai dès qu'un fait partagé ou un plancher existe — une série
    dont on n'a qu'une envie apparaîtrait alors. Il faudra l'en exclure explicitement, et donner à la grille un
    état « ♡ Envie ».
  - **Point ouvert — le doublon au scan** (review #376, S1). `findOrCreateBook` (`lib/books/actions.ts`) ne
    déduplique que par `barcode_raw` ; la recherche « déjà dans ta biblio » du scan (`lib/books/library-lookup.ts`)
    regarde `barcode_raw` ou `isbn`. Une envie **avec** ISBN (recherche par titre, sortie annoncée avec ISBN) est
    donc retrouvée au scan ; une envie **sans** code (saisie, sortie sans ISBN) ne l'est pas, et le scan crée une
    seconde fiche. À prévoir : un rapprochement série + numéro (ou titre + auteur) au scan, qui **propose** la
    fusion par `merge_books` (§4.12), jamais en silence. **Découpé en lot 3 bis le 27/12/2026 (#393), livré** :
    voir §4.22, « Le rapprochement au scan ».
  - **Point ouvert — le mois de rattachement d'une envie de sortie** dans le compteur « J'ai résisté » (review
    #376, S2) : le compteur ne la compte qu'à partir de sa date de sortie, mais dans quel mois exactement (celui de
    la sortie, ou chaque mois où elle reste non achetée) — à préciser.
  - **Point ouvert — le calendrier** (review #376, I3) : « Je le veux » attend la table `wishlist_items` ; d'ici
    là, les sorties n'auraient que « 🔔 Me prévenir ». Ordre de livraison à confirmer.
- **Recherche par titre et auteur** (`docs/protos/proto-catalog-search.html`, supersédée par
  `proto-search-wishlist.html`) : trouver un livre entendu dans un podcast, sans code-barres. **Arbitré par Prem le
  27/12/2026** (review #374) : **Google Books au tap seulement.** BnF, OpenLibrary et GCD local répondent à la
  frappe ; Google Books n'est jamais interrogé à la frappe, seulement au tap « Chercher plus loin ». **Deux compteurs
  distincts** (review #376, I1) : un **sous-plafond global** de 100 appels par jour pour toute l'app, pris sur les
  900 de `google_books_daily` (nouveau kind de `consume_global_quota`, à créer), et un quota **par compte**
  `catalog_search` (nouveau kind de `consume_action_quota`, à créer) qui borne les recherches externes de chaque
  personne. La règle vaut aussi pour la porte du scan (`proto-resist-price.html`). OpenLibrary y sert de source de
  recherche : l'écart du §13 visait l'identification au scan (lecture reportée au §13 et au §5.2), et elle est
  branchée depuis le 19/07/2026 pour les couvertures puis les « autres éditions » par titre (§5.4).
  - **Tranché par Prem le 27/12/2026 — « ta bibliothèque » dans la recherche = l'index EN MÉMOIRE de la loupe**
    (`proto-search-scan-context.html`) : multi-champs (titre, série, auteur, éditeur, codes-barres/ISBN), et le
    **même prédicat partagé** partout où l'on cherche dans ses propres livres. Pas de requête serveur, pas de
    full-text SQL. **Lot 1 livré le 27/12/2026 (#382), voir §4.20** : le prédicat est élargi, et la loupe
    `/recherche` est en place. Le Journal, paginé, filtre côté SQL (`journal_entries.search_text`, titre + série) :
    il reste hors de cette règle tant qu'il n'a pas d'index en mémoire. **Le catalogue (lot 2, #383) est spécifié
    au §4.21** : son moteur et ses routes d'abord, puis l'écran et les portes. Les envies (lot 3, #384) sont
    spécifiées au §4.22.
- **Mode multi** (P2) : la comparaison mensuelle est **spécifiée en §4.14** (amis, 15/08/2026) ; reste ici
  le « meilleur paliste du mois » (+5), qui touche au barème et exige un cercle de référence officiel.
- **Notifications** : rappel de fin de mois, objectif presque atteint — et les demandes d'ami (§4.14) s'y
  brancheront le jour venu (v1 : pastille seulement).
- **Instance Metron auto-hébergée** : leur code est en GPL, leurs données en CC BY-SA — une option si le volume
  d'appels dépassait un jour leur usage « personnel normal ». Peu probable : GCD fait déjà l'identification, et
  Metron ne sert qu'aux couvertures.

## 13. Idées écartées — et pourquoi

> À lire avant de reproposer quoi que ce soit d'ici. Une idée écartée avec son motif vaut mieux qu'une idée
> qu'on redécouvre tous les six mois.

**Open Library comme troisième source.** Google Books couvre déjà la VF (BD, manga, roman). Ajouter un
fournisseur, c'est une implémentation, un cas d'erreur et un test de plus **pour un gain marginal**. **Écartée** —
à rebrancher (en une heure, l'interface de providers est là pour ça) **si et seulement si** Google Books s'avère
trouer sur la BD franco-belge. On ne construit pas contre un problème hypothétique. **Portée** (précisée le
27/12/2026, review #376) : cet écart visait l'**identification au scan** (la cascade de §5.2). La recherche par
titre (§12, `proto-search-wishlist.html`) interroge OpenLibrary à la frappe, et les couvertures et « autres
éditions » l'utilisent déjà (§5.4) : ce n'est pas une remise en cause de cet écart.

**La « hype » déclarée au scan** *(pour rendre les surprises calculables — cf. §4.4)*. L'idée : noter de 1 à 3 ce
qu'on attend d'un bouquin au moment du scan ; à la fin, `note − attente` donnerait automatiquement la bonne
surprise et la déception du mois. **Écartée**, pour trois raisons :

1. **Ça met de la friction au pire endroit.** Le scan est le geste qu'on répète des centaines de fois, et sa
   fluidité conditionne **toutes** les stats. Le charger pour alimenter une feature utilisée **trois fois par
   mois**, c'est le mauvais échange.
2. **Ça résout un problème inexistant.** Choisir trois distinctions en fin de mois prend trente secondes — et on
   les connaît déjà sans qu'un algorithme nous les souffle.
3. **La donnée serait mauvaise.** Au moment du scan, on ne sait souvent pas ce qu'on attend d'un livre. Une hype
   déclarée à l'arrache produirait des « bonnes surprises » calculées sur du bruit : **un chiffre, pas une
   vérité**.
