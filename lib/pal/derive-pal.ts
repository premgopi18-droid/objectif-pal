import type { Database } from "@/lib/supabase/database.types";
import { appDateOfTimestamp, compareIsoDates } from "@/lib/dates";
import type { BookCategory, IsoDate } from "@/lib/scoring/types";

/**
 * La dérivation de la PAL — fonction PURE, sœur du moteur de score
 * (lib/scoring/monthly-report.ts) : des faits en entrée, la pile en sortie.
 * Le bilan et la PAL doivent raconter LA MÊME histoire (specs §4.5) — en cas
 * de doute, c'est la sémantique du moteur qui fait foi.
 *
 * Les règles de pile, alignées sur le moteur :
 *  - possédé = le livre a un achat actif, OU une possession déclarée « je
 *    possède » (#101). Une lecture sans possession (emprunt, médiathèque) n'est
 *    JAMAIS dans la pile (§4.5, les deux dénominateurs) ;
 *  - acquérir un livre DÉJÀ LU ne fait pas grossir la pile (§3.3, même règle
 *    que l'annulation du malus) — vrai d'un achat comme d'une déclaration ;
 *  - UNE sortie par livre : la PREMIÈRE fin de lecture d'un livre alors en
 *    pile, ou sa sortie de possession (don, revente). Une relecture re-rapporte
 *    ses points mais ne re-vide pas la pile, et une fin antérieure à toute
 *    entrée ne sort rien (décision du 14/07/2026).
 *
 * **Les dates peuvent manquer (#101), et c'est structurant.** L'étagère d'avant
 * l'app n'a ni date d'acquisition ni date de lecture connue. On ne les invente
 * pas : l'APPARTENANCE à la pile (un booléen) est dérivée sans date, et seuls
 * les mouvements DATÉS alimentent les flux du mois et la courbe. Un livre entré
 * sans date compte donc dans le STOCK, jamais dans les FLUX.
 *
 * Comme partout : dates ISO `YYYY-MM-DD`, comparaison lexicographique =
 * comparaison chronologique, jamais de `Date`.
 */

/** Ce que la vue PAL affiche pour un livre encore dans la pile. */
export type PalEntry = {
  bookId: string;
  title: string;
  seriesName: string | null;
  /** La série du référentiel partagé (#291), `null` tant que le livre n'y est pas relié. */
  seriesId: string | null;
  issueNumber: string | null;
  category: BookCategory;
  coverUrl: string | null;
  /** La création de la FICHE (le moment du scan) — la clé du tri « ajout » (#217). */
  createdAt: string;
  /** La date de parution de l'édition (#357), ISO partiel — la clé du tri « parution ». */
  publishedDate: string | null;
  /** La date d'entrée en pile — `null` si elle est inconnue (« je possède » sans date, #101). */
  enteredAt: IsoDate | null;
  /**
   * Comment le livre est entré en pile — c'est lui qui décide du geste de
   * retrait : on n'annule pas un achat qui n'existe pas (#101).
   */
  entrySource:
    | { kind: "purchase"; purchaseId: string }
    | { kind: "ownership"; ownershipId: string };
  isInProgress: boolean;
  /** Fouillés par la recherche de la pile, comme partout ailleurs (#382, `OWN_BOOK_SEARCH_FIELDS`). */
  authors: string | null;
  publisher: string | null;
  isbn: string | null;
  barcode: string | null;
  referenceSeriesName: string | null;
};

/**
 * Le cœur de la règle de pile pour UN livre — partagé entre la vue PAL et le
 * garde du doublon d'achat (lib/books/pile-guard.ts), pour que les deux
 * racontent la MÊME histoire.
 */
