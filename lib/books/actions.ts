"use server";

import { revalidatePath } from "next/cache";
import { getSessionOrError } from "@/lib/supabase/server";
import {
  findOrCreateBook,
  loadPileFacts,
  scheduleManualEntryCache,
  validateBook,
  validateDate,
  purchaseBook,
  closeReopeningOfUndonePurchase,
  reopenWishOfUndonePurchase,
  type SessionSupabaseClient,
} from "@/lib/books/book-writes";
import { planOwnedPastReading } from "@/lib/books/owned-past-reading-plan";
import { planOwnershipRedeclaration } from "@/lib/books/redeclare-ownership-plan";
import { isValidIsoDate } from "@/lib/dates";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { getReadingInProgressError } from "@/lib/books/reading-guards";
import { isBookInPile } from "@/lib/books/pile-guard";
import {
  MAX_BULK_BOOKS,
  planBulkRead,
  type BulkActionResult,
  type BulkFailure,
} from "@/lib/books/bulk-read-plan";
import { isInInventory } from "@/lib/library/derive-library";
import { closeLoanReadInThePast, closeOpenLoan } from "@/lib/loans/close-loan";
import { LOAN_SERVER_COPY } from "@/lib/loans/server-copy";
import { NO_LENDER, normalizeLender, type LoanLender } from "@/lib/loans/lender";
import { closeActiveWish } from "@/lib/wishlist/close-wish";
import type { MetadataSource, SeriesExternalRef } from "@/lib/resolution/types";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import type { BookCategory } from "@/lib/scoring/types";

/**
 * Les gestes du scan — specs §4.1 : le scan RÉSOUT un livre, ce qu'on en fait
 * est une ACTION choisie après. « Je commence » crée une lecture, « je
 * l'achète » crée un achat, « je possède » déclare une possession sans achat
 * et « je l'ai déjà lu » enregistre une lecture passée (#101) ; tous passent
 * par le même livre (findOrCreateBook), jamais l'un par l'autre.
 *
 * Les deux gestes de #101 sont ceux de l'étagère d'AVANT l'app : ils ne
 * touchent jamais au barème. Une possession n'est pas un achat (pas de malus),
 * et une lecture sans date de fin ne crédite aucun mois (les points sont datés
 * par `finished_at`, §3 règle 1).
 *
 * Toutes les écritures passent par le client SESSION (cookies, RLS active) —
 * jamais le service role pour des données utilisateur (specs §7).
 */

/** Ce que la feuille de scan (ou la saisie manuelle) envoie — catégorie CORRIGÉE incluse. */
export type BookInput = {
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  /** La catégorie affichée au moment du geste — la correction de l'utilisateur fait foi. */
  category: BookCategory;
  barcodeRaw: string | null;
  barcodeType: "isbn" | "upc" | null;
  isbn: string | null;
  metadataSource: MetadataSource;
  metadataSourceId: string | null;
  /** La série chez la source (#290) — la colle du référentiel partagé (§4.17). Absente = inconnue. */
  seriesRef?: SeriesExternalRef | null;
  /**
   * La date de parution de l'édition (#357), ISO partiel. Absente = inconnue.
   * Une métadonnée de source venue du client : ASSAINIE (`normalizePartialDate`),
   * jamais un motif de refus — un geste ne doit pas échouer pour une date.
   */
  publishedDate?: string | null;
};

export type ScanActionResult =
  // bookId : permet de proposer la photo de couverture juste après (issue #33).
  | {
      ok: true;
      bookId: string;
      bookAlreadyExisted: boolean;
      isRereading?: boolean;
      purchaseId?: string;
      /** L'id de la possession déclarée — ce qu'annule « je ne le possède plus » (#101). */
      ownershipId?: string;
      /**
       * L'emprunt noté (#164) — ce qu'annule le « × » de la rafale. `null` : il
       * était DÉJÀ dans les emprunts (re-noter est idempotent), rien de neuf à défaire.
       */
      loanId?: string | null;
    }
  | { ok: false; error: string };

/**
 * Le refus de `recordOwnership` quand le livre est déjà là. Constante parce
 * qu'un appelant a besoin de le DISTINGUER d'un vrai échec (cf.
 * `recordOwnedPastReading`) — comparer des littéraux se serait cassé au
 * premier ajustement de formulation.
 */
