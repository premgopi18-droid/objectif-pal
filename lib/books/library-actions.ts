"use server";

import { revalidatePath } from "next/cache";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import { getSessionOrError } from "@/lib/supabase/server";
import type { BookCategory } from "@/lib/scoring/types";
import {
  isValidCategory,
  prepareBookEdit,
  UNKNOWN_CATEGORY_MESSAGE,
  type BookEditInput,
  type BookEditPayload,
} from "@/lib/books/book-edit";
import type { SeriesAlignProposal } from "@/lib/books/series-align";
import { userFacingSqlError } from "@/lib/supabase/user-facing-sql-error";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { findOrCreateSeriesId } from "@/lib/series/link";
import { returnBookToWishlist } from "@/lib/books/book-writes";

/** « Retirer » d'un livre-erreur : `backToWishlist` dit qu'il est retourné sur la liste d'envies (#384). */
export type RemoveBookResult = { ok: true; backToWishlist: boolean } | { ok: false; error: string };

/**
 * « Retirer de la bibliothèque » (issue #49) — suppression douce du LIVRE
 * SEUL, pas de cascade : ses lectures et achats restent intacts en base mais
 * disparaissent de toutes les vues, car chaque surface filtre (ou part de)
 * `books.deleted_at` — le bilan le faisait déjà, le journal l'a rejoint avec
 * cette issue. 100 % réversible : RESCANNER le livre le ressuscite avec tout
 * son historique (résurrection #10, `mergeBookFieldsOnRescan`), photo de
 * couverture comprise (l'objet Storage n'est pas touché — rien n'est jamais
 * effacé, specs §7).
 *
 * Sauf le livre-envie (#384, review #394 I1) : si l'acquisition défaite avait
 * clos une envie, le livre retourne sur la liste au lieu de disparaître
 * (`returnBookToWishlist`) — l'envie ne se perd jamais en silence.
 */