export type PileInput = {
  /** Les dates d'achat ACTIVES (dans n'importe quel ordre — la fonction trie). */
  purchaseDates: IsoDate[];
  /**
   * La possession DÉCLARÉE active du livre, ou `null` s'il n'y en a pas. Quand
   * elle existe, elle fait autorité sur la possession (elle seule sait dire
   * « je ne le possède plus » d'un livre pourtant acheté).
   */
  ownership: {
    ownedSince: IsoDate | null;
    disposedAt: IsoDate | null;
    /**
     * Le JOUR de la déclaration « je possède » (#378), dans le fuseau de l'app —
     * remis à jour quand une possession close est rouverte. Ne sert qu'à
     * l'étagère sans date : une fin STRICTEMENT postérieure est une sortie de
     * pile, une fin antérieure dit « déjà lu » ; une fin du jour même aussi, sauf
     * lecture commencée et finie ce jour-là (#389). `null` = le jour est illisible :
     * comportement d'avant #378, par prudence.
     */
    declaredOn: IsoDate | null;
    /**
     * La frontière d'épisode (#413) : la dernière cession refermée par une
     * RÉOUVERTURE (rachat, « possédé, déjà lu », redéclaration, fusion). Les
     * acquisitions datées au plus tard ce jour-là appartiennent à l'épisode clos.
     * `null` = jamais rouverte, ou rouverte avant #413 (pas de rattrapage).
     */
    reopenedAfter: IsoDate | null;
  } | null;
  /** Les dates de fin des lectures terminées DATÉES. */
  finishedDates: IsoDate[];
  /**
   * Parmi elles, celles des lectures COMMENCÉES ET FINIES LE MÊME JOUR (#389) —
   * une par lecture, répétitions comprises ; un sous-ensemble de
   * `finishedDates` par construction (`sameDayReadDatesOf`). Ne sert qu'à
   * départager une fin tombée le jour d'une acquisition : vécue ce jour-là,
   * donc après l'acquisition. « Je commence » remplit le début ; aucun geste de
   * rattrapage ne le fait (seule l'édition du journal peut le poser à la main).
   */
  sameDayReadDates: IsoDate[];
  /** Au moins une lecture terminée sans date connue (« déjà lu », #101). */
  hasUndatedFinish: boolean;
};

export type PileStatus = {
  /** Le livre est-il entré en pile un jour ? */
  entered: boolean;
  /** Sa date d'ENTRÉE — `null` avec `entered` à vrai = entré à une date inconnue. */
  entryDate: IsoDate | null;
  /** En est-il ressorti (lu, donné, revendu) ? */
  exited: boolean;
  /** Sa date de SORTIE — `null` avec `exited` à vrai = sorti à une date inconnue. */
  exitDate: IsoDate | null;
  /**
   * CE QUI a sorti le livre (#142) : une fin de lecture ou une cession. Les
   * deux n'ont pas le même récit — la tuile du mois ne compte que les
   * lectures, le stock et la courbe comptent tout.
   */
  exitVia: "finish" | "disposal" | null;
};

/**
 * Jamais entré : emprunt, ou acquisition d'un livre déjà lu (§3.3). Une
 * FABRIQUE, pas une constante partagée : deux livres hors pile ne doivent
 * jamais se retrouver à pointer le même objet.
 */
const neverInPile = (): PileStatus => ({ entered: false, entryDate: null, exited: false, exitDate: null, exitVia: null });

/** Dans la pile MAINTENANT : entré et pas encore ressorti. */
export const isInPileNow = (status: PileStatus): boolean => status.entered && !status.exited;

/**
 * LE FILET (#117), écrit UNE fois : une cession suivie d'un achat STRICTEMENT
 * postérieur, c'est un rachat — la possession est rouverte, que la base l'ait
 * écrit ou non. Partagé avec la règle d'inventaire (`isInInventory`) et les
 * gardes de cession : le livre que la pile compte racheté, la Biblio le liste
 * (review #424).
 */
export const isReopenedByLaterPurchase = (disposedAt: IsoDate, purchaseDates: readonly IsoDate[]): boolean =>
  purchaseDates.some((acquiredAt) => acquiredAt > disposedAt);

/**
 * La frontière de l'épisode de possession COURANT (#413) et sa cession.
 *
 * Posée par les portes de réouverture (`reopenedAfter` : le rachat, « possédé,
 * déjà lu », la redéclaration, la fusion), elle est la cession que la
 * réouverture a refermée.
 *
 * LE FILET (#117) : une possession encore close alors qu'un achat lui est
 * STRICTEMENT postérieur, c'est une réouverture qui a échoué (ou des faits
 * passés hors des portes) — le rachat. On la lit comme la porte l'aurait
 * écrite : la cession devient la frontière, et la possession est ouverte. Le
 * filet et le chemin nominal donnent ainsi la MÊME pile. À date ÉGALE, la
 * cession l'emporte : on ne cède que ce qu'on possède, donc l'achat du jour
 * l'a PRÉCÉDÉE — « acheté puis retiré le même jour » (vu en prod, #162), pas un
 * rachat. (Seuls les achats peuvent dépasser la cession : `owned_since` lui
 * est antérieur ou égal, contrainte `ownerships_disposed_after_owned`.)
 */