const ALREADY_OWNED_MESSAGE = "Ce livre est déjà dans ta bibliothèque.";

/** « Je commence » — crée une lecture ; 0 point pour l'instant (specs §4.1). */
export async function startReading(input: BookInput, startedAt: string): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const date = validateDate(startedAt);
  if (!date) return { ok: false, error: "Date de début invalide." };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  // Les deux vérifications sont indépendantes (le garde « déjà en cours » et
  // le décompte « déjà terminé » pour signaler la relecture) : en parallèle,
  // un aller-retour Supabase au lieu de deux.
  const [inProgressError, { count: finishedCount, error: finishedError }] = await Promise.all([
    getReadingInProgressError(supabase, user.id, book.bookId),
    // Relire = une NOUVELLE lecture du même livre (specs §4.2) — permise, signalée.
    supabase
      .from("readings")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("book_id", book.bookId)
      .eq("status", "finished")
      .is("deleted_at", null),
  ]);
  if (inProgressError) return { ok: false, error: inProgressError };
  if (finishedError) {
    console.error("[books] startReading:", finishedError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  // Le trigger en base écrit reading_events tout seul, atomiquement.
  const { data: reading, error: readingError } = await supabase
    .from("readings")
    .insert({
      user_id: user.id,
      book_id: book.bookId,
      status: "reading",
      started_at: date,
    })
    .select("id")
    .single();
  if (readingError) {
    console.error("[books] startReading:", readingError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  // Commencer un livre emprunté le sort des emprunts en cours (#164) : l'app suit la
  // lecture, et l'emprunt s'y rattache (#439).
  if (await closeOpenLoan(supabase, user.id, book.bookId, "started", reading.id)) revalidatePath("/bibliotheque");

  revalidatePath("/journal");
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted, isRereading: (finishedCount ?? 0) > 0 };
}

/** « Je l'achète » — crée un achat : −1 immédiat, effaçable (specs §4.1). */
export async function recordPurchase(input: BookInput, purchasedAt: string): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  const date = validateDate(purchasedAt);
  if (!date) return { ok: false, error: "Date d'achat invalide." };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  const purchase = await purchaseBook(supabase, user.id, book.bookId, date);
  if ("error" in purchase) return { ok: false, error: purchase.error };

  // L'id remonte pour permettre l'annulation immédiate juste après le scan.
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted, purchaseId: purchase.purchaseId };
}

/** Les vues que la possession et les lectures passées font bouger. */
function revalidateLibrarySurfaces(): void {
  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  revalidatePath("/bilan"); // la PAL des stats vit sous /bilan?vue=stats
}

/**
 * « Je possède » — déclare la possession SANS achat (#101, specs §1 et §12).
 *
 * C'est le geste de l'étagère d'avant l'app. **Aucun malus** : il ne crée pas
 * d'achat, et rien de ce qu'il écrit n'atteint le moteur de score. `ownedSince`
 * est FACULTATIVE — sans elle, le livre compte dans le stock de la PAL sans
 * peser sur les flux du mois (on n'invente pas une date d'acquisition).
 */