export async function softDeleteBook(bookId: string): Promise<RemoveBookResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const wishReturn = await returnBookToWishlist(session.supabase, session.user.id, bookId);
  if (typeof wishReturn === "object") return { ok: false, error: wishReturn.error };
  if (wishReturn === "returned") {
    revalidatePath("/bibliotheque");
    revalidatePath("/journal");
    revalidatePath("/bilan");
    return { ok: true, backToWishlist: true };
  }

  const { error, count } = await session.supabase
    .from("books")
    .update({ deleted_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", bookId)
    .eq("user_id", session.user.id)
    .is("deleted_at", null);
  if (error) {
    console.error("[library] softDeleteBook:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: "Livre introuvable." };

  // La possession fabriquée d'un livre-erreur fait partie de l'erreur (#158,
  // vu en prod) : la laisser ACTIVE faisait dire « déjà possédé » au rescan
  // (résurrection #10 + garde de pile). Clôture DOUCE, comme tout (§7) —
  // jamais bloquante : le filet de dérivation tolère l'incohérence résiduelle.
  const { error: ownershipError } = await session.supabase
    .from("ownerships")
    .update({ deleted_at: new Date().toISOString() })
    .eq("book_id", bookId)
    .eq("user_id", session.user.id)
    .is("deleted_at", null);
  if (ownershipError) console.error("[library] softDeleteBook (possession):", ownershipError.message);

  // Ses envies closes aussi (#384 — une ouverte, ou close par l'acquisition, a
  // pris le chemin du retour ci-dessus) : rien ne reviendrait en douce à la
  // résurrection du livre par un rescan.
  const { error: wishError } = await session.supabase
    .from("wishlist_items")
    .update({ deleted_at: new Date().toISOString() })
    .eq("book_id", bookId)
    .eq("user_id", session.user.id)
    .is("deleted_at", null);
  if (wishError) console.error("[library] softDeleteBook (envie):", wishError.message);
  // Ses emprunts aussi (#164) : la résurrection de la fiche par un rescan n'en ramènerait aucun en douce.
  const { error: loanError } = await session.supabase
    .from("loans")
    .update({ deleted_at: new Date().toISOString() })
    .eq("book_id", bookId)
    .eq("user_id", session.user.id)
    .is("deleted_at", null);
  if (loanError) console.error("[library] softDeleteBook (emprunt):", loanError.message);

  // Le livre disparaît de PARTOUT : toutes les surfaces qui le montrent. Depuis
  // la refonte #64, la Pile est un volet de /bibliotheque et les Stats un volet
  // de /bilan — revalider ces deux routes couvre leurs deux volets.
  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  revalidatePath("/bilan");
  return { ok: true, backToWishlist: false };
}

/**
 * Corriger la catégorie d'un livre (#101 lot C — la correction inline de la
 * rafale ; #100 la généralisera à toute la fiche).
 *
 * C'est le seul champ qu'on corrige en un tap, et pour une raison précise :
 * **la catégorie détermine les points** (§3). Une BD classée manga, c'est 2
 * points au lieu de 1 — donc un bilan d'antenne faux. Le rescan la corrigeait
 * déjà, mais un livre saisi à la main n'a pas de code-barres à rescanner, et
 * en rafale on ne s'arrête pas pour la vérifier.
 *
 * Conséquence ASSUMÉE : corriger la catégorie change les points des lectures
 * PASSÉES de ce livre — le score est toujours dérivé, jamais stocké (§7). Le
 * bilan corrigé est le bon : c'était une erreur de saisie.
 */
export async function updateBookCategory(bookId: string, category: BookCategory): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  // Validation serveur, par le prédicat PARTAGÉ : la valeur vient du client,
  // et elle pèse sur le score.
  if (!isValidCategory(category)) return { ok: false, error: UNKNOWN_CATEGORY_MESSAGE };

  return writeBookFields(session, bookId, { category }, "updateBookCategory");
}

/**
 * L'édition complète d'une fiche (issue #100) — le geste qui manquait aux
 * livres **saisis à la main** : sans code-barres, ils n'ont pas de rescan pour
 * se corriger, et leur fiche restait fausse pour toujours (§4.12).
 *
 * Ce qu'elle ne touche PAS, volontairement : `barcode_raw`, `barcode_type`,
 * `barcode_prefix`, `metadata_source`, `metadata_source_id`. C'est le pont de
 * re-résolution (§7) — le modifier à la main le casserait en silence. Le
 * rescan, lui, continue de rafraîchir les métadonnées (§4.2).
 *
 * La validation vit dans `prepareBookEdit` (pure, testée) : la même règle vaut
 * ici et à l'écran, sans être écrite deux fois.
 *
 * Depuis #257, le retour porte aussi la PROPOSITION d'alignement de série :
 * quand la fiche sauvée appartient à une série dont d'AUTRES tomes ont une
 * autre catégorie, on renvoie leur compte — c'est le serveur qui compte, pas
 * la Biblio affichée : elle ne montre que l'inventaire, et les emprunts lus
 * de la même série lui échappent. Un échec de CE comptage ne fait jamais
 * échouer l'enregistrement (la fiche est sauvée, la proposition est un bonus).
 *
 * Le comptage ne s'ajoute plus à l'écriture (#333, item 12-c) : il n'est fait que
 * si la catégorie a CHANGÉ (`categoryChanged`, que seul le formulaire sait —
 * c'est la seule édition qui propose quelque chose, review #261), et il part
 * EN MÊME TEMPS que l'écriture : il exclut le livre édité, donc ne dépend pas
 * d'elle. Une édition des pages ne paie plus de comptage ; une correction de
 * catégorie attend le plus lent des deux au lieu de leur somme. Le drapeau ne fait
 * que décider d'une lecture bonus scopée à l'utilisateur, jamais d'une écriture ;
 * absent (une Server Action est un endpoint public), il vaut « pas de comptage ».
 */
export async function updateBookDetails(
  bookId: string,
  input: BookEditInput,
  options?: { categoryChanged?: boolean },
): Promise<{ ok: true; seriesAlign: SeriesAlignProposal | null } | { ok: false; error: string }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const prepared = prepareBookEdit(input);
  if (!prepared.ok) return { ok: false, error: prepared.error };

  // Le lien au référentiel de séries (#291) suit le nom saisi : une série
  // nommée est rattachée (trouvée ou créée), une série effacée est détachée.
  // Jamais bloquant — la fiche est sauvée même si le référentiel tousse.
  const seriesId = await findOrCreateSeriesId(session.supabase, {
    seriesName: prepared.payload.series_name,
    category: prepared.payload.category,
  });
  const [written, seriesAlign] = await Promise.all([
    writeBookFields(session, bookId, { ...prepared.payload, series_id: seriesId }, "updateBookDetails"),
    // Le bonus ne rejette jamais : un rejet ferait échouer `Promise.all` —
    // « serveur injoignable » sur une fiche pourtant sauvée, et l'erreur propre
    // de l'écriture masquée (review #416).
    options?.categoryChanged === true
      ? findSeriesAlignProposal(session, bookId, prepared.payload, seriesId).catch((error: unknown) => {
          console.error("[library] findSeriesAlignProposal:", error);
          return null;
        })
      : null,
  ]);
  if (!written.ok) return written;

  return { ok: true, seriesAlign };
}

/**
 * Le comptage de la divergence de série (#257) — les AUTRES livres de
 * l'utilisateur reliés à la même série du référentiel (#291 : la clé du lot
 * est `series_id`, plus une égalité de texte) avec une autre catégorie.
 * `null` = rien à proposer.
 */
async function findSeriesAlignProposal(
  session: NonNullable<Awaited<ReturnType<typeof getSessionOrError>>>,
  bookId: string,
  payload: BookEditPayload,
  seriesId: string | null,
): Promise<SeriesAlignProposal | null> {
  if (seriesId === null || payload.series_name === null) return null;

  const { count, error } = await session.supabase
    .from("books")
    .select("id", { count: "exact", head: true })
    .eq("user_id", session.user.id)
    .eq("series_id", seriesId)
    .neq("id", bookId)
    .neq("category", payload.category)
    .is("deleted_at", null);
  if (error) {
    console.error("[library] findSeriesAlignProposal:", error.message);
    return null;
  }
  if (!count) return null;

  return { seriesId, seriesName: payload.series_name, category: payload.category, divergentCount: count };
}

/**
 * Numéroter un tome depuis la fiche série (lot B, §4.17 « geste 2 ») : le
 * même chemin d'écriture que l'édition de fiche, réduit à `issue_number`. Le
 * numéro est canonisé (« Tome 02 » → « 2 ») ; un texte qui n'en est pas un
 * est refusé plutôt qu'écrit — la progression ne doit jamais lire du faux.
 */
export async function setVolumeNumber(
  bookId: string,
  rawNumber: string,
): Promise<{ ok: true; issueNumber: string } | { ok: false; error: string }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const issueNumber = parseVolumeNumber(rawNumber);
  if (issueNumber === null) return { ok: false, error: "Ce n'est pas un numéro de tome." };

  const written = await writeBookFields(session, bookId, { issue_number: issueNumber }, "setVolumeNumber");
  if (!written.ok) return written;
  return { ok: true, issueNumber };
}