function currentEpisodeOf({ purchaseDates, ownership }: PileInput): { boundary: IsoDate | null; disposedAt: IsoDate | null } {
  const recordedDisposal = ownership?.disposedAt ?? null;
  return recordedDisposal !== null && isReopenedByLaterPurchase(recordedDisposal, purchaseDates)
    ? { boundary: recordedDisposal, disposedAt: null }
    : { boundary: ownership?.reopenedAfter ?? null, disposedAt: recordedDisposal };
}

/**
 * La règle de pile d'UN livre. On ne modélise qu'UN mouvement par livre (une
 * entrée, une sortie) : c'est l'épisode de possession COURANT qui le raconte,
 * s'il a fait entrer le livre — la paire entrée/sortie d'un épisode clos quitte
 * alors les flux passés (elle s'annulait dans le solde). Sinon (racheter un
 * déjà-lu, reprendre un livre lu entre-temps en emprunt), c'est l'épisode CLOS
 * qui le raconte, tel qu'il était avant la réouverture : son entrée et sa
 * sortie restent dans les flux, et rien ne bouge au jour de la réouverture
 * (#413 — la lecture d'emprunt n'est pas une sortie, la cession reste).
 *
 * Limites assumées (specs §4.13) : la ligne ne garde qu'UNE frontière — au
 * deuxième cycle cédé-racheté, l'épisode clos raconté va de la première
 * acquisition à la dernière cession ; et une réouverture par DÉCLARATION
 * (« possédé, déjà lu », redéclaration sans date) remet le jour de déclaration
 * à neuf, celui de l'étagère close est perdu.
 */
export function derivePileStatus(input: PileInput): PileStatus {
  const { boundary } = currentEpisodeOf(input);
  const current = deriveEpisodeStatus(input);
  if (current.entered || boundary === null || input.ownership === null) return current;
  // L'épisode clos, comme la base le racontait avant la réouverture : ses
  // seules acquisitions, close à la frontière. Son jour de déclaration aussi,
  // s'il lui appartient (au plus tard à la frontière) : le rachat le garde
  // (review #424), comme le filet. Une déclaration postérieure est celle de
  // l'épisode courant (la réouverture par déclaration l'a remise à neuf) :
  // celle de l'étagère close est perdue, `null` — la prudence d'avant #378.
  const { ownedSince, declaredOn } = input.ownership;
  return deriveEpisodeStatus({
    ...input,
    purchaseDates: input.purchaseDates.filter((acquiredAt) => acquiredAt <= boundary),
    ownership: {
      ownedSince: ownedSince !== null && ownedSince <= boundary ? ownedSince : null,
      disposedAt: boundary,
      declaredOn: declaredOn !== null && declaredOn <= boundary ? declaredOn : null,
      reopenedAfter: null,
    },
  });
}

