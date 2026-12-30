import "server-only";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import type { BookInput } from "@/lib/books/actions";
import { mergeBookFieldsOnRescan } from "@/lib/books/book-merge";
import { isBookInPile } from "@/lib/books/pile-guard";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { manualEntryToCacheEntry } from "@/lib/books/manual-cache";
import { normalizePartialDate } from "@/lib/books/published-date";
import { planReopeningUndo } from "@/lib/books/undo-reopening-plan";
import { isValidIsoDate } from "@/lib/dates";
import { isInInventory } from "@/lib/library/derive-library";
import type { OwnershipRow, ReadingRow } from "@/lib/pal/derive-pal";
import { canonicalBarcode, RAW_BARCODE_PATTERN } from "@/lib/resolution/barcode-router";
import { createCacheProvider } from "@/lib/resolution/providers/cache";
import { findOrCreateSeriesId } from "@/lib/series/link";
import type { Database } from "@/lib/supabase/database.types";
import { closeOpenLoan } from "@/lib/loans/close-loan";
import { closeActiveWish } from "@/lib/wishlist/close-wish";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Les écritures communes aux gestes sur un livre — la validation, LE livre
 * (`findOrCreateBook`), les faits de pile. Sorties de `actions.ts` pour que
 * les gestes des envies (#384, `wishlist-actions.ts`) passent par exactement
 * les mêmes : un fichier « use server » expose chacune de ses fonctions
 * exportées comme une action appelable du client, des aides internes n'ont
 * rien à y faire. `server-only` : jamais dans un bundle client.
 */

export type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/** Le code Postgres d'une violation d'unicité — l'index « une envie ouverte par livre » le lève. */
export const UNIQUE_VIOLATION = "23505";

const BARCODE_PREFIX_LENGTH = 12;

/**
 * La date vient TOUJOURS du client (la date locale de l'appareil, modifiable) :
 * le serveur tourne en UTC, son « aujourd'hui » peut être hier ou demain à
 * Paris — exactement le bug de bilan que les specs §7 interdisent.
 */
export function validateDate(date: string): string | null {
  return isValidIsoDate(date) ? date : null;
}

/**
 * Borne des champs texte (#179) : les colonnes sont des `text` sans limite, et
 * une saisie manuelle peut finir dans le cache PARTAGÉ — 1 000 caractères
 * couvrent large (le plus long titre réel fait ~200) et ferment la porte au
 * remplissage. Une seule constante pour tous les champs, URL comprise.
 */
const MAX_TEXT_FIELD_LENGTH = 1000;

export function validateBook(input: BookInput): string | null {
  if (!input.title?.trim()) return "Le titre est obligatoire.";
  // Le code brut est un segment de chemin du pool partagé et un paramètre de
  // requête chez Metron (audit #274) : seule la forme du scan entre en base.
  if (input.barcodeRaw !== null && !RAW_BARCODE_PATTERN.test(input.barcodeRaw)) {
    return "Le code-barres est invalide.";
  }
  if (input.pageCount !== null && (!Number.isInteger(input.pageCount) || input.pageCount <= 0)) {
    return "Le nombre de pages est invalide.";
  }
  const textFields = [input.title, input.seriesName, input.issueNumber, input.authors, input.publisher, input.coverUrl];
  if (textFields.some((value) => value !== null && value.length > MAX_TEXT_FIELD_LENGTH)) {
    return "Un des champs dépasse la longueur permise.";
  }
  return null;
}

/**
 * Le code d'une saisie sous SA forme stockée (#397, `canonicalBarcode`) : le
 * client envoie le code tel que le scanner l'a lu (le zéro de tête d'un UPC-A
 * compris), le serveur ne stocke que celui du routeur. Le client n'est pas une
 * autorité : la normalisation vit ici, à l'entrée des écritures.
 */
export const withCanonicalBarcode = <T extends Pick<BookInput, "barcodeRaw">>(input: T): T =>
  input.barcodeRaw === null ? input : { ...input, barcodeRaw: canonicalBarcode(input.barcodeRaw) };

/**
 * Un livre par code-barres et par utilisateur (specs §4.2) : le rescan
 * réutilise l'existant, et un livre supprimé en douceur est ressuscité
 * plutôt que dupliqué (la contrainte d'unicité couvre aussi les supprimés).
 *
 * Règle du rescan : l'utilisateur vient de VOIR (et éventuellement corriger)
 * la feuille — son titre et sa catégorie font foi, ils sont TOUJOURS
 * appliqués (la catégorie détermine les points au barème, et il n'existe
 * aucune autre UI pour la corriger). Les autres métadonnées ne font que
 * COMBLER les trous : une valeur non-null en base n'est jamais écrasée.
 */
export async function findOrCreateBook(
  supabase: SessionSupabaseClient,
  userId: string,
  submitted: BookInput,
): Promise<{ bookId: string; alreadyExisted: boolean } | { error: string }> {
  // La forme stockée du code (#397) : la dédup et l'écriture voient la même.
  const input = withCanonicalBarcode(submitted);
  // Le lien au référentiel de séries (#291) sert au rescan (comblement) comme
  // à la création. Jamais bloquant — et EN PARALLÈLE de la recherche du livre
  // (fluidité #332, item 5) : les deux sont indépendants, un étage au lieu de deux.
  const [seriesId, lookup] = await Promise.all([
    findOrCreateSeriesId(supabase, input),
    input.barcodeRaw
      ? supabase
          .from("books")
          .select("id, deleted_at, series_name, series_id, issue_number, authors, publisher, page_count, isbn, cover_url, published_date")
          .eq("user_id", userId)
          .eq("barcode_raw", input.barcodeRaw)
          .maybeSingle()
      : Promise.resolve(null),
  ]);

  if (lookup) {
    const { data: existing, error } = lookup;
    if (error) {
      console.error("[books] findOrCreateBook:", error.message);
      return { error: GENERIC_ERROR_MESSAGE };
    }

    if (existing) {
      // La décision de fusion vit dans une fonction pure, testée (book-merge.ts).
      // metadata_source et metadata_source_id restent ceux de la création : la
      // paire doit désigner le même référentiel, et la source (NOT NULL) n'est
      // jamais « comblable » — on ne touche donc pas à l'id non plus.
      const { error: updateError } = await supabase
        .from("books")
        .update(mergeBookFieldsOnRescan(existing, input, seriesId))
        .eq("id", existing.id);
      if (updateError) {
        console.error("[books] findOrCreateBook:", updateError.message);
        return { error: GENERIC_ERROR_MESSAGE };
      }
      return { bookId: existing.id, alreadyExisted: true };
    }
  }

  const { data: created, error: insertError } = await supabase
    .from("books")
    .insert({
      user_id: userId,
      title: input.title.trim(),
      series_name: input.seriesName,
      series_id: seriesId,
      issue_number: input.issueNumber,
      authors: input.authors,
      publisher: input.publisher,
      page_count: input.pageCount,
      published_date: normalizePartialDate(input.publishedDate),
      category: input.category,
      barcode_raw: input.barcodeRaw,
      barcode_type: input.barcodeType,
      barcode_prefix: input.barcodeRaw ? input.barcodeRaw.slice(0, BARCODE_PREFIX_LENGTH) : null,
      isbn: input.isbn,
      cover_url: input.coverUrl,
      metadata_source: input.metadataSource,
      metadata_source_id: input.metadataSourceId,
    })
    .select("id")
    .single();
  if (insertError) {
    console.error("[books] findOrCreateBook:", insertError.message);
    return { error: GENERIC_ERROR_MESSAGE };
  }

  return { bookId: created.id, alreadyExisted: false };
}

/** Pourquoi un livre n'a pas pu recevoir le code scanné (#393) — l'appelant en tire son message. */
export type AdoptCodeFailure = "not-codeless" | "code-taken" | "error";

/**
 * Le livre d'une envie SANS code reçoit le code scanné (#393) — « oui, c'est
 * elle ». La règle de `merge_books` (#100) : le livre conservé garde son
 * titre et sa catégorie (ce que l'utilisateur a noté), le code lui est
 * transféré, et les métadonnées du scan ne font que COMBLER ses trous
 * (`mergeBookFieldsOnRescan`, titre et catégorie du livre réinjectés) — une
 * couverture choisie ou photographiée n'est jamais remplacée.
 *
 * Gardée deux fois sur « sans code » (`barcode_raw` ET `isbn` nuls) : à la
 * lecture, et dans le filtre de l'écriture — un code reçu entre-temps
 * (un autre onglet) n'est jamais écrasé.
 *
 * L'index unique `(user_id, barcode_raw)` couvre aussi les fiches SUPPRIMÉES
 * (review #396, M3). Une fiche vivante qui porte déjà le code : refus (elle
 * aurait été trouvée au scan — une course). Une fiche supprimée : elle CÈDE son
 * code, comme le livre fusionné dans `merge_books` — sinon le geste suivant la
 * ressusciterait (`findOrCreateBook`) et l'envie resterait ouverte à côté.
 *
 * Le lien au référentiel de séries (partagé) ne s'écrit qu'APRÈS ces gardes
 * (review #396, N8) : une attache refusée ne crée rien.
 */
export async function adoptScannedCode(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  submitted: BookInput & { barcodeRaw: string },
): Promise<{ ok: true } | { ok: false; reason: AdoptCodeFailure }> {
  const input = withCanonicalBarcode(submitted);
  const [lookup, holderLookup] = await Promise.all([
    supabase
      .from("books")
      .select("title, category, series_name, series_id, issue_number, authors, publisher, page_count, isbn, cover_url, published_date")
      .eq("id", bookId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .is("barcode_raw", null)
      .is("isbn", null)
      .maybeSingle(),
    supabase.from("books").select("id, deleted_at").eq("user_id", userId).eq("barcode_raw", input.barcodeRaw).maybeSingle(),
  ]);
  if (lookup.error || holderLookup.error) {
    console.error("[books] adoptScannedCode (lecture):", (lookup.error ?? holderLookup.error)?.message);
    return { ok: false, reason: "error" };
  }
  const existing = lookup.data;
  if (!existing) return { ok: false, reason: "not-codeless" };

  const holder = holderLookup.data;
  if (holder && holder.deleted_at === null) return { ok: false, reason: "code-taken" };
  if (holder) {
    const { error: releaseError } = await supabase
      .from("books")
      .update({ barcode_raw: null, barcode_type: null, barcode_prefix: null })
      .eq("id", holder.id)
      .eq("user_id", userId)
      .not("deleted_at", "is", null);
    if (releaseError) {
      console.error("[books] adoptScannedCode (code cédé):", releaseError.message);
      return { ok: false, reason: "error" };
    }
  }

  const seriesId = await findOrCreateSeriesId(supabase, input);

  const { error, count } = await supabase
    .from("books")
    .update(
      {
        ...mergeBookFieldsOnRescan(existing, { ...input, title: existing.title, category: existing.category }, seriesId),
        barcode_raw: input.barcodeRaw,
        barcode_type: input.barcodeType,
        barcode_prefix: input.barcodeRaw.slice(0, BARCODE_PREFIX_LENGTH),
      },
      { count: "exact" },
    )
    .eq("id", bookId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("barcode_raw", null)
    .is("isbn", null);
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, reason: "code-taken" };
    console.error("[books] adoptScannedCode:", error.message);
    return { ok: false, reason: "error" };
  }
  return count ? { ok: true } : { ok: false, reason: "not-codeless" };
}

/**
 * Une saisie manuelle rattachée à un code-barres part dans `barcode_cache`
 * (issue #55) — APRÈS la création du livre, jamais bloquant : le geste de
 * l'utilisateur ne doit pas échouer parce que le cache partagé a toussé.
 * Une entrée d'une VRAIE source (BnF, Google Books…) n'est jamais écrasée :
 * elle peut exister si la cascade a abouti pendant que l'utilisateur sautait
 * vers la saisie manuelle — la source référencée reste meilleure que la main.
 */
/**
 * Le cache partagé d'une saisie manuelle est alimenté APRÈS la réponse
 * (fluidité #332, item 5) : son `get` puis `set` étaient deux allers-retours
 * en série sur le chemin critique de CHAQUE geste de scan — pour un service
 * rendu aux scans suivants, pas à celui-ci. `after()` (next/server) l'exécute
 * une fois la réponse envoyée ; le client service-role du cache ne dépend
 * d'aucun cookie.
 */
export function scheduleManualEntryCache(input: BookInput, userId: string): void {
  after(() => cacheManualEntry(input, userId));
}

async function cacheManualEntry(input: BookInput, userId: string): Promise<void> {
  const entry = manualEntryToCacheEntry(input, userId);
  if (!entry) return;
  try {
    const cache = createCacheProvider();
    const existing = await cache.get(entry.barcode);
    if (existing && existing.source !== "manual") return;
    await cache.set(entry);
  } catch (error) {
    console.error("[books] cacheManualEntry:", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Les faits dont le garde de pile a besoin — achats, lectures ET possession
 * déclarée (#101), chargés en un aller-retour. Écrit une seule fois : les
 * gestes qui doivent décider « ce livre est-il déjà dans la pile ? » passent
 * tous par ici, pour poser exactement la même question que la vue PAL.
 */
type Tables = Database["public"]["Tables"];
export type PileFacts = {
  purchases: Pick<Tables["purchases"]["Row"], "purchased_at" | "deleted_at">[];
  readings: ReadingRow[];
  ownerships: (Pick<Tables["ownerships"]["Row"], "id"> & OwnershipRow)[];
};

export async function loadPileFacts(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
): Promise<PileFacts | { error: string }> {
  const [purchases, readings, ownerships] = await Promise.all([
    supabase.from("purchases").select("purchased_at, deleted_at").eq("user_id", userId).eq("book_id", bookId),
    supabase.from("readings").select("status, started_at, finished_at, deleted_at").eq("user_id", userId).eq("book_id", bookId),
    supabase
      .from("ownerships")
      .select("id, owned_since, disposed_at, deleted_at, declared_at, reopened_after")
      .eq("user_id", userId)
      .eq("book_id", bookId),
  ]);
  const failure = purchases.error ?? readings.error ?? ownerships.error;
  if (failure) {
    console.error("[books] loadPileFacts:", failure.message);
    return { error: GENERIC_ERROR_MESSAGE };
  }
  return {
    purchases: purchases.data ?? [],
    readings: readings.data ?? [],
    ownerships: ownerships.data ?? [],
  };
}

/**
 * L'achat d'un livre DÉJÀ résolu — « Je l'achète » au scan, et « J'achète »
 * depuis la liste d'envies (#384), qui n'a pas de BookInput : la fiche existe.
 * −1 immédiat, effaçable (specs §4.1), et l'envie active du livre se clôt.
 */
export async function purchaseBook(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  purchasedAt: string,
): Promise<{ purchaseId: string } | { error: string }> {
  // Garde du doublon (specs §4.6, §3.3) : un livre DÉJÀ dans la pile ne se
  // rachète pas — ce serait un −2 silencieux. Racheter un déjà-lu reste permis
  // (il n'entre pas dans la pile). On charge les achats + fins du livre et on
  // délègue la décision au prédicat pur, cohérent avec la vue PAL.
  const pileFacts = await loadPileFacts(supabase, userId, bookId);
  if ("error" in pileFacts) return { error: pileFacts.error };
  if (isBookInPile(pileFacts.purchases, pileFacts.readings, pileFacts.ownerships)) {
    return { error: "Ce livre est déjà dans ta PAL." };
  }

  const { data: inserted, error: purchaseError } = await supabase
    .from("purchases")
    .insert({ user_id: userId, book_id: bookId, purchased_at: purchasedAt })
    .select("id")
    .single();
  if (purchaseError) {
    console.error("[books] purchaseBook:", purchaseError.message);
    return { error: GENERIC_ERROR_MESSAGE };
  }

  // Racheter ROUVRE une possession close (#117) — même principe que
  // `recordOwnership` (« je l'avais donné, je le rachète ») : sans ça, la
  // cession primait dans la dérivation et le livre racheté manquait à la pile.
  // APRÈS l'achat, volontairement : réouvrir sans achat inscrit remettrait le
  // livre en pile sur une écriture à moitié faite. Échec absorbé (log seul) :
  // le filet de `derivePileStatus` couvre le rachat des jours SUIVANTS (depuis
  // #162 il exige une acquisition strictement postérieure à la cession) — un
  // rachat le jour même dont cette réouverture échouerait reste hors pile
  // jusqu'au prochain geste d'acquisition, qui rejoue la réouverture.
  const closedOwnership = pileFacts.ownerships.find(
    (ownership) => ownership.deleted_at === null && ownership.disposed_at !== null,
  );
  // En parallèle : la réouverture, la clôture de l'envie et celle de l'emprunt (#164 — on n'emprunte
  // pas ce qu'on possède) sont indépendantes, et toutes non bloquantes.
  await Promise.all([
    closedOwnership
      ? supabase
          .from("ownerships")
          // Un nouvel épisode de possession, ouvert par CET achat : la cession refermée devient sa
          // frontière, les achats d'avant restent à l'épisode clos (#413). Le jour de déclaration ne
          // bouge pas : l'épisode courant, daté par l'achat, ne le lit pas, et l'étagère close le
          // garde pour raconter son histoire — exactement ce que lit le filet (review #424). C'est
          // aussi ce qui distingue un rachat d'une réouverture par déclaration (`planReopeningUndo`).
          .update({ disposed_at: null, reopened_after: closedOwnership.disposed_at })
          .eq("id", closedOwnership.id)
          .eq("user_id", userId)
          .then(({ error }) => {
            if (error) console.error("[books] purchaseBook (réouverture):", error.message);
          })
      : null,
    closeActiveWish(supabase, userId, bookId, { reason: "purchased", purchaseId: inserted.id }),
    closeOpenLoan(supabase, userId, bookId, "acquired"),
  ]);

  revalidatePath("/journal");
  revalidatePath("/bilan");
  revalidatePath("/bibliotheque"); // l'achat fait entrer le livre dans la pile (volet Pile), et sort l'envie
  return { purchaseId: inserted.id };
}

/**
 * L'inverse de `purchaseBook` pour la possession (review #424) : annuler le
 * rachat qui avait rouvert une possession cédée la referme à sa cession — la
 * décision est `planReopeningUndo`. Jamais bloquant, comme la réouverture
 * qu'il défait : l'achat est déjà annulé, un échec ne fait que laisser la
 * possession ouverte (log seul). À appeler AVANT `reopenWishOfUndonePurchase`,
 * qui demande si le livre est encore à soi.
 */
export async function closeReopeningOfUndonePurchase(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
  undonePurchaseDate: string,
): Promise<void> {
  const facts = await loadPileFacts(supabase, userId, bookId);
  if ("error" in facts) return;
  const ownership = facts.ownerships.find((candidate) => candidate.deleted_at === null) ?? null;
  const remainingPurchaseDates = facts.purchases
    .filter((purchase) => purchase.deleted_at === null)
    .map((purchase) => purchase.purchased_at);
  const plan = planReopeningUndo(ownership, remainingPurchaseDates, undonePurchaseDate);
  if (plan === null || ownership === null) return;
  const { error } = await supabase
    .from("ownerships")
    .update({ disposed_at: plan.disposedAt, reopened_after: null })
    .eq("id", ownership.id)
    .eq("user_id", userId)
    .is("disposed_at", null);
  if (error) console.error("[books] closeReopeningOfUndonePurchase:", error.message);
}

/**
 * L'inverse de `purchaseBook` pour l'envie (#384, review #394 I1) : « Je ne l'ai
 * pas acheté » (ou « Annuler » juste après) défait l'achat — l'envie qu'il avait
 * close ne doit pas disparaître avec lui. Si le livre n'est plus à soi, elle se
 * ROUVRE ; s'il l'est encore (une possession déclarée à côté), elle reste close,
 * mais pour la bonne raison (`owned`) et sans pointer un achat supprimé.
 *
 * Jamais bloquant, comme `closeActiveWish` : l'achat est déjà annulé. Une autre
 * envie ouverte entre-temps (index unique) laisse celle-ci close.
 */
export async function reopenWishOfUndonePurchase(
  supabase: SessionSupabaseClient,
  userId: string,
  purchaseId: string,
): Promise<void> {
  const { data: wish, error } = await supabase
    .from("wishlist_items")
    .select("id, book_id")
    .eq("user_id", userId)
    .eq("purchase_id", purchaseId)
    .eq("close_reason", "purchased")
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[wishlist] reopenWishOfUndonePurchase:", error.message);
    return;
  }
  if (!wish) return;

  const facts = await loadPileFacts(supabase, userId, wish.book_id);
  if ("error" in facts) return;
  const stillOwned = isInInventory(facts);
  const { error: updateError } = await supabase
    .from("wishlist_items")
    .update(
      stillOwned
        ? { close_reason: "owned", purchase_id: null }
        : { closed_at: null, close_reason: null, purchase_id: null },
    )
    .eq("id", wish.id)
    .eq("user_id", userId);
  if (updateError && updateError.code !== UNIQUE_VIOLATION) {
    console.error("[wishlist] reopenWishOfUndonePurchase (mise à jour):", updateError.message);
  }
}

/**
 * Le livre-erreur qui était une envie (#384, review #394 I1) : « Retirer de ma
 * bibliothèque » sur un livre sans trace, ou « je me suis trompé » en rafale,
 * défait une acquisition — si elle avait clos une envie (ou si l'envie est
 * encore ouverte), le livre ne disparaît pas : il RETOURNE sur la liste.
 *
 * Le geste d'acquisition est défait (possessions et achats du livre supprimés
 * en douceur — un livre-envie n'en a aucun d'avant : noter une envie exige
 * qu'il soit hors inventaire), l'envie se rouvre, la fiche reste. Un livre LU
 * n'est pas une acquisition erronée : il garde le chemin ordinaire (`none`).
 * Rejouable : un échec à mi-chemin se reprend au tap suivant.
 */
export async function returnBookToWishlist(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
): Promise<"returned" | "none" | { error: string }> {
  const { data: wish, error } = await supabase
    .from("wishlist_items")
    .select("id, closed_at")
    .eq("user_id", userId)
    .eq("book_id", bookId)
    .is("deleted_at", null)
    .or("closed_at.is.null,close_reason.in.(owned,purchased)")
    // L'ouverte d'abord (null en tête), sinon la plus récemment close.
    .order("closed_at", { ascending: false, nullsFirst: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[wishlist] returnBookToWishlist:", error.message);
    return { error: GENERIC_ERROR_MESSAGE };
  }
  if (!wish) return "none";

  const facts = await loadPileFacts(supabase, userId, bookId);
  if ("error" in facts) return facts;
  if (facts.readings.some((reading) => reading.deleted_at === null)) return "none";

  const now = new Date().toISOString();
  const [purchases, ownerships] = await Promise.all([
    supabase.from("purchases").update({ deleted_at: now }).eq("user_id", userId).eq("book_id", bookId).is("deleted_at", null),
    supabase.from("ownerships").update({ deleted_at: now }).eq("user_id", userId).eq("book_id", bookId).is("deleted_at", null),
  ]);
  const undoFailure = purchases.error ?? ownerships.error;
  if (undoFailure) {
    console.error("[wishlist] returnBookToWishlist (acquisition):", undoFailure.message);
    return { error: GENERIC_ERROR_MESSAGE };
  }

  if (wish.closed_at !== null) {
    const { error: reopenError } = await supabase
      .from("wishlist_items")
      .update({ closed_at: null, close_reason: null, purchase_id: null })
      .eq("id", wish.id)
      .eq("user_id", userId);
    if (reopenError) {
      console.error("[wishlist] returnBookToWishlist (réouverture):", reopenError.message);
      return { error: GENERIC_ERROR_MESSAGE };
    }
  }
  return "returned";
}