/**
 * Appliquer la catégorie à TOUTE la série (#257) — le lot implicite : pas de
 * cases à cocher, la série EST la sélection. UN seul UPDATE scopé user sur
 * les livres au même `series_name` et à la catégorie différente — le compte
 * RÉEL est renvoyé (entre la proposition et le tap, un autre onglet a pu
 * bouger), c'est lui que le client annonce.
 *
 * Les mois clos suivent tout seuls : le trigger `books_bump_fact_version`
 * couvre `update of category` (migration 20260815160000) → la version des
 * faits bouge → `syncMonthlyReports` rejoue les bilans matérialisés à la
 * prochaine visite du Bilan — les bilans comparés du cercle (§4.14) restent
 * justes sans job manuel.
 */
export async function applyCategoryToSeries(
  seriesId: string,
  category: BookCategory,
): Promise<{ ok: true; updated: number } | { ok: false; error: string }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  if (!isValidCategory(category)) return { ok: false, error: UNKNOWN_CATEGORY_MESSAGE };
  if (!seriesId) return { ok: false, error: "La série est introuvable." };

  const { error, count } = await session.supabase
    .from("books")
    .update({ category }, { count: "exact" })
    .eq("user_id", session.user.id)
    .eq("series_id", seriesId)
    .neq("category", category)
    .is("deleted_at", null);
  if (error) {
    console.error("[library] applyCategoryToSeries:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  // Mêmes surfaces que writeBookFields : la catégorie change les points des
  // lectures passées de ces tomes (le score est dérivé, jamais stocké — §7).
  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  revalidatePath("/bilan");
  return { ok: true, updated: count ?? 0 };
}

/**
 * Fusionner un doublon dans un livre conservé (issue #100, second volet).
 *
 * Tout le travail vit dans la fonction SQL `merge_books` — et c'est délibéré :
 * la fusion re-pointe des faits dans trois tables puis supprime un livre. À
 * moitié faite, elle laisserait des lectures rattachées à un livre effacé ou
 * deux possessions actives violant l'index unique. En SQL, le corps entier est
 * **une transaction** : tout ou rien.
 *
 * La fonction vérifie elle-même que les deux livres appartiennent à l'appelant
 * (elle est `security definer`, donc hors RLS) et refuse deux codes-barres
 * différents. Les messages qu'elle lève sont écrits pour être montrés.
 */
export async function mergeBooks(keepBookId: string, mergeBookId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };

  const { error } = await session.supabase.rpc("merge_books", {
    keep_book_id: keepBookId,
    merge_book_id: mergeBookId,
  });
  if (error) {
    console.error("[library] mergeBooks:", error.message);
    return { ok: false, error: userFacingSqlError(error.code, error.message) };
  }

  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  revalidatePath("/bilan");
  return { ok: true };
}

/**
 * L'écriture partagée des deux gestes ci-dessus : mêmes gardes (le livre
 * t'appartient et n'est pas supprimé), mêmes revalidations.
 *
 * ⚠️ Les revalidations couvrent le **bilan et le journal**, pas seulement la
 * Biblio : changer une catégorie change les points des lectures PASSÉES de ce
 * livre (le score est toujours dérivé, jamais stocké — §7). C'est assumé : le
 * bilan corrigé est le bon, c'était une erreur de saisie.
 */
async function writeBookFields(
  session: NonNullable<Awaited<ReturnType<typeof getSessionOrError>>>,
  bookId: string,
  fields: Partial<BookEditPayload> & { series_id?: string | null },
  label: string,
): Promise<JournalActionResult> {
  const { error, count } = await session.supabase
    .from("books")
    .update(fields, { count: "exact" })
    .eq("id", bookId)
    .eq("user_id", session.user.id)
    .is("deleted_at", null);
  if (error) {
    console.error(`[library] ${label}:`, error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: "Livre introuvable." };

  revalidatePath("/bibliotheque");
  revalidatePath("/journal");
  revalidatePath("/bilan");
  return { ok: true };
}