/** La règle de pile de l'épisode COURANT seul — voir `derivePileStatus`. */
function deriveEpisodeStatus(input: PileInput): PileStatus {
  const { purchaseDates, ownership, finishedDates, sameDayReadDates, hasUndatedFinish } = input;
  const finished = [...finishedDates].sort();
  const hasAnyFinish = finished.length > 0 || hasUndatedFinish;

  // Les acquisitions au plus tard à la frontière appartiennent à l'épisode clos (#413).
  const { boundary, disposedAt } = currentEpisodeOf(input);
  const inEpisode = (acquiredAt: IsoDate) => boundary === null || acquiredAt > boundary;

  // ACQUISITIONS de l'épisode : les achats actifs et la possession déclarée,
  // postérieurs à la frontière. Une déclaration sans `ownedSince` est une
  // acquisition à date INCONNUE (l'étagère d'avant).
  const episodePurchases = purchaseDates.filter(inEpisode);
  const ownedSince = ownership?.ownedSince != null && inEpisode(ownership.ownedSince) ? ownership.ownedSince : null;
  const datedAcquisitions = [...episodePurchases];
  if (ownedSince !== null) datedAcquisitions.push(ownedSince);
  datedAcquisitions.sort();
  // Sans frontière, la règle d'avant. Avec : la possession est une acquisition
  // sans date de l'épisode courant si rien d'autre ne l'ouvre — « possédé, déjà
  // lu » et la redéclaration sans date la remettent à `null`, déclarée du jour
  // de la réouverture. Le rachat, lui, garde le vieil `ownedSince` de l'épisode
  // clos : c'est l'achat qui ouvre l'épisode, pas la vieille déclaration.
  const hasUndatedAcquisition =
    ownership !== null && ownedSince === null && (boundary === null ? ownership.ownedSince === null : episodePurchases.length === 0);

  // DÉJÀ LU au moment d'une acquisition du jour `day` (§3.3) : une fin
  // antérieure, ou une fin du jour même — à date égale, la fin l'emporte, SAUF
  // lecture commencée et finie ce jour-là (#389) : acquis, lu et fini dans la
  // journée, le livre est bien passé par la pile. Compté par lecture : un seul
  // rattrapage du jour suffit à dire « déjà lu ».
  //
  // Pour une acquisition DATÉE, l'exception ne vaut que si elle ouvre la
  // possession. Si l'étagère sans date était déjà là ce jour-là (déclarée avant
  // ou le jour même, ou à un jour illisible), la lecture du jour est celle du
  // livre de l'étagère : un achat ce jour-là ne devient pas son entrée — le
  // livre reste au stock (review #390).
  const countOn = (dates: IsoDate[], day: IsoDate) => dates.filter((end) => end === day).length;
  const wasReadBy = (day: IsoDate, livedReadsCount: boolean) =>
    finished.some((end) => end < day) || countOn(finished, day) > (livedReadsCount ? countOn(sameDayReadDates, day) : 0);
  const shelfOwnedBy = (day: IsoDate) =>
    hasUndatedAcquisition && (ownership.declaredOn === null || ownership.declaredOn <= day);
  const wasReadAtDatedAcquisition = (day: IsoDate) => wasReadBy(day, !shelfOwnedBy(day));

  // Rien qui fasse posséder le livre : une lecture d'emprunt n'entre pas en pile.
  if (datedAcquisitions.length === 0 && !hasUndatedAcquisition) return neverInPile();

  // ENTRÉE : la première acquisition de l'épisode qui n'était pas déjà lue
  // (§3.3) — racheter (ou déclarer) un livre déjà terminé ne fait pas grossir
  // la pile. Les lectures ne changent pas de sens avec la frontière : une fin
  // antérieure au rachat le rend « déjà lu » au rachat (#413).
  const entryDate = datedAcquisitions.find((acquiredAt) => !wasReadAtDatedAcquisition(acquiredAt)) ?? null;

  if (entryDate === null) {
    // Aucune acquisition datable ne fait entrer le livre. Reste l'acquisition
    // SANS date — l'étagère d'avant, déclarée « je possède ».
    if (!hasUndatedAcquisition) return neverInPile();
    if (!hasAnyFinish) {
      // Jamais terminé : entré, date inconnue. Sa seule sortie possible est une
      // fin de possession.
      return { entered: true, entryDate: null, exited: disposedAt !== null, exitDate: disposedAt, exitVia: disposedAt !== null ? "disposal" : null };
    }
    // Terminé (#378). « Je possède un livre que j'ai DÉJÀ lu » n'est pas une
    // entrée en pile (§3.3) : une fin sans date (« je l'avais lu autrefois »,
    // même ajoutée après coup), ou déjà lu au jour de la déclaration
    // (`wasReadBy`, la même règle du jour que pour un achat ; la fin sans date,
    // elle, n'est décisive qu'ici). Mais déclaré NON lu puis
    // terminé ensuite, il ÉTAIT dans la pile : entrée sans date (le stock,
    // jamais un flux — scanner 80 livres n'affiche aucun pic), sortie DATÉE (une
    // lecture, comptée).
    const declaredOn = ownership?.declaredOn ?? null;
    if (declaredOn === null || hasUndatedFinish || wasReadBy(declaredOn, true)) return neverInPile();
    // Aucune fin n'était acquise à la déclaration : la première sort le livre. Même
    // arbitrage qu'en bas avec une cession : la plus tôt l'emporte, la lecture à
    // date égale (on lit un livre avant de s'en séparer).
    const finishExit = finished[0];
    const exitDate = disposedAt !== null && disposedAt < finishExit ? disposedAt : finishExit;
    return { entered: true, entryDate: null, exited: true, exitDate, exitVia: exitDate === finishExit ? "finish" : "disposal" };
  }

  // SORTIE : le premier événement qui vide le livre de la pile — une fin de
  // lecture survenue alors qu'il y était, ou une sortie de possession. (Une fin
  // antérieure à l'entrée aurait empêché cette entrée d'exister.)
  const datedFinishExit = finished.find((end) => end >= entryDate) ?? null;

  // Une fin sans date sort le livre de la pile sans qu'on puisse la dater. Elle
  // prime sur la sortie de possession : on lit un livre avant de s'en séparer,
  // et dater cette sortie au don placerait le mouvement dans le mauvais mois.
  if (datedFinishExit === null && hasUndatedFinish) {
    return { entered: true, entryDate, exited: true, exitDate: null, exitVia: "finish" };
  }

  const datedExits = [datedFinishExit, disposedAt].filter((date): date is IsoDate => date !== null).sort();
  const exitDate = datedExits[0] ?? null;
  // À date égale, la LECTURE prime sur la cession — on lit un livre avant de
  // s'en séparer (même esprit que la fin sans date qui prime sur le don).
  const exitVia: PileStatus["exitVia"] =
    exitDate === null ? null : datedFinishExit !== null && datedFinishExit <= exitDate ? "finish" : "disposal";
  return { entered: true, entryDate, exited: exitDate !== null, exitDate, exitVia };
}

