import type { PickKind } from "@/lib/books/pick-kinds";
import { formatMonthNameFrench } from "@/lib/dates";
import { formatNumber, pluralNoun, pluralize } from "@/lib/locale";
import type { Month } from "@/lib/scoring/types";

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
          : `L'app te suit depuis ${formatMonthNameFrench(arrivalMonth)}`,
    activeMonths: (count: number) => pluralize(count, "mois de bilan", "mois de bilans"),
  },

  volume: {
    kicker: (year: string) => `En ${year}, tu as terminé`,
    unit: (finished: number) => pluralNoun(finished, "lecture"),
    /** Le total compte AUSSI les lectures rétrodatées d'avant l'arrivée : on dit combien sont d'après. */
    sinceArrival: (count: number, arrivalMonth: Month) =>
      `dont ${formatNumber(count)} depuis ton arrivée en ${formatMonthNameFrench(arrivalMonth)}`,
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
    monthBar: (month: Month, finished: number) => `${formatMonthNameFrench(month)} : ${pluralize(finished, "lecture")}`,
    legendBest: "record",
    legendRetro: "lu avant ton arrivée, daté après coup",
    retroTitle: (arrivalMonth: Month | null, year: string) =>
      arrivalMonth === null ? `En ${year},` : `Avant ${formatMonthNameFrench(arrivalMonth)},`,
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
      `pas « au 1ᵉʳ janvier » : ton étagère d'avant, déclarée sans date, et ce qui est entré avant ${year} avec une date. L'app ne sait pas quelle était ta pile au réveillon — elle ne l'invente pas.`,
    borrowed: (count: number) =>
      `Et ${pluralize(count, "lecture d'emprunt", "lectures d'emprunt")} : des points, mais jamais une sortie de pile.`,
    undatedExits: (count: number) =>
      `${pluralize(count, "livre entré cette année est sorti", "livres entrés cette année sont sortis")} sans date : partis avant fin décembre, mais on ne sait pas quand — ils ne sont pas dans les sorties.`,
    shelfRead: (count: number) =>
      `${pluralize(count, "livre de ton étagère d'avant, lu", "livres de ton étagère d'avant, lus")} cette année : déclarés sans date, l'app ne sait pas s'ils attendaient dans ta pile — ils n'y comptent pas.`,
  },

  score: {
    kicker: (year: string) => `Ton score ${year} au barème`,
    lead: (activeMonths: number) =>
      `La somme de tes ${pluralize(activeMonths, "bilan mensuel", "bilans mensuels")} — le barème ne change pas d'échelle.`,
    readings: "Lectures terminées",
    unread: "Achats non lus",
    objectives: "Objectifs atteints",
    objectivesCount: (achieved: number, set: number) => `${formatNumber(achieved)} sur ${formatNumber(set)}`,
    bestMonth: (month: Month, points: string) => `Ton meilleur mois au score : ${formatMonthNameFrench(month)}, ${points}.`,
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
