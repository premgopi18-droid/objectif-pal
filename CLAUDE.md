@AGENTS.md

# Objectif PAL — contexte projet

> Lis `docs/product-specs.md` avant toute chose : c'est la source de vérité du produit.

## Règle de maintenance

Toute décision prise en conversation (règle produit, choix technique, TBD tranché) est reportée dans
`docs/product-specs.md`. Ce fichier-ci ne bouge que si la stack, le statut ou la structure du projet changent.

## Ce que c'est

PWA mobile-first adossée à l'émission **Objectif PAL** (Prem & Léna), sur la réduction de la PAL (pile à lire).

**Objectif principal : répertorier mes lectures et en tirer des statistiques**, assez propres pour être données
à Léna à l'antenne. Le jeu (barème, objectifs mensuels, compétition) vient après.

Solo au lancement, modèle de données multi-utilisateur dès le départ.

- UI en français. Code en anglais.

## Statut

> **L'app tourne en prod (https://objectif-pal.vercel.app, Vercel lié au repo GitHub) et remplit sa promesse
> de base : scan caméra (zxing-wasm) → « je commence / j'achète » → journal (terminer/abandonner/reprendre,
> note + avis) → bilan mensuel au barème copiable pour l'antenne, vue PAL (§4.6) avec annulation d'achat.
> Base Supabase complète (schéma §7 + 559 516 lignes GCD indexées), 4 connexions externes vérifiées, frontière
> base typée, moteur de scoring testé, export JSON/CSV. **Le P0 est fait**, et un audit complet (issue #20,
> PRs #21→#27) a durci fiabilité, sécurité, perf et cohérence (85 → 155 tests, migration d'intégrité + index perf).
> Les **stats essentielles** §4.5 sont livrées (moteur `lib/stats/` + vue `/stats` avec courbe de PAL,
> PRs #37/#38) et le **P1 jeu** aussi : objectifs mensuels §4.11 (cibles, jauges, bonus +3) et distinctions
> §4.4 (dans le bilan et le texte copiable) — 155 → 198 tests. Le carnet avance : scan-bibliothèque (#10),
> finitions UX scan (#35), filtres du journal (#34), tech-debt #32 (lots A+B), replis couvertures
> OpenLibrary/Inventaire (#44) et **photo de couverture (#33 — le filet ultime, bucket Storage public)**
> livrés. **La vague du 19/07/2026 après-midi (#52→#61)** : la chaîne couverture passe à **5 crans**
> (BnF Couvertures + epagine, specs §5.4) avec **réparation automatique** du cache et des liens morts
> (self-healing, garde SSRF), la **saisie manuelle** pré-remplit la couverture, explique le « image oui,
> infos non » et **alimente `barcode_cache` (source manual)**, le marqueur GCD `#[nn]` est éradiqué, et le
> **scanner ressuscité** (#60 : le WASM était derrière le mur d'auth → cache SW empoisonné ; post-mortem
> complet dans l'issue, contrat de test anti-régression + test d'intégration prod) — 198 → 240 tests.
> La **vue Bibliothèque #49 est livrée** (PR #63). **La refonte UX/UI #64 est livrée** (19/07/2026,
> PRs #75/#77/#79/#81/#82/#83/#85, specs `docs/design-specs.md`) : identité « nuit du plateau » (tokens +
> dégradé signature, thème sombre unique), **nav 5 onglets avec scan central** (la PAL est un segment de la
> Biblio, les Stats un segment du Bilan ; `/pal` et `/stats` redirigent), famille de composants
> `components/ui/`, dérivation partagée de la santé de la PAL (`lib/pal/health.ts`), et micro-interactions
> (confettis au « Terminé ✓ », `prefers-reduced-motion`) — 240 → 268 tests.
> **La possession est livrée le 20/07/2026** (#101 lots A et B, PRs #103/#104, specs §4.13) : l'app connaît
> enfin **l'étagère d'avant** — « je possède » (sans malus), « j'ai déjà lu » (lecture passée, date
> facultative) et « je ne le possède plus » (don, revente, les points restant au bilan). Le principe qui
> structure tout : **l'appartenance à la pile se dérive sans date, seuls les mouvements datés alimentent les
> flux** — scanner 80 livres n'affiche aucun pic. Table `ownerships`, `finished_at`/`started_at` nullables,
> et la règle de pile désormais partagée par les **trois** surfaces (Pile, Stats, Biblio) — 268 → 399 tests.
> Le **lot C** suit le même jour : **scan d'étagère en rafale** — la chaîne ne s'arrête jamais (capture
> découplée de la résolution), **boîte de finition** persistante (`scan_inbox`) où atterrit tout ce qui
> demande de l'attention, et **correction de catégorie inline** avec marqueur sur les devinettes VF —
> 399 → 416 tests. **#100 est livré le même jour** (specs §4.12) : **édition de fiche** en formulaire complet
> — indispensable aux livres saisis à la main, qui n'ont pas de code-barres à rescanner — et **fusion de
> doublons** en une transaction SQL (`merge_books`), qui refuse deux codes-barres différents et transfère le
> code au livre conservé quand il n'en a pas — 416 → 436 tests. **#108 est livré le même jour** (specs §4.13) :
> le **livre sans code-barres photographié dans la boucle** de rafale — le neuvième et dernier cas de
> l'étagère. Passer à la photo **démonte** le scanner (deux flux caméra ne cohabitent pas) et en revenir le
> **remonte** (caméra fraîche, reprise « toute seule ») ; la couverture part dans la boîte de finition avec
> l'intention de la session, indexée `{user_id}/inbox-{uuid}.webp` — 436 → 440 tests. **La soirée du
> 20/07/2026 clarifie la possession (#113, #114, #117)** : l'**emprunt** existe enfin (« Lu — emprunt » en
> rafale, 3ᵉ valeur de `scan_intent` ; depuis #165, la feuille du scan à l'unité propose les MÊMES gestes que
> la rafale — « Possédé, déjà lu » et « Lu — emprunt » côte à côte, plus de case « c'était un emprunt » —
> `components/scan/sheet-intents.ts`), la Biblio n'a plus qu'**UN geste de sortie** (« Retirer de ma bibliothèque »
> = ne plus posséder, lectures et points TOUJOURS conservés ; le livre-erreur sans trace disparaît proprement,
> les cédés sortent de la liste — l'ancien bouton « Retirer » destructeur est supprimé, specs §4.12), et le
> **rachat rouvre la possession close** (#117, bug débusqué en review : les 3 portes d'acquisition rouvrent
> `disposed_at`, avec filet pur dans `derivePileStatus`) — 440 → 445 tests. **#87 est livré le 13/08/2026** :
> le logo HD de l'émission (reçu de Léna, fond blanc 1280×720) alimente `scripts/gen-brand.mjs` refondu —
> détourage par remplissage depuis les bords (les lettres blanches d'« OBJECTIF » interdisent la suppression
> globale du blanc), séparation emblème/titre par composantes connexes (le rayon bleu est soudé au « O » :
> coupe chirurgicale dans le noir fusionné, appliquée à l'emblème seul), anti-halo + décontamination des
> bords, icônes en PNG palette (÷5 sur le poids) — icônes, maskable, favicon et splash enfin **nets**.
> Restent : #32 lot C (différé volontaire) et l'idée produit #97 (passerelle League of Comic Geeks).
> **Le 14/08/2026, décision d'ouvrir à 30-40 utilisateurs (plafond ~100, à coût nul)** : audit complet en
> 4 passes (base/RLS, accès données, chaîne externe, auth/exploitation), plan « Objectif 100 » (epic #182),
> et **la Phase 0 livrée le jour même** (PRs #183→#188, 445 → 521 tests) : inscription sur **allowlist**
> (`allowed_emails` + plafond dans le trigger), RPC de quota durcie (`consume_action_quota(kind)`, seuils en
> SQL), **quotas globaux** Google Books (900/j) et Metron (15/min) avec panne ≠ absence
> (`ProviderUnavailableError`), **cache négatif** (`barcode_misses` TTL 7 j, `cover_checked_at` TTL 30 j —
> un introuvable ne repaie plus la cascade), réparation de couvertures **métrée** (5/min + tampon persistant
> 7 j + file client à 2), **troncature PostgREST éradiquée** (`fetchAllRows` sur export et `reading_events`),
> cache partagé assaini (couvertures d'hôtes connus seuls, `created_by`, bornes 1 000 car.), et
> **observabilité** : Sentry (erreurs seulement, DSN à poser) + CI GitHub Actions (tests+build par PR,
> contrat #60 quotidien contre la prod).**
> **Le 31/08/2026, la vague des gestes groupés (#256/#257/#258, PRs #259/#260/#261, maquette
> `docs/protos/proto-bulk-actions.html`, 603 → 610 tests)** : **sélection multiple de la PAL** (« Marquer
> comme lus » à date commune ou en lecture passée 0 point — plan pur `lib/books/bulk-read-plan.ts` —, « Je ne
> le possède plus » groupé confirmé, « on continue et on rapporte »), **écart groupé de la boîte de finition**
> (un UPDATE `in(ids)`, compte honnête), et **alignement de catégorie par série** depuis l'édition de fiche
> (compte serveur, toast au compte réel de l'UPDATE ; mois clos resynchronisés tout seuls — le trigger
> `books_bump_fact_version` couvre `category`). Specs §4.6, §4.12 et §4.13 à jour.
> **Les 1-2/09/2026, la carte de partage en image (§4.15, #263, PR #264, 610 → 622 tests)** — le bilan
> mensuel en **carte 1024×1536** stylée pour l'antenne : « Partager mon bilan » ouvre une feuille
> **Texte / Image**, 10 thèmes (fonds générés par Prem, calibrés **au pixel** dans le labo
> `docs/protos/proto-share-cards.html` : mode iso + différence d'images, planches-spécimens pour les
> polices, masques photo en ellipse au bord intérieur des cadres, galerie validée avec Léna).
> `lib/share/` : coordonnées typées + dérivation pure testée + **moteur canvas client** (parité CSS
> explicite, rendu sur l'appareil, rien ne part sur un serveur), partage natif de fichier + repli
> téléchargement, 23 woff2 **auto-hébergés** (RGPD) et fonds WebP sous `public/share/`. Le petit
> spectateur du Profil est aussi de cette vague (#252, PR #253) : « 👀 Voir mon profil comme mon
> cercle » — les RPC servent « amis ou soi-même », parité prouvée en CI. La version « classique »
> de la carte (distinctions en couvertures) reste remisée (§4.15).
> **Les 12-13/09/2026, « choisir sa couverture » (epic #274, PRs #280→#284, 622 → 731 tests)** — décision
> structurante : **l'app est non commerciale** (§5.4). Toute couverture se change (photo, galerie, candidates),
> verrou `books.cover_chosen_at` respecté par la réparation, le rescan, le rapatriement et la fusion ; UNE feuille
> autonome `components/covers/cover-chooser-sheet.tsx` (Biblio, Journal — les emprunts lus n'ont pas de fiche
> en Biblio —, fin de scan). **Le sélecteur** interroge toutes les sources en parallèle à la demande
> (`lib/covers/candidates.ts`, quota `cover_candidates`) ; **Metron a les variantes dans le détail** (le filtre
> `?upc=` ne voit que la cover A) : le scan pose enfin la bonne variante. **Autres éditions** par titre chez
> OpenLibrary (proposées, jamais imposées ; Inventaire à mesurer). **Pool partagé** (`cover_contributions`,
> copie serveur dans `covers/shared/`, pseudo réservé au cercle, isolation prouvée en CI). **Comic Vine**
> débranchable, jamais rapatrié, livré clé absente (`COMIC_VINE_API_KEY`).
> **Les 13-14/09/2026, le suivi de séries (epic #289, PRs #294→#297, 731 → 833 tests, specs §4.17)** — décision
> structurante : **le partage entre membres est un objectif**, donc un **référentiel de séries PARTAGÉ** entre
> comptes (`series`, `series_external_ids` — plusieurs identifiants par série, la BnF en donne un par ÉDITION —,
> `series_events` en ajout seul, `books.series_id`), écrit par RPC `security definer` seulement, cloisonnement
> prouvé en CI. **Lot 0** : le provider BnF lit l'UNIMARC (zone 461 : série, tome, identifiant — 7 → 40 séries
> captées sur 80 ISBN mesurés), parseur de tomes `lib/resolution/volume-number.ts`, rattrapage
> `series:backfill-bnf`. **Lot A** : le modèle + `lib/series/derive-series.ts` (lus · dans la pile · total
> déclaré par un humain, tome suivant, cinq états, seuil 2 livres), `series:link-backfill`. **Lot B** : segment
> « Séries » de la Biblio, fiche, déclarer / numéroter / fusionner, combobox de série. **Lot C** : « Mes séries »
> dans les Stats (le catalogue GCD de #30 lot B est RETIRÉ, §4.5 en historique) et le mode « on continue une
> série » de la roulette. GCD n'est plus qu'un indice vivant (max numéro, jamais stocké). ⚠️ Les deux runs
> `--apply` (rattrapage BnF puis rattachement du parc) se lancent à la main, dans cet ordre.
> **Le 27/12/2026, la rétrospective de l'année (epic #369, lot A #370, specs §4.19)** : `/bilan/annee/2026`, une
> story plein écran au tap (calque au-dessus de la nav), calculée à la volée par `deriveYearReview` (pure — la
> pile, le score et le rythme viennent des moteurs existants, filtrés par année ; jamais de « PAL au 1ᵉʳ
> janvier », les non-datés comptés à part), « Tes débuts » sous les seuils, annonce de décembre, bannière de
> janvier et « Mes années » dans les Stats. `lib/locale.ts` naît avec elle (collation, nombres, pluriel).
> **Le lot B (#371) commence par le texte (28/12/2026)** : « Partager mon année » au récap ouvre la feuille Texte / Image
> du bilan, devenue commune (`ShareSheetDialog`, `useShareText`), et `yearReviewToText` écrit le texte d'antenne.
> **La carte image suit le 29/12 (PR 2, §4.19 décision 13)** : 3 thèmes (Néon, Manga, Grimoire) dont les fonds sont
> **dessinés en code, sans texte** (`npm run share:year-backgrounds`) depuis UNE grille (`YEAR_SHARE_LAYOUT`) qui
> place aussi le texte ; le composeur devient générique (`ThemedCardComposer` + `CardKind`).
> **Le lot C (#372, §4.19 décision 14) livre le palmarès du cercle** : il remplace le cumul de l'année écoulée en
> janvier-février et devient l'écran « cercle » de la story. `deriveYearPalmares` (pur, côté serveur, aucune RPC
> nouvelle) : l'ami 🔒 hors classement, jamais sur onze mois ; lectures, catégorie reine (`topCategoryOf` partagé),
> « depuis oct. » ; « Révéler mon décembre » ouvre `/bilan?mois=2026-12`.
> **Le lot D (#373, §4.19 décision 15) livre l'œuvre de l'année** : élue parmi les coups de cœur de l'année sur
> l'écran des distinctions (`yearly_picks`, une par année, optimiste) — pour l'app seulement : ni texte d'antenne,
> ni carte, ni cercle. Au passage, « Retirer » une distinction du mois remarche (policy DELETE manquante).
> **Ton année en direct (#368, §4.7)** : sous le score du mois en cours, pour moi seul, « Ton année 2027 : +14 pts
> — dont +4 pts ce mois-ci, provisoires » (`computeYearToDate`, la somme des bilans du moteur, jamais partagée).
> **Le 27/12/2026 aussi, la loupe (epic #381, lot 1 #382, specs §4.20)** : `/recherche` cherche dans TOUS ses
> livres sur l'appareil (index normalisé une fois, aucune requête par frappe), états par les règles partagées ; le
> prédicat commun (`OWN_BOOK_SEARCH_FIELDS`) fouille désormais auteur, éditeur et codes dans la Biblio, la Pile et les séries.
> **Le lot 2 (#383, specs §4.21, PRs #391 + B) y ajoute le catalogue** — trouver un livre SANS code-barres : cache
> partagé, séries GCD (index bornés), BnF et OpenLibrary à la frappe, Google Books au tap sous sous-plafond ; le
> parcours du scan est extrait en hook partagé (`components/scan/use-book-flow.ts`) et le Scanner y mène par
> « Pas de code-barres ? Cherche-le ». **Le lot 3 (#384, specs §4.22, PRs #394 + B) livre les envies** :
> `wishlist_items` (une envie = une fiche, une seule ouverte par livre, close `purchased | owned | dropped`), « ♡ Envie »
> dans la feuille, le segment « Envies » de la Biblio. Acheter ou posséder clôt l'envie, et défaire l'acquisition la
> rend. Dans les séries et la loupe, l'envie s'affiche sans compter ni manquer (une série d'envies seules est
> invisible). « J'ai résisté » au Bilan est hors barème : repéré dans le mois et pas acheté ce mois-là.
> **Le lot 3 bis (#393) rapproche au scan une envie SANS code** : sur un scan résolu, une décision pure
> (série + tome, ou titre + auteurs) propose « ♡ C'est l'envie que tu avais notée ? » — « oui » donne le code à la
> fiche de l'envie (règle de `merge_books`), le geste la retrouve et clôt l'envie ; jamais de fusion silencieuse.
> Et « Repéré le » est borné au mois courant.
> **Et la règle de l'étagère (#378, specs §4.13)** : un livre déclaré « je possède » sans date puis lu STRICTEMENT
> après sa déclaration (`ownerships.declared_at`) est une sortie de pile datée — entrée au stock, jamais un flux ;
> appartenance du jour inchangée (matrice de 192 cas), barème intact, `shelfRead` retiré de la rétrospective.
> Et le jour même (#389) : acquis (déclaré, acheté), commencé et fini dans la journée (`started_at` = `finished_at`)
> = passé par la pile, sortie datée ; toute autre fin du jour = « déjà lu ». Adaptateur unique `readingFactOf`.

## Stack

| Couche | Tech |
|---|---|
| Front | Next.js 16 (App Router) + Tailwind 4 |
| Back | Server Actions + Route Handlers |
| Base | PostgreSQL via Supabase |
| Auth | Supabase Auth — **Google OAuth** (⚠️ `redirectTo` construit sur l'origine réelle, pas une constante) |
| **Identification d'un scan** | **GCD (Grand Comics Database), importé chez nous** — 584 222 lignes (dump du 01/12/2026) : comics VO **et BD franco-belge**. Match par code-barres, par préfixe, ou par ISBN |
| **Identification VF** | **BnF** (API SRU, gratuite, sans clé) — dépôt légal : BD, manga VF, romans. 95 % mesuré |
| Couvertures ISBN | **Google Books** (clé obligatoire — 429 systématique sans clé) → **OpenLibrary** → **Inventaire.io** → **BnF Couvertures** (API officielle, 500 = absente) → **epagine** (CDN libraires, hotlink assumé en dernier cran) — replis du 19/07/2026 |
| Enrichissement VO | Metron — **couverture** + `series_type` (Basic Auth, **côté serveur**) |
| Scan | **zxing-wasm** (ZXing C++ en WASM — le port JS de ZXing ne décode pas les suppléments, mesuré) |
| Hébergement | Vercel |
| Tests | Vitest (logique de scoring) |

**Attribution obligatoire** : données GCD et Metron en CC BY-SA 4.0 → l'app doit créditer les deux bases.

## Les données GCD

- Dump source : `current.zip` de comics.org/download (une base SQLite `AAAA-MM-JJ.db`, 7,4 Go décompressée,
  régénérée tous les 15 jours), **téléchargé à la main** dans le navigateur (Cloudflare : on ne le contourne
  pas). **Rechargement trimestriel en une commande** : `npm run gcd:refresh` (#360 — fraîcheur, « rien ne se
  perd », chargement, trace dans `gcd_imports`, nettoyage ; un job mensuel rappelle au-delà de 90 jours).
  Entre deux, l'**API REST publique de comics.org** (anonyme,
  ~20 appels par heure glissante mesurés) relit **toutes les heures** 10 séries ou fascicules reliés au référentiel
  (`series:gcd-live`, #308) — fin, dernier numéro, fascicules nouveaux avec ISBN et code-barres.
- `scripts/gcd-export.mjs` → `data/gcd_issues.csv` (584 222 lignes) + `data/gcd_series.csv` (124 950 séries).
  **`data/` est gitignoré** : les CSV se régénèrent depuis le dump en ~3 min.
- `scripts/gcd-inspect.mjs` et `scripts/gcd-barcodes.mjs` : les parseurs en flux qui ont produit les mesures
  citées dans les specs. À rejouer à chaque nouveau dump.

Le **calcul du score vit en TypeScript** (`lib/scoring/`), pas en SQL : la base ne stocke que des faits
(lectures, achats, objectifs), le score est dérivé. Testable, modifiable sans migration.

## Les types de la base

`lib/supabase/database.types.ts` est **généré** depuis le schéma de prod et typé sur les trois clients :
une colonne renommée casse le build, pas la prod. **Après chaque migration appliquée : `npm run db:types`**
— sinon les types mentent en silence. Le fichier ne s'édite jamais à la main (la régénération l'écrase).

## Conventions

- **Nommage** : tout en anglais, pas d'abréviations (`pageCount` pas `pc`). camelCase pour les
  fonctions/variables, PascalCase pour les types, SCREAMING_SNAKE_CASE pour les constantes de config,
  kebab-case pour les fichiers.
- **Commentaires** : en français, c'est très bien.
- **Pas de valeur magique** : le barème vit dans une constante unique, jamais recopié en dur.
- Mobile-first, a11y, composants réutilisables.
- **Prêt pour l'i18n (specs §4.18)** : aucune logique linguistique **nouvelle** dans le code — pas de
  `n > 1 ? "s" : ""`, pas de `pt`/`pts` ni de virgule décimale à la main, pas de `localeCompare`/`toLocale*` :
  tout passe par `lib/locale.ts` — collation (`compareText`, `compareNames`), casse (`toUpperText`,
  `toLowerText`), nombres (`formatNumber`), pluriel (`pluralize`, `pluralNoun`, et `pluralSelect` pour une phrase
  entière), rangs (`formatRank`) ; une date ISO se compare par `compareIsoDates` (`lib/dates.ts`) ; les points
  passent par `formatPoints` / `formatPointsLabel` / `pointsUnit` (`lib/scoring/report-text.ts`). **ESLint
  refuse** `localeCompare`, `toLocale*`, `Intl.*`, un `lang` littéral et un `? "s" : ""` hors de `lib/locale.ts`
  (#329, PR 1 et 2). Les dates à l'écran : `formatDate`, `formatMonth`, `formatMonthName`, `formatShortMonth`
  (`lib/locale.ts`). Les libellés d'un domaine vivent dans son fichier de copy (`lib/series/copy.ts`,
  `lib/books/categories.ts`, `lib/goals/copy.ts`). **Toute nouvelle RPC lève une clé** (`UX: series_name_invalid`)
  et ajoute sa phrase à `SQL_USER_MESSAGES` (`lib/supabase/user-facing-sql-error.ts`) dans le même commit — une clé
  absente s'afficherait en message générique ; on ne migre pas les phrases existantes en passant. Le lot 0 #329
  est complet (30/12/2026). Les URL et clés de query en français sont **gelées** (identifiants opaques).

## Git

GitHub Flow : `main` toujours déployable, une branche par feature (`feat/<nom-court>`), PR pour merger.
Si une PR contient une migration `supabase/migrations/` → l'appliquer sur Supabase avant le merge.

## Prochaines étapes

1. **Ouverture (epic #182)** — **Phases 1 ET 2-couvertures livrées le 15/08/2026** (PRs #190→#212) :
   backups hebdo chiffrés validés jusqu'à la restauration, région `cdg1` co-localisée, politesse de la
   chaîne externe (UA identifiant, budget 7 s, rafale en file), SW auto-réparant (garde #60 au précache,
   v5), finitions base + **certification zéro dérive** (91 objets), refresh GCD en staging+bascule (~ms
   d'indisponibilité), **cloisonnement RLS prouvé chaque jour en CI** (2 comptes de test), catalogue GCD
   caché 24 h, **suppression de compte RGPD** (cascade exercée sur compte jetable) + purge mensuelle
   versionnée, **couvertures rapatriées** (#208 : 610 internes / 0 hotlink, quotidien + cacheControl 1 an),
   **Sentry armé et vérifié** (projet EU `objectif-pal`), **ouverture plafonnée** (#211 : tout compte
   Google entre, jauge 100 — l'URL peut être annoncée à l'antenne), et **#32 lot C livré** (#212 :
   journal paginé 50/page, filtres côté requête, ordre #146 contractualisé dans la vue `journal_entries`).
2. **Amis v1 (§4.14) est presque complet le 15/08/2026** — spécifié, complété au tour de spec, puis
   **lots A et B livrés le jour même**. **Lot A (#226/#227)** : pseudo unique + porte du cercle (les
   défauts Google/email ne sont jamais cherchables), `friendships` en paire canonique (demande croisée =
   acceptation), recherche par préfixe bornée sous quota, section Cercle au Profil, pastille, export.
   **Lot B (#229)** : les bilans comparés — `get_circle_monthly_reports`/`get_circle_monthly_picks`
   (`security definer`, amis acceptés, jamais une lecture brute — **cloisonnement prouvé en CI** par le
   test d'isolation étendu), parsing défensif du jsonb, classements par mois clos et cumul annuel
   (ex-aequo même rang, « — » hors rang), fiche ami + vue comparée sous `/profil/cercle`, **job Actions
   du 1er du mois** (`materialize-monthly-reports.mts` via tsx — le moteur réutilisé, zéro barème
   dupliqué), et le shell passé à UN appel réseau (`count_pending_friend_requests`). **Lot C (#230)
   livré dans la foulée** : la **carte de paliste** (dérivation pure des seuls agrégats — distinctions
   cumulées, meilleur mois avec égalité au plus récent, total de l'année, lectures — UN composant pour
   mon Profil ET la fiche ami : l'aperçu honnête est structurel), le **Profil en espace personnel**
   (identité + carte + cercle, réglages descendus en sous-page `/profil/reglages`, attribution
   maintenue au pied — licence §6), et le parseur d'agrégat resserré (format du mois). **Amis v1 est
   complet**, et le 16/08 l'affine encore : carte héros au palmarès en médailles (#234, maquette validée)
   et **terminés du mois en couvertures** (#236 : métadonnées publiques du livre dans la ligne d'agrégat,
   grille plafonnée-dépliable, feuille au tap avec ISBN copiable — ⚠️ après déploiement, bump one-shot
   des `user_fact_versions` + run manuel du job pour rematérialiser le parc). Et **le reveal appartient
   à l'émission (#243)** : le dernier mois clos reste verrouillé au cercle (`report` NULL servi, picks
   filtrés, carte/cumul auto-exclus) jusqu'au bouton « Révéler au cercle » du Bilan ou à la bascule
   auto au 1ᵉʳ du mois suivant — prédicat de temps `is_month_revealed`, zéro cron, sens unique
   structurel (pas de policy UPDATE/DELETE sur `monthly_reveals`), prouvé en CI. Cap : premiers bilans
   comparés à l'antenne le 1er septembre — le job doit avoir tourné.
   ⚠️ Le sur-fetch de la PAL (lot B défait par #101) reste à retraiter, avec `ownerships` dans l'équation.

**Point ouvert à traiter au moment du scan** : deviner la catégorie du barème pour la **VF** (BD vs manga vs
roman) à partir de Google Books — on n'a que des indices (éditeur, pages, langue). La catégorie proposée doit
rester **corrigeable en un tap**.