/**
 * Les faits MINIMAUX que le réducteur partagé consomme — en camelCase, la
 * forme des moteurs (lib/stats). Les Rows snake_case de la base passent par
 * un adaptateur fin (cf. derivePal ci-dessous). Génériques : chaque appelant
 * garde ses champs propres (id d'achat, note de lecture…) à travers le filtre.
 */
export type PurchaseFact = { purchasedAt: string; deletedAt: string | null };
export type ReadingFact = { status: string; startedAt: string | null; finishedAt: string | null; deletedAt: string | null };
export type OwnershipFact = {
  ownedSince: string | null;
  disposedAt: string | null;
  deletedAt: string | null;
  /**
   * L'horodatage de la déclaration (#378), jamais nul en base. Le réducteur le
   * ramène au JOUR dans le fuseau fixe de l'app (`APP_TIME_ZONE`) : serveur et
   * appareil dérivent la même pile, à la même date.
   */
  declaredAt: OwnershipRow["declared_at"];
  /** La frontière d'épisode d'une possession rouverte (#413) — `null` sinon. */
  reopenedAfter: OwnershipRow["reopened_after"];
};

/** La ligne `readings` minimale que la règle de pile lit — la forme des embeds. */
export type ReadingRow = Pick<Tables["readings"]["Row"], "status" | "started_at" | "finished_at" | "deleted_at">;

/** L'adaptateur snake_case → fait d'une lecture, écrit UNE fois (#389), comme `ownershipFactOf`. */
export function readingFactOf(row: ReadingRow): ReadingFact {
  return { status: row.status, startedAt: row.started_at, finishedAt: row.finished_at, deletedAt: row.deleted_at };
}

/** La ligne `ownerships` minimale que la règle de pile lit — la forme des embeds. */
export type OwnershipRow = Pick<Tables["ownerships"]["Row"], "owned_since" | "disposed_at" | "deleted_at" | "declared_at" | "reopened_after">;

/** L'adaptateur snake_case → fait, écrit UNE fois : chaque surface le passe à la règle de pile. */
export function ownershipFactOf(row: OwnershipRow): OwnershipFact {
  return {
    ownedSince: row.owned_since,
    disposedAt: row.disposed_at,
    deletedAt: row.deleted_at,
    declaredAt: row.declared_at,
    reopenedAfter: row.reopened_after,
  };
}

/**
 * Les achats ACTIFS (non annulés par « je ne l'ai pas acheté »), triés du plus
 * ancien au plus récent — LE filtre de possession par achat, écrit une seule
 * fois (#78).
 */
export function activePurchasesOf<P extends PurchaseFact>(purchases: P[]): P[] {
  return purchases
    .filter((purchase) => purchase.deletedAt === null)
    .sort((left, right) => compareIsoDates(left.purchasedAt, right.purchasedAt));
}