export async function recordOwnership(input: BookInput, ownedSince: string | null): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  if (ownedSince !== null && !isValidIsoDate(ownedSince)) {
    return { ok: false, error: "Date d'acquisition invalide." };
  }

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  const facts = await loadPileFacts(supabase, user.id, book.bookId);
  if ("error" in facts) return { ok: false, error: facts.error };

  // Déjà possédé et pas encore lu : le redéclarer ne veut rien dire. Même
  // garde que « je l'achète », même message d'esprit (§4.6).
  if (isBookInPile(facts.purchases, facts.readings, facts.ownerships)) {
    return { ok: false, error: ALREADY_OWNED_MESSAGE };
  }

  // La base ne tolère qu'UNE déclaration active par livre (index unique
  // partiel) : on ressuscite celle qui existe plutôt que d'en insérer une
  // seconde — c'est le cas « je l'avais donné, je le rachète ».
  const existing = facts.ownerships.find((ownership) => ownership.deleted_at === null);
  if (existing) {
    // Close : un nouvel épisode déclaré maintenant ; ouverte : la déclaration
    // d'origine reste, sinon un rescan effacerait les sorties de pile (#378).
    const plan = planOwnershipRedeclaration(existing, ownedSince, new Date().toISOString());
    if (plan.kind === "update") {
      const { error } = await supabase.from("ownerships").update(plan.values).eq("id", existing.id).eq("user_id", user.id);
      if (error) {
        console.error("[books] recordOwnership:", error.message);
        return { ok: false, error: GENERIC_ERROR_MESSAGE };
      }
      revalidateLibrarySurfaces();
    }
    // Possédé : l'envie du livre se clôt (#384 — le cadeau reçu), l'emprunt aussi (#164).
    const [, loanClosed] = await Promise.all([
      closeActiveWish(supabase, user.id, book.bookId, { reason: "owned" }),
      closeOpenLoan(supabase, user.id, book.bookId, "acquired"),
    ]);
    if (loanClosed && plan.kind !== "update") revalidateLibrarySurfaces();
    return {
      ok: true,
      bookId: book.bookId,
      bookAlreadyExisted: book.alreadyExisted,
      ownershipId: existing.id,
    };
  }

  const { data: inserted, error } = await supabase
    .from("ownerships")
    .insert({ user_id: user.id, book_id: book.bookId, owned_since: ownedSince })
    .select("id")
    .single();
  if (error) {
    console.error("[books] recordOwnership:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  await Promise.all([
    closeActiveWish(supabase, user.id, book.bookId, { reason: "owned" }),
    closeOpenLoan(supabase, user.id, book.bookId, "acquired"),
  ]);

  revalidateLibrarySurfaces();
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted, ownershipId: inserted.id };
}

/**
 * « Je ne le possède plus » — don, revente, perte (#101).
 *
 * À ne pas confondre avec « Retirer de la bibliothèque » (§4.12), qui masque le
 * livre et TOUTES ses traces : ici le livre sort de la pile et de la biblio
 * possédée, mais **ses lectures et ses points restent au bilan**. L'achat n'est
 * jamais touché non plus — son malus historique est acquis, le mois est clos.
 *
 * Sur un livre entré par un ACHAT, il n'y a pas encore de ligne de possession :
 * on en crée une, sans date d'acquisition (elle est portée par l'achat), avec
 * la seule date qui compte ici — celle de la sortie.
 */
export async function endOwnership(bookId: string, disposedAt: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  if (!isValidIsoDate(disposedAt)) return { ok: false, error: "Date de sortie invalide." };

  const result = await endOwnershipCore(session.supabase, session.user.id, bookId, disposedAt);
  if (result.ok) revalidateLibrarySurfaces();
  return result;
}

/**
 * Le cœur du geste, partagé avec le lot (#256) : gardes et écriture, SANS auth
 * ni revalidation — l'appelant les porte. Jamais exporté : depuis un fichier
 * "use server", un export devient un endpoint public, et celui-ci prend un
 * `userId` en confiance.
 */
