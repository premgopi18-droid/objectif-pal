import type { PickKind } from "@/lib/books/pick-kinds";
import { formatMonthName, formatNumber, pluralize, pluralNoun } from "@/lib/locale";
import type { Month } from "@/lib/scoring/types";
import type { YearReviewData } from "./derive-year-review";

/**
 * Les textes de la rétrospective (#370, specs §4.19). Les composants posent,
 * ils ne formulent pas (convention i18n §4.18) : pluriels et nombres passent
 * par `lib/locale.ts`, les points par `formatPointsLabel`.
 */

/** Une année suivante, en chaîne — `"2026"` → `"2027"`. */
const nextYear = (year: string, offset = 1): string => String(Number(year) + offset);

/** Un compte signé, au signe typographique : « +12 », « −3 », « 0 ». */
export const formatSignedCount = (value: number): string =>
  value > 0 ? `+${formatNumber(value)}` : value < 0 ? `−${formatNumber(-value)}` : "0";

/** Ce qui nuance l'année d'une carte : une arrivée en cours d'année, ou après elle. */
export type YearArrivalNuance = { kind: "during"; month: Month } | { kind: "after" };

/** Les initiales des mois, pour l'axe du graphe — janvier d'abord. */
export const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"] as const;

/** Le titre d'un groupe de distinctions sur l'année (le libellé du mois est au singulier). */
export const PICK_KIND_YEAR_LABELS: Record<PickKind, string> = {
  favorite: "Œuvres préférées",
  good_surprise: "Bonnes surprises",
  bad_surprise: "Mauvaises surprises",
};