/**
 * La possession DÉCLARÉE active du livre (#101), ou `null`. La base garantit
 * qu'il n'y en a qu'une (index unique partiel `ownerships_active_book_idx`) ;
 * on prend la première non supprimée sans rien supposer de plus.
 */
export function activeOwnershipOf<O extends OwnershipFact>(ownerships: O[]): O | null {
  return ownerships.find((ownership) => ownership.deletedAt === null) ?? null;
}

/**
 * Les lectures TERMINÉES actives — les seules qui comptent comme FINS pour la
 * pile (§4.5/§4.6 : l'abandon n'est pas une fin, une lecture supprimée non
 * plus). LE filtre de fin, écrit une seule fois (#78). Attention : depuis #101
 * une lecture terminée peut n'avoir AUCUNE date (« déjà lu »), d'où le second
 * filtre ci-dessous — ne pas supposer ici que `finishedAt` est renseignée.
 */
export function finishedReadingsOf<R extends ReadingFact>(readings: R[]): R[] {
  return readings.filter((reading) => reading.deletedAt === null && reading.status === "finished");
}

/** Les fins DATÉES — celles qui peuvent alimenter un mois (flux, courbe, points). */
export function finishedDatesOf<R extends ReadingFact>(readings: R[]): IsoDate[] {
  return finishedReadingsOf(readings)
    .map((reading) => reading.finishedAt)
    .filter((finishedAt): finishedAt is IsoDate => finishedAt !== null);
}

/**
 * Les fins des lectures COMMENCÉES ET FINIES LE MÊME JOUR (#389) — vécues dans
 * la journée : « je commence » remplit `started_at`, aucun geste de rattrapage
 * ne le fait. Une par lecture, répétitions comprises.
 */
export function sameDayReadDatesOf<R extends ReadingFact>(readings: R[]): IsoDate[] {
  return finishedReadingsOf(readings).flatMap((reading) =>
    reading.finishedAt !== null && reading.startedAt === reading.finishedAt ? [reading.finishedAt as IsoDate] : [],
  );
}

/**
 * Les lectures EN COURS actives — celles qui font dire « je suis dedans » à la
 * vue PAL, et « ça traîne » aux stats (#30 lot A) quand elles durent. Même
 * esprit que les filtres ci-dessus : écrit une seule fois, jamais recopié.
 */
export function inProgressReadingsOf<R extends ReadingFact>(readings: R[]): R[] {
  return readings.filter((reading) => reading.deletedAt === null && reading.status === "reading");
}

/**
 * Le mouvement de pile d'UN livre entré : son entrée, sa sortie éventuelle, et
 * ce qui l'a fait entrer.
 */
export type BookMovement<P extends PurchaseFact, O extends OwnershipFact> = {
  /** La date d'ENTRÉE en pile — `null` si elle est inconnue (#101). */
  entryDate: IsoDate | null;
  /** Est-il ressorti de la pile ? */
  exited: boolean;
  /** Sa date de SORTIE — `null` s'il est encore en pile, ou sorti sans date connue. */
  exitDate: IsoDate | null;
  /** Ce qui l'a sorti : lecture ou cession (#142) — `null` s'il est encore en pile. */
  exitVia: "finish" | "disposal" | null;
  /**
   * Ce qui a fait entrer le livre : l'achat qu'annule « je ne l'ai pas acheté »,
   * ou la possession déclarée que retire « je ne le possède plus ». La vue PAL
   * en déduit le bon geste — jamais annuler un achat inexistant (#101).
   */
  entryVia: { kind: "purchase"; purchase: P } | { kind: "ownership"; ownership: O };
};

/**
 * Le réducteur PARTAGÉ faits → mouvement (issue #78) : filtrer les achats
 * actifs, la possession déclarée et les fins de lecture, puis dériver le statut
 * de pile. `derivePal` (vue PAL), `computeStats` (stats) et le garde du doublon
 * passent TOUS par ici — un futur critère de filtrage ne s'ajoute qu'à un
 * endroit. Rend `null` si le livre n'est jamais entré en pile (ni achat ni
 * possession, ou acquisition d'un déjà-lu §3.3).
 */
export function bookToMovement<
  P extends PurchaseFact,
  R extends ReadingFact,
  O extends OwnershipFact,