async function endOwnershipCore(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  disposedAt: string,
): Promise<JournalActionResult> {
  const facts = await loadPileFacts(supabase, userId, bookId);
  if ("error" in facts) return { ok: false, error: facts.error };

  const existing = facts.ownerships.find((ownership) => ownership.deleted_at === null) ?? null;

  // On ne sort pas d'une possession qui n'existe pas. Sans cette garde, insérer
  // une ligne « possédé à une date inconnue, puis donné » sur un livre jamais
  // possédé fabriquerait une SORTIE de pile datée pour un livre qui n'y est
  // jamais entré : la taille resterait juste, mais le solde du mois afficherait
  // une sortie fantôme — un chiffre faux, et lu à l'antenne.
  //
  // La question est posée au prédicat PARTAGÉ (#162) : exactement celui qui
  // affiche le livre — et son bouton « Retirer » — dans la Biblio. L'ancienne
  // garde relisait la ligne brute (`disposed_at === null`) et divergeait de
  // l'affichage : un livre racheté après cession (ligne close, rachat porté par
  // le filet #117) était listé mais répondait « pas dans ta bibliothèque ».
  if (!isInInventory(facts)) return { ok: false, error: "Ce livre n'est pas dans ta bibliothèque." };

  // La sortie ne peut pas précéder l'acquisition (contrainte en base — le
  // message est plus clair ici). Ni le début de l'épisode courant (#413) : sa
  // frontière (posée par la réouverture, ou la cession d'une ligne que le filet
  // #117 lit rachetée) — la cession daterait d'un épisode déjà clos. Ni un
  // achat actif (review #424) : le filet lirait « cédé, puis racheté » et le
  // geste n'aurait aucun effet.
  const episodeBoundary = existing?.disposed_at ?? existing?.reopened_after ?? null;
  const acquisitionDates = facts.purchases.filter((purchase) => purchase.deleted_at === null).map((purchase) => purchase.purchased_at);
  if (existing?.owned_since) acquisitionDates.push(existing.owned_since);
  if (
    (episodeBoundary !== null && disposedAt < episodeBoundary) ||
    acquisitionDates.some((acquiredAt) => disposedAt < acquiredAt)
  ) {
    return { ok: false, error: "La date de sortie ne peut pas précéder l'acquisition." };
  }

  const { error } = existing
    ? await supabase
        .from("ownerships")
        // Une ligne encore close ici, c'est le filet (réouverture ratée) : la
        // nouvelle cession écrit la frontière que la porte aurait posée, sinon
        // l'épisode clos rentrerait dans la pile (review #424).
        .update(existing.disposed_at !== null ? { disposed_at: disposedAt, reopened_after: existing.disposed_at } : { disposed_at: disposedAt })
        .eq("id", existing.id)
        .eq("user_id", userId)
    : await supabase
        .from("ownerships")
        .insert({ user_id: userId, book_id: bookId, owned_since: null, disposed_at: disposedAt });
  if (error) {
    console.error("[books] endOwnership:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  return { ok: true };
}

/**
 * « Je l'ai déjà lu » — une lecture PASSÉE, en un geste (#101).
 *
 * `finishedAt` est FACULTATIVE, et c'est tout l'intérêt :
 *  - renseignée → les points tombent dans le bilan de ce mois-là, **déjà clos**
 *    (les dates sont librement saisissables, §4.2 — le mois courant n'est
 *    touché que si on saisit une date du mois courant, ce qui est voulu) ;
 *  - vide → la lecture n'appartient à aucun mois et ne crédite **rien**, nulle
 *    part. C'est un fait de bibliothèque, pas une lecture du jeu.
 *
 * Indépendant de la possession : un livre de médiathèque lu il y a deux ans est
 * « lu » sans être « possédé ».
 *
 * Sur un livre qui n'est pas à soi, c'est un emprunt (#439) : la lecture se
 * rattache à l'emprunt en cours qu'elle ferme, ou, à défaut, à un emprunt
 * créé aussitôt clos. `lender` est la source donnée à la feuille (facultative).
 */
export async function recordPastReading(
  input: BookInput,
  finishedAt: string | null,
  details: { rating: number | null; comment: string | null } = { rating: null, comment: null },
  lenderInput: LoanLender = NO_LENDER,
): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  if (finishedAt !== null && !isValidIsoDate(finishedAt)) {
    return { ok: false, error: "Date de fin invalide." };
  }
  const lender = normalizeLender(lenderInput.kind, lenderInput.name);
  if (lender === null) return { ok: false, error: LOAN_SERVER_COPY.invalidLender };

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  // Refus doux si une lecture est EN COURS : on ne pose pas une lecture
  // terminée par-dessus une lecture active — le geste juste est « Terminer »
  // depuis le journal (décision du 20/07/2026).
  const inProgressError = await getReadingInProgressError(supabase, user.id, book.bookId);
  if (inProgressError) return { ok: false, error: inProgressError };

  // Garde du doublon, comme les autres gestes en ont une. On refuse les deux
  // cas NON AMBIGUS, et eux seuls :
  //  - une lecture terminée sans date existe déjà → en redéclarer une
  //    n'ajoute aucune information ;
  //  - une lecture terminée à la MÊME date existe déjà → on ne finit pas deux
  //    fois le même livre le même jour. Sans cette seconde garde, rescanner un
  //    livre pendant une rafale datée créait une seconde lecture, comptée
  //    comme une relecture : **des points en double au bilan** (§3).
  // Une relecture à une AUTRE date reste légitime (§4.2 — relire est un fait
  // de plus, pas un doublon).
  const duplicateQuery = supabase
    .from("readings")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("book_id", book.bookId)
    .eq("status", "finished")
    .is("deleted_at", null);
  // Les faits de pile dans le même étage : ils disent si le livre est à soi,
  // donc si cette lecture est un emprunt (#439).
  const [{ count, error: duplicateError }, facts] = await Promise.all([
    finishedAt === null ? duplicateQuery.is("finished_at", null) : duplicateQuery.eq("finished_at", finishedAt),
    loadPileFacts(supabase, user.id, book.bookId),
  ]);
  if (duplicateError) {
    console.error("[books] recordPastReading:", duplicateError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if ("error" in facts) return { ok: false, error: facts.error };
  if ((count ?? 0) > 0) return { ok: false, error: "Ce livre est déjà marqué comme lu." };

  // `started_at` reste NULL : une lecture rétroactive n'a pas de début connu,
  // et on ne lui en invente pas un (la contrainte
  // `readings_undated_finish_has_no_start` s'appuie précisément là-dessus).
  // Le trigger en base écrit reading_events tout seul, atomiquement.
  const { data: reading, error } = await supabase
    .from("readings")
    .insert({
      user_id: user.id,
      book_id: book.bookId,
      status: "finished",
      started_at: null,
      finished_at: finishedAt,
      rating: details.rating,
      comment: details.comment?.trim() || null,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[books] recordPastReading:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  // L'emprunt en cours est lu (#164) : il sort des emprunts — sauf une lecture d'avant l'emprunt (review #425, S2).
  const loanOutcome = await closeLoanReadInThePast(supabase, user.id, book.bookId, finishedAt, reading.id, lender);
  // Pas d'emprunt en cours (`none`), ou un emprunt en cours que la lecture
  // précède (`kept` : elle vient d'un emprunt d'avant, qui ne se confond pas
  // avec celui-ci), et le livre n'est pas à soi : c'est un emprunt quand même
  // (#439), noté clos et rattaché à la lecture. Sa date d'emprunt reste
  // inconnue : on n'invente pas (§4.13). Sur `failed`, on ne sait pas : rien
  // n'est ajouté (review #440, S7). Jamais bloquant : la lecture compte déjà.
  if ((loanOutcome === "none" || loanOutcome === "kept") && !isInInventory(facts)) {
    const { error: loanError } = await supabase.from("loans").insert({
      user_id: user.id,
      book_id: book.bookId,
      borrowed_at: null,
      ended_at: new Date().toISOString(),
      end_reason: "started",
      reading_id: reading.id,
      lender_kind: lender.kind,
      lender_name: lender.name,
    });
    if (loanError) console.error("[books] recordPastReading (emprunt):", loanError.message);
  }

  revalidateLibrarySurfaces();
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted };
}

/**
 * « Je le possède ET je l'ai déjà lu » — le geste de l'interrupteur « Déjà lu »
 * du scan d'étagère (#101 lot C, specs §4.13).
 *
 * Les deux faits en un appel, et pas deux actions enchaînées depuis le client :
 * un aller-retour au lieu de deux, et surtout aucun état intermédiaire visible
 * (un livre « lu mais pas possédé » ressemblerait à un emprunt de médiathèque
 * — exactement ce que ce geste n'est pas).
 *
 * La possession d'abord : si l'enregistrement de la lecture échoue, le livre
 * est au moins dans la bibliothèque. Et « déjà possédé » n'est PAS un échec
 * ici — on redéclare simplement une lecture sur un livre déjà à soi.
 */
export async function recordOwnedPastReading(
  input: BookInput,
  finishedAt: string | null,
): Promise<ScanActionResult> {
  // UN SEUL parcours (fluidité #332, item 5) — avant, ce geste enchaînait
  // `recordOwnership` puis `recordPastReading`, deux actions complètes en
  // série : deux auth, deux `findOrCreateBook`, deux fois les faits (~13
  // allers-retours). Ici : auth, livre, un étage de lectures (faits de pile,
  // garde « en cours », doublon), puis la possession et la lecture.
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalid = validateBook(input);
  if (invalid) return { ok: false, error: invalid };
  if (finishedAt !== null && !isValidIsoDate(finishedAt)) {
    return { ok: false, error: "Date de fin invalide." };
  }

  const book = await findOrCreateBook(supabase, user.id, input);
  if ("error" in book) return { ok: false, error: book.error };
  scheduleManualEntryCache(input, user.id);

  // Les mêmes gardes que les deux actions séparées, en UN étage.
  const duplicateQuery = supabase
    .from("readings")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("book_id", book.bookId)
    .eq("status", "finished")
    .is("deleted_at", null);
  const [facts, inProgressError, duplicate] = await Promise.all([
    loadPileFacts(supabase, user.id, book.bookId),
    getReadingInProgressError(supabase, user.id, book.bookId),
    finishedAt === null ? duplicateQuery.is("finished_at", null) : duplicateQuery.eq("finished_at", finishedAt),
  ]);
  if ("error" in facts) return { ok: false, error: facts.error };
  if (duplicate.error) {
    console.error("[books] recordOwnedPastReading:", duplicate.error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  // La possession D'ABORD, AVANT les verdicts de lecture (review #348 — l'ordre
  // exact de l'ancien enchaînement) : un « Lu — emprunt » rescanné « possédé,
  // déjà lu » devient POSSÉDÉ même si la lecture est refusée en doublon — c'est
  // la médiathèque puis l'achat, l'information nouvelle est la possession. Et
  // si la lecture échoue, le livre est au moins dans la bibliothèque, jamais
  // « lu mais pas possédé » (un faux emprunt). SANS date : la date connue est
  // celle de la LECTURE, pas de l'acquisition (audit post-#101). Le plan est
  // pur et testé.
  const plan = planOwnedPastReading(facts);
  if (plan.kind === "revive") {
    const { error } = await supabase
      .from("ownerships")
      // Redéclaré « possédé, déjà lu » : la déclaration est d'aujourd'hui, la lecture d'avant (#378) ;
      // la cession refermée borne le nouvel épisode (#413).
      .update({ owned_since: null, disposed_at: null, declared_at: new Date().toISOString(), reopened_after: plan.reopenedAfter })
      .eq("id", plan.ownershipId)
      .eq("user_id", user.id);
    if (error) {
      console.error("[books] recordOwnedPastReading (possession):", error.message);
      return { ok: false, error: GENERIC_ERROR_MESSAGE };
    }
  } else if (plan.kind === "insert") {
    const { error } = await supabase.from("ownerships").insert({ user_id: user.id, book_id: book.bookId, owned_since: null });
    if (error) {
      console.error("[books] recordOwnedPastReading (possession):", error.message);
      return { ok: false, error: GENERIC_ERROR_MESSAGE };
    }
  }

  // Possédé : l'envie du livre se clôt (#384), l'emprunt aussi (#164), même si la lecture est refusée ensuite.
  await Promise.all([
    closeActiveWish(supabase, user.id, book.bookId, { reason: "owned" }),
    closeOpenLoan(supabase, user.id, book.bookId, "acquired"),
  ]);

  // Les verdicts de lecture, APRÈS la possession (lus dans le même étage plus haut).
  if (inProgressError) return { ok: false, error: inProgressError };
  if ((duplicate.count ?? 0) > 0) return { ok: false, error: "Ce livre est déjà marqué comme lu." };

  // `started_at` reste NULL (lecture rétroactive sans début connu) ; le
  // trigger en base écrit reading_events tout seul.
  const { error: readingError } = await supabase.from("readings").insert({
    user_id: user.id,
    book_id: book.bookId,
    status: "finished",
    started_at: null,
    finished_at: finishedAt,
  });
  if (readingError) {
    console.error("[books] recordOwnedPastReading (lecture):", readingError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidateLibrarySurfaces();
  return { ok: true, bookId: book.bookId, bookAlreadyExisted: book.alreadyExisted };
}

/**
 * Annuler un achat — suppression douce (specs §7 : rien n'est jamais effacé de
 * la base). Deux points d'entrée : juste après le scan (« Annuler ») et depuis
 * la PAL (« Je ne l'ai pas acheté »). L'achat pèse au barème (malus −1), donc
 * on revalide aussi le bilan.
 */
export async function softDeletePurchase(purchaseId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const { data: undone, error } = await supabase
    .from("purchases")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", purchaseId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select("book_id, purchased_at");
  if (error) {
    console.error("[books] softDeletePurchase:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  const purchase = undone?.[0];
  if (!purchase) return { ok: false, error: "Achat introuvable." };

  // Le rachat annulé rend la cession qu'il avait refermée (review #424) — AVANT
  // l'envie, qui demande si le livre est encore à soi.
  await closeReopeningOfUndonePurchase(supabase, user.id, purchase.book_id, purchase.purchased_at);
  // L'envie que cet achat avait close revient sur la liste (#384, review #394 I1).
  await reopenWishOfUndonePurchase(supabase, user.id, purchaseId);

  revalidatePath("/bibliotheque");
  revalidatePath("/bilan");
  return { ok: true };
}

/*
 * ─── Les gestes GROUPÉS de la pile (#256) ────────────────────────────────────
 * Le principe : « on continue et on rapporte » — chaque livre du lot est
 * indépendant, un refus n'annule pas les autres, et le résultat porte les
 * réussites ET les échecs (le client les retraduit en titres). Les décisions
 * par livre viennent du plan PUR (lib/books/bulk-read-plan.ts) : le serveur
 * exécute, il ne décide pas.
 */

/** La largeur des paquets du retrait groupé (review #259) — 5 cœurs en vol, pas plus. */
const OWNERSHIP_EXIT_CONCURRENCY = 5;

/** Déduplique et borne le lot — un lot n'est pas un import. */
function validateBulkIds(bookIds: string[]): { ids: string[] } | { error: string } {
  const ids = [...new Set(bookIds)];
  if (ids.length === 0) return { error: "Aucun livre sélectionné." };
  if (ids.length > MAX_BULK_BOOKS) return { error: `Pas plus de ${MAX_BULK_BOOKS} livres à la fois.` };
  return { ids };
}

/**
 * « Marquer comme lus » groupé (#256) — une lecture terminée par livre, à une
 * date COMMUNE, ou sans date (« lectures passées » : 0 point, aucun mois —
 * le principe #101, la leçon de #254). Une lecture EN COURS est terminée à la
 * date commune ; les refus doux (doublon, fin avant début) sont rapportés.
 *
 * Aucun quota : les gestes unitaires équivalents n'en consomment pas
 * (`consume_action_quota` ne couvre que les actions coûteuses — lookup,
 * réparation de couverture), et le lot est borné par la pile de l'utilisateur.
 */
export async function markBooksAsRead(
  bookIds: string[],
  finishedAt: string | null,
): Promise<BulkActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const validated = validateBulkIds(bookIds);
  if ("error" in validated) return { ok: false, error: validated.error };
  if (finishedAt !== null && !isValidIsoDate(finishedAt)) {
    return { ok: false, error: "Date de fin invalide." };
  }
  const { ids } = validated;

  // Les faits du lot en DEUX requêtes, pas 2×N : les fiches (existence,
  // propriété — la RLS le garantit aussi, le message est plus clair ici) et
  // toutes les lectures vivantes de ces livres.
  const [books, readings] = await Promise.all([
    supabase.from("books").select("id").in("id", ids).eq("user_id", user.id).is("deleted_at", null),
    supabase
      .from("readings")
      .select("id, book_id, status, started_at, finished_at")
      .in("book_id", ids)
      .eq("user_id", user.id)
      .is("deleted_at", null),
  ]);
  const loadFailure = books.error ?? readings.error;
  if (loadFailure) {
    console.error("[books] markBooksAsRead:", loadFailure.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  const knownBookIds = new Set((books.data ?? []).map((book) => book.id));
  const readingRows = readings.data ?? [];

  const failures: BulkFailure[] = [];
  const toInsert: string[] = [];
  const toFinish: { bookId: string; readingId: string }[] = [];
  for (const bookId of ids) {
    if (!knownBookIds.has(bookId)) {
      failures.push({ bookId, error: "Livre introuvable." });
      continue;
    }
    const bookReadings = readingRows.filter((reading) => reading.book_id === bookId);
    const inProgressRow = bookReadings.find((reading) => reading.status === "reading") ?? null;
    const decision = planBulkRead(
      {
        inProgress: inProgressRow
          ? { readingId: inProgressRow.id, startedAt: inProgressRow.started_at }
          : null,
        hasUndatedFinish: bookReadings.some(
          (reading) => reading.status === "finished" && reading.finished_at === null,
        ),
        finishedDates: bookReadings.flatMap((reading) =>
          reading.status === "finished" && reading.finished_at !== null ? [reading.finished_at] : [],
        ),
      },
      finishedAt,
    );
    if (decision.kind === "refuse") failures.push({ bookId, error: decision.error });
    else if (decision.kind === "finish") toFinish.push({ bookId, readingId: decision.readingId });
    else toInsert.push(bookId);
  }

  let succeeded = 0;
  if (toInsert.length > 0) {
    // `started_at` NULL : une lecture rétroactive n'a pas de début connu, on
    // n'en invente pas (contrainte `readings_undated_finish_has_no_start`).
    // Le trigger en base écrit reading_events tout seul, atomiquement.
    const { error } = await supabase.from("readings").insert(
      toInsert.map((bookId) => ({
        user_id: user.id,
        book_id: bookId,
        status: "finished" as const,
        started_at: null,
        finished_at: finishedAt,
      })),
    );
    if (error) {
      console.error("[books] markBooksAsRead insert:", error.message);
      for (const bookId of toInsert) failures.push({ bookId, error: GENERIC_ERROR_MESSAGE });
    } else {
      succeeded += toInsert.length;
    }
  }
  if (finishedAt !== null && toFinish.length > 0) {
    // Le plan ne produit des « finish » qu'en mode daté — ce garde ne filtre
    // rien, il porte le rétrécissement TypeScript de `finishedAt`.
    // UN SEUL update pour tout le lot (fluidité #333, item 12) : avant, un
    // aller-retour par livre, en série — 30 livres = 30 allers-retours. Les ids
    // rendus disent qui a suivi ; les autres sont introuvables ou déjà terminés.
    const { data: finished, error } = await supabase
      .from("readings")
      .update({ status: "finished", finished_at: finishedAt })
      .in(
        "id",
        toFinish.map(({ readingId }) => readingId),
      )
      .eq("user_id", user.id)
      .eq("status", "reading")
      .is("deleted_at", null)
      .select("id");
    if (error) {
      console.error("[books] markBooksAsRead finish:", error.message);
      for (const { bookId } of toFinish) failures.push({ bookId, error: GENERIC_ERROR_MESSAGE });
    } else {
      const finishedIds = new Set((finished ?? []).map((row) => row.id));
      for (const { bookId, readingId } of toFinish) {
        if (finishedIds.has(readingId)) succeeded += 1;
        else failures.push({ bookId, error: "Lecture introuvable ou déjà terminée." });
      }
    }
  }

  if (succeeded > 0) revalidateLibrarySurfaces();
  return { ok: true, succeeded, failures };
}

/**
 * « Je ne le possède plus » groupé (#256) — la purge du carton donné/revendu.
 * Une auth, puis le CŒUR du geste unitaire par livre (gardes comprises :
 * inventaire, sortie ≥ acquisition) et UNE revalidation pour le lot.
 */
export async function endOwnershipsForBooks(
  bookIds: string[],
  disposedAt: string,
): Promise<BulkActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const validated = validateBulkIds(bookIds);
  if ("error" in validated) return { ok: false, error: validated.error };
  if (!isValidIsoDate(disposedAt)) return { ok: false, error: "Date de sortie invalide." };

  const failures: BulkFailure[] = [];
  let succeeded = 0;
  // Par PAQUETS (review #259) : chaque cœur coûte ~4 requêtes, la série pure
  // gelait la barre d'actions sur un gros carton. Les livres sont indépendants
  // (aucune écriture croisée) — la parallélisation ne change rien aux gardes.
  for (let start = 0; start < validated.ids.length; start += OWNERSHIP_EXIT_CONCURRENCY) {
    const chunk = validated.ids.slice(start, start + OWNERSHIP_EXIT_CONCURRENCY);
    const results = await Promise.all(
      chunk.map((bookId) => endOwnershipCore(session.supabase, session.user.id, bookId, disposedAt)),
    );
    results.forEach((result, index) => {
      if (result.ok) succeeded += 1;
      else failures.push({ bookId: chunk[index], error: result.error });
    });
  }

  if (succeeded > 0) revalidateLibrarySurfaces();
  return { ok: true, succeeded, failures };
}