export const YEAR_REVIEW_COPY = {
  brand: "Objectif PAL · rétrospective",
  storyLabel: (year: string) => `Rétrospective ${year}`,
  formatTitle: { full: "Ton année", debut: "Tes débuts" },
  close: "Fermer la rétrospective",
  previous: "Écran précédent",
  next: "Écran suivant",
  progress: (index: number, total: number) => `${index + 1} / ${total}`,
  tapHint: "Touche à droite pour avancer, à gauche pour revenir.",
  tapBack: "‹ retour",
  tapNext: "suivant ›",
  loading: "Chargement de la rétrospective",

  cover: {
    leadFull: "Ta pile, tes lectures, tes choix — mois après mois.",
    leadDebut: (activeMonths: number) => `${pluralize(activeMonths, "mois", "mois")}, c'est un début. Voilà ce qu'ils racontent.`,
    since: (arrivalMonth: Month | null, arrivedAfterYear: boolean) =>
      arrivedAfterYear
        ? "Avant ton arrivée dans l'app"
        : arrivalMonth === null
          ? "Toute l'année"
          : `L'app te suit depuis ${formatMonthName(arrivalMonth)}`,
    activeMonths: (count: number) => pluralize(count, "mois de bilan", "mois de bilans"),
  },

  volume: {
    kicker: (year: string) => `En ${year}, tu as terminé`,
    unit: (finished: number) => pluralNoun(finished, "lecture"),
    /** Le total compte AUSSI les lectures rétrodatées d'avant l'arrivée : on dit combien sont d'après. */
    sinceArrival: (count: number, arrivalMonth: Month) =>
      `dont ${formatNumber(count)} depuis ton arrivée en ${formatMonthName(arrivalMonth)}`,
    pages: (pages: number) => pluralize(pages, "page"),
    pagesKnownOn: (known: number) => `— sur ${pluralize(known, "lecture")} où le nombre de pages est connu`,
    undatedTitle: "Hors de l'année :",
    undated: (count: number, year: string) =>
      `${pluralize(count, "lecture « déjà lu » sans date", "lectures « déjà lu » sans date")}. Ce sont de vraies lectures — elles comptent dans ton total « depuis toujours » — mais sans date, elles n'ont pas de place dans ${year}.`,
  },

  category: {
    kicker: "Ta catégorie reine",
    share: (count: number, total: number) => `${formatNumber(count)} sur ${pluralize(total, "lecture")}`,
    pointsToo: (points: string) => `En points aussi : ${points}.`,
    pointsOther: (label: string, points: string) => `Mais en points, c'est ${label} qui rapporte le plus : ${points}.`,
  },

  months: {
    kicker: "Ton mois record",
    lead: (finished: number) => pluralize(finished, "lecture terminée", "lectures terminées"),
    leadSoft: "en un mois",
    chartLabel: (year: string) => `Lectures terminées par mois en ${year}`,
    monthBar: (month: Month, finished: number) => `${formatMonthName(month)} : ${pluralize(finished, "lecture")}`,
    legendBest: "record",
    legendRetro: "lu avant ton arrivée, daté après coup",
    retroTitle: (arrivalMonth: Month | null, year: string) =>
      arrivalMonth === null ? `En ${year},` : `Avant ${formatMonthName(arrivalMonth)},`,
    retro: (arrivedAfterYear: boolean) =>
      `l'app ne te suivait ${arrivedAfterYear ? "pas encore" : "pas"} : ces barres sont des « déjà lu » auxquels tu as donné une date. Leurs points sont dans les bilans de ces mois-là.`,
  },

  pile: {
    kicker: "Le voyage de ta pile",
    balance: (balance: number) =>
      balance < 0
        ? `Ta pile a fondu de ${pluralize(-balance, "livre")}`
        : balance > 0
          ? `Ta pile a pris ${pluralize(balance, "livre")}`
          : "Ta pile n'a pas bougé",
    start: "Au départ",
    end: "Fin décembre",
    entries: "entrées datées",
    exitsRead: "sorties lues",
    disposals: "données, revendues",
    honestTitle: "« Au départ »,",
    honest: (year: string) =>
      `pas « au 1ᵉʳ janvier » : ton étagère d'avant, déclarée sans date avant la fin de ${year}, et ce qui est entré avant ${year} avec une date. L'app ne sait pas quelle était ta pile au réveillon — elle ne l'invente pas.`,
    borrowed: (count: number, fromLibrary: number) =>
      `Et ${pluralize(count, "lecture d'emprunt", "lectures d'emprunt")}${
        fromLibrary > 0 ? `, dont ${formatNumber(fromLibrary)} à la médiathèque` : ""
      } : des points, mais jamais une sortie de pile.`,
    /** Le prêteur de l'année (#439) — pour moi seul, jamais dans le texte d'antenne ni sur la carte. */
    topLender: (name: string, bookCount: number) => `${name} t'a prêté ${pluralize(bookCount, "livre")} cette année.`,
    undatedExits: (count: number) =>
      `${pluralize(count, "livre entré cette année est sorti", "livres entrés cette année sont sortis")} sans date : partis avant fin décembre, mais on ne sait pas quand — ils ne sont pas dans les sorties.`,
  },

  score: {
    kicker: (year: string) => `Ton score ${year} au barème`,
    lead: (activeMonths: number) =>
      `La somme de tes ${pluralize(activeMonths, "bilan mensuel", "bilans mensuels")} — le barème ne change pas d'échelle.`,
    readings: "Lectures terminées",
    unread: "Achats non lus",
    objectives: "Objectifs atteints",
    objectivesCount: (achieved: number, set: number) => `${formatNumber(achieved)} sur ${formatNumber(set)}`,
    bestMonth: (month: Month, points: string) => `Ton meilleur mois au score : ${formatMonthName(month)}, ${points}.`,
  },

  topRated: {
    kicker: "Tes mieux notés",
    lead: (count: number) => `${pluralize(count, "lecture")} à`,
    more: (count: number) => `+${formatNumber(count)}`,
    noTieBreak: "Pas de départage artificiel : à égalité, elles montent toutes sur la marche.",
    privateTitle: "Rien que pour toi :",
    private: "tes notes ne vont ni sur une carte partagée, ni chez ton cercle.",
  },

  picks: {
    kicker: "Tes distinctions de l'année",
    lead: (count: number) => `${pluralize(count, "choix", "choix")}, posés mois après mois`,
    groupCount: (count: number) => pluralize(count, "mois", "mois"),
  },

  /**
   * L'œuvre de l'année (#373) — élue parmi les coups de cœur, sur l'écran des
   * distinctions. Pour l'app seulement : ni dans le texte d'antenne, ni sur la
   * carte image, ni au cercle.
   */
  yearWork: {
    hint: "Touche un coup de cœur pour l'élire œuvre de l'année.",
    badge: "👑 Œuvre de l'année",
    // Un libellé FIXE : `aria-pressed` dit seul l'état du bouton bascule (ARIA APG, review #423).
    electLabel: (title: string) => `« ${title} », œuvre de l'année`,
    elected: (title: string) => `« ${title} » élue œuvre de l'année 👑`,
    retracted: "Œuvre de l'année retirée",
    // Le retrait ou le changement d'élue efface le mot : le toast le rattrape.
    undo: "Annuler",
    restored: "Œuvre de l'année rétablie",
    quotedComment: (comment: string) => `« ${comment} »`,
    addComment: "Ajouter un mot",
    editComment: "Modifier le mot",
    commentLabel: "Un mot sur ton œuvre de l'année (facultatif)",
    save: "Enregistrer",
    cancel: "Annuler",
    commentSaved: "Mot enregistré ✓",
    errors: {
      invalidYear: "Année invalide.",
      notCandidate: "L'œuvre de l'année s'élit parmi les coups de cœur de l'année.",
      commentTooLong: (max: number) => `Ton mot dépasse ${pluralize(max, "caractère")}.`,
      notFound: "Aucune œuvre de l'année à retirer.",
    },
  },

  series: {
    kicker: "La série qui a le plus avancé",
    thisYear: (count: number, year: string) => `+${pluralize(count, "tome lu", "tomes lus")} en ${year}`,
    total: (count: number) => `${pluralize(count, "tome lu", "tomes lus")} en tout`,
  },

  rhythm: {
    kicker: "Lâcher, reprendre",
    abandons: (count: number) => pluralNoun(count, "abandon"),
    resumptions: (count: number) => pluralNoun(count, "reprise"),
    lead: "Lâcher un livre fait partie de la lecture.",
    note: "Les abandons ne coûtent rien au barème — et une reprise terminée rapporte ses points normalement.",
  },

  publisher: {
    kicker: "Ton éditeur de l'année",
    share: (count: number, total: number) => `${pluralize(count, "lecture")} sur ${formatNumber(total)}`,
  },

  recap: {
    kicker: (year: string) => `${year} en un coup d'œil`,
    readings: "Lectures",
    pages: "Pages",
    category: "Catégorie reine",
    bestMonth: "Mois record",
    pile: "Ta pile",
    picks: "Distinctions",
    activeMonths: "Bilans",
    debutNext: (year: string) =>
      `${nextYear(year)} est tout à toi : ta première rétrospective complète t'attend en janvier ${nextYear(year, 2)}.`,
    restart: "Revoir depuis le début",
    back: "Retour au bilan",
  },

  rendezVous: {
    notYetTitle: (year: string) => `Ta rétrospective ${year} arrive`,
    notYet: (year: string) => `Elle ouvre le 1ᵉʳ janvier ${nextYear(year)} — le temps que décembre se termine.`,
    emptyTitle: (year: string) => `Pas de rétrospective ${year}`,
    empty: (year: string) =>
      `Aucune lecture datée en ${year}. Chaque lecture terminée avec sa date nourrit la rétrospective de son année.`,
    back: "Retour au bilan",
  },

  /** Le partage (#371, lot B) : la feuille Texte / Image, depuis le récap de la story. */
  share: {
    cta: "Partager mon année",
    sheetTitle: "Partager mon année",
    copied: "Rétrospective copiée ✓",
  },

  /**
   * Le texte d'antenne de l'année (#371) — au format du bilan mensuel
   * (`reportToText`) : on le colle au conducteur tel quel. Les points arrivent
   * déjà formatés (`formatPoints`), les comptes passent par `lib/locale.ts`.
   */
  shareText: {
    /** L'arrivée APRÈS l'année se dit au titre : tout y est daté après coup. Dans l'année, c'est la ligne des lectures qui la précise. */
    title: (year: string, format: "full" | "debut", arrivedAfterYear: boolean) =>
      `Objectif PAL — ${format === "debut" ? "mes débuts" : "rétrospective"} ${year}${arrivedAfterYear ? " (avant mon arrivée dans l'app)" : ""}`,
    /**
     * La ligne des lectures, en UNE phrase (§4.18 : l'ordre des mots appartient
     * à la langue). `sinceArrival` : le total compte des rétrodatées d'avant
     * l'arrivée (review #401) ; `knownOn` : certaines lectures n'ont pas de pages.
     */
    finished: (
      finished: number,
      sinceArrival: { count: number; month: Month } | null,
      pages: { total: number; knownOn: number | null } | null,
    ) =>
      `Lectures terminées : ${formatNumber(finished)}${
        sinceArrival === null ? "" : ` (dont ${formatNumber(sinceArrival.count)} depuis mon arrivée en ${formatMonthName(sinceArrival.month)})`
      }${pages === null ? "" : ` — ${pluralize(pages.total, "page")}`}${
        pages === null || pages.knownOn === null ? "" : ` (sur ${pluralize(pages.knownOn, "lecture")} où c'est connu)`
      }`,
    category: (label: string, count: number, points: string) => `${label} : ${formatNumber(count)} (${points})`,
    unread: (count: number, points: string) => `Achats non lus : ${formatNumber(count)} (${points})`,
    objectives: (achieved: number, set: number, points: string) =>
      `Objectifs atteints : ${formatNumber(achieved)} sur ${formatNumber(set)} (${points})`,
    score: (points: string) => `Score de l'année : ${points}`,
    records: (bestScore: { month: Month; points: string }, bestFinished: { month: Month; finished: number } | null) =>
      `Meilleur mois : ${formatMonthName(bestScore.month)} (${bestScore.points})${
        bestFinished === null ? "" : ` · record de lectures : ${formatMonthName(bestFinished.month)} (${formatNumber(bestFinished.finished)})`
      }`,
    pile: (start: number, end: number) =>
      `PAL : ${formatNumber(start)} au départ → ${formatNumber(end)} fin décembre (${formatSignedCount(end - start)})`,
    /** Les emprunts de l'année, dits seulement quand la médiathèque y figure (#439) — jamais un nom de personne. */
    borrowed: (count: number, fromLibrary: number) =>
      `Lectures d'emprunt : ${formatNumber(count)}, dont ${formatNumber(fromLibrary)} à la médiathèque`,
    picks: (kindLabel: string, entries: string[]) => `${kindLabel} — ${entries.join(" ; ")}`,
    pickEntry: (month: Month, title: string) => `${formatMonthName(month)} : ${title}`,
    /** « déjà lu » est invariable ; même titre que l'écran de la story (« Hors de l'année »). */
    undated: (count: number) => `Hors de l'année : ${formatNumber(count)} « déjà lu » sans date`,
  },

  /**
   * La carte image de l'année (#371, PR 2) : les fonds ne portent aucun texte,
   * tout ce qui s'y lit vient d'ici (§4.18) — la marque est celle de la story
   * (`brand`). La mise en capitales est faite par la dérivation (`toUpperText`).
   */
  shareCard: {
    /** L'année de la carte — « Mes débuts » sous les seuils. */
    dateLabel: (year: string, format: YearReviewData["format"]) => (format === "debut" ? `Mes débuts ${year}` : year),
    /** Sa nuance, sur une ligne à part (review #402 : collée à la date, elle rétrécissait jusqu'à l'illisible). */
    dateNote: (arrival: YearArrivalNuance) =>
      arrival.kind === "after" ? "avant mon arrivée" : `arrivée en ${formatMonthName(arrival.month)}`,
    scoreLabel: "Score de l'année",
    finishedLabel: "Lectures",
    /** L'astérisque renvoie à la note de bas de carte quand des lectures n'ont pas de pages. */
    pagesLabel: (partial: boolean) => (partial ? "Pages*" : "Pages"),
    /** La variation se lit avec ses deux bornes (review #402 : un « 0 » seul sous « PAL » se lisait « pile vide »). */
    pileLabel: (start: number, end: number) => `PAL ${formatNumber(start)} → ${formatNumber(end)}`,
    tableHeaders: { label: "Catégorie", count: "Nb", points: "Pts" },
    unreadLabel: "Achats non lus",
    objectivesLabel: "Objectifs atteints",
    objectivesCount: (achieved: number, set: number) => `${formatNumber(achieved)}/${formatNumber(set)}`,
    /** La valeur absente (aucune page connue, aucun objectif posé). */
    missing: "—",
    pagesFootnote: (knownOn: number) => `* sur ${pluralize(knownOn, "lecture")} où c'est connu`,
    retroFootnote: "Barres pâles : lectures datées avant mon arrivée",
    footnoteSeparator: " · ",
  },

  entry: {
    teaser: (year: string) => `Ta rétrospective ${year} arrive le 1ᵉʳ janvier — le temps que décembre se termine.`,
    bannerKicker: "Disponible tout janvier",
    bannerTitle: "Ton année",
    bannerSub: (finished: number) => `${pluralize(finished, "lecture")}, ta pile, tes distinctions.`,
    openLabel: (year: string) => `Voir ma rétrospective ${year}`,
    yearsTitle: "Mes années",
    yearChip: (finished: number) => pluralize(finished, "lecture"),
  },
} as const;