>(book: {
  purchases: P[];
  readings: R[];
  ownerships?: O[] | null;
}): BookMovement<P, O> | null {
  const activePurchases = activePurchasesOf(book.purchases);
  const ownership = activeOwnershipOf(book.ownerships ?? []);
  const finishedReadings = finishedReadingsOf(book.readings);
  const finishedDates = finishedDatesOf(book.readings);

  // La règle de pile vit dans le cœur partagé (derivePileStatus).
  const status = derivePileStatus({
    purchaseDates: activePurchases.map((purchase) => purchase.purchasedAt as IsoDate),
    ownership:
      ownership === null
        ? null
        : {
            ownedSince: ownership.ownedSince as IsoDate | null,
            disposedAt: ownership.disposedAt as IsoDate | null,
            declaredOn: appDateOfTimestamp(ownership.declaredAt) as IsoDate | null,
            reopenedAfter: ownership.reopenedAfter as IsoDate | null,
          },
    finishedDates,
    sameDayReadDates: sameDayReadDatesOf(book.readings),
    hasUndatedFinish: finishedReadings.length > finishedDates.length,
  });
  if (!status.entered) return null;

  // Ce qui a fait entrer le livre. Un achat à la date d'entrée l'emporte : c'est
  // le geste le plus précis (et le seul annulable en un tap). Sinon, c'est la
  // possession déclarée — y compris quand l'entrée n'a pas de date.
  const entryPurchase = activePurchases.find((purchase) => purchase.purchasedAt === status.entryDate) ?? null;

  // Entré sans achat correspondant → c'est la possession déclarée qui l'a fait
  // entrer. Garde EXPLICITE plutôt qu'une assertion : l'invariant qui rend ce
  // cas impossible vit dans derivePileStatus, loin d'ici — une troisième source
  // d'acquisition ajoutée un jour doit se voir ici, pas produire un `undefined`.
  const entryVia: BookMovement<P, O>["entryVia"] | null =
    entryPurchase !== null
      ? { kind: "purchase", purchase: entryPurchase }
      : ownership !== null
        ? { kind: "ownership", ownership }
        : null;
  if (entryVia === null) return null;

  return { entryDate: status.entryDate, exited: status.exited, exitDate: status.exitDate, exitVia: status.exitVia, entryVia };
}

type Tables = Database["public"]["Tables"];

/**
 * Un livre tel que la page le charge — achats, lectures et possession embarqués.
 * Dérivé des Rows générés : la forme reste explicite (fonction pure, entrée
 * assumée), mais chaque champ est garanti aligné sur le schéma.
 *
 * `ownerships` est OPTIONNEL : les requêtes qui ne l'embarquent pas encore
 * continuent de compiler et de dériver la pile depuis les seuls achats — le
 * comportement d'avant #101, à l'identique.
 */
export type PalBookRecord = Pick<
  Tables["books"]["Row"],
  "id" | "title" | "series_name" | "issue_number" | "category" | "cover_url" | "created_at" | "deleted_at"
> & {
  purchases: Pick<Tables["purchases"]["Row"], "id" | "purchased_at" | "deleted_at">[] | null;
  readings: ReadingRow[] | null;
  ownerships?: (Pick<Tables["ownerships"]["Row"], "id"> & OwnershipRow)[] | null;
  /** La série du référentiel partagé (#291) — optionnel : les fixtures n'en ont pas. */
  series_id?: string | null;
  /** La date de parution (#357) — optionnelle pour la même raison. */
  published_date?: string | null;
  /** Les champs de la recherche (#382) — optionnels pour la même raison. */
  authors?: string | null;
  publisher?: string | null;
  isbn?: string | null;
  barcode_raw?: string | null;
  series?: Pick<Tables["series"]["Row"], "name"> | null;
};

/** Exactement ce que `PalView` consomme. */
export type PalDerivation = {
  /** Les livres encore dans la pile, du plus ancien connu au plus récent. */
  entries: PalEntry[];
  /** Les dates d'ENTRÉE de pile connues (une par livre entré à une date connue). */
  entryDates: IsoDate[];
  /** Les dates de sortie PAR LECTURE (#142) — les seules qui alimentent le flux du mois. */
  exitDates: IsoDate[];
  /**
   * Les dates de sortie PAR CESSION (don, revente, #142) : elles font maigrir
   * le STOCK et la courbe (la physique de l'étagère), jamais le flux du mois —
   * la tuile raconte le jeu (acheté vs lu), pas la gestion d'étagère.
   */
  disposalExitDates: IsoDate[];
  /** Les livres entrés à une date INCONNUE — du stock, jamais du flux (#101). */
  undatedEntryCount: number;
  /** Les livres sortis à une date INCONNUE — du stock, jamais du flux (#101). */
  undatedExitCount: number;
};

export function derivePal(books: PalBookRecord[]): PalDerivation {
  const entries: PalEntry[] = [];
  const entryDates: IsoDate[] = [];
  const exitDates: IsoDate[] = [];
  const disposalExitDates: IsoDate[] = [];
  let undatedEntryCount = 0;
  let undatedExitCount = 0;

  for (const book of books) {
    // Suppression douce : un livre retiré n'existe plus pour la pile.
    if (book.deleted_at !== null) continue;

    // Le réducteur partagé (#78), via un adaptateur fin snake_case → camelCase :
    // les Rows de la base parlent snake_case, le réducteur parle la langue des
    // moteurs. Les identifiants traversent le filtre (générique) : ce sont eux
    // qui portent le geste de retrait depuis la vue PAL.
    const movement = bookToMovement({
      purchases: (book.purchases ?? []).map((purchase) => ({
        id: purchase.id,
        purchasedAt: purchase.purchased_at,
        deletedAt: purchase.deleted_at,
      })),
      readings: (book.readings ?? []).map(readingFactOf),
      ownerships: (book.ownerships ?? []).map((ownership) => ({
        id: ownership.id,
        ...ownershipFactOf(ownership),
      })),
    });
    if (movement === null) continue; // jamais entré : emprunt ou acquisition d'un déjà-lu

    // UNE entrée par livre : la pile compte des LIVRES à lire, pas des
    // exemplaires — deux achats du même livre ne la font grossir qu'une fois,
    // exactement comme une seule lecture annule leurs deux malus au bilan
    // (§3.3). Le solde du mois reste ainsi cohérent avec la pile affichée.
    if (movement.entryDate !== null) entryDates.push(movement.entryDate);
    else undatedEntryCount += 1;

    if (movement.exited) {
      // Le flux du mois ne compte que les LECTURES (#142) ; une cession part
      // dans sa propre liste — stock et courbe seulement.
      if (movement.exitDate === null) undatedExitCount += 1;
      else if (movement.exitVia === "disposal") disposalExitDates.push(movement.exitDate);
      else exitDates.push(movement.exitDate);
      continue; // sorti de la pile — l'achat, lui, reste dans l'historique
    }

    entries.push({
      bookId: book.id,
      title: book.title,
      seriesName: book.series_name,
      seriesId: book.series_id ?? null,
      issueNumber: book.issue_number,
      category: book.category,
      coverUrl: book.cover_url,
      createdAt: book.created_at,
      publishedDate: book.published_date ?? null,
      enteredAt: movement.entryDate,
      entrySource:
        movement.entryVia.kind === "purchase"
          ? { kind: "purchase", purchaseId: movement.entryVia.purchase.id }
          : { kind: "ownership", ownershipId: movement.entryVia.ownership.id },
      isInProgress:
        inProgressReadingsOf((book.readings ?? []).map(readingFactOf)).length > 0,
      authors: book.authors ?? null,
      publisher: book.publisher ?? null,
      isbn: book.isbn ?? null,
      barcode: book.barcode_raw ?? null,
      referenceSeriesName: book.series?.name ?? null,
    });
  }

  // LES EN-COURS EN TÊTE (#146) — « où en suis-je ? » est la première question.
  // Derrière : la file d'attente — les entrées sans date d'abord (l'étagère
  // d'avant, par définition antérieure), puis du plus ancien au plus récent
  // (la philosophie de la pile : on lit d'abord ce qui attend).
  entries.sort((left, right) => {
    if (left.isInProgress !== right.isInProgress) return left.isInProgress ? -1 : 1;
    if (left.enteredAt === null) return right.enteredAt === null ? 0 : -1;
    if (right.enteredAt === null) return 1;
    return compareIsoDates(left.enteredAt, right.enteredAt);
  });

  return { entries, entryDates, exitDates, disposalExitDates, undatedEntryCount, undatedExitCount };
}
