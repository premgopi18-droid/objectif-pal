"use server";

import { revalidatePath } from "next/cache";
import { getSessionOrError } from "@/lib/supabase/server";
import { isValidIsoDate } from "@/lib/dates";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { canonicalBarcode, RAW_BARCODE_PATTERN } from "@/lib/resolution/barcode-router";
import {
  recordOwnership,
  recordOwnedPastReading,
  recordPastReading,
  recordPurchase,
  type BookInput,
  type ScanActionResult,
} from "@/lib/books/actions";
import { isHouseCoverPhotoUrl, isOwnHouseCoverPhotoUrl, isSharedCoverUrl } from "@/lib/books/cover-photo";
import { isKnownCoverImageUrl } from "@/lib/books/cover-repair";
import type { JournalActionResult } from "@/lib/books/journal-actions";
import { recordLoan } from "@/lib/books/loan-actions";
import { datesReadBy, loanDetailsReadBy, PURCHASE_NEEDS_DATE_MESSAGE, type CaptureDates, type ScanIntent } from "@/lib/books/scan-inbox";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { LoanDetails } from "@/lib/loans/lender";
import { validateLoanDetails } from "@/lib/loans/loan-details";

/**
 * La boîte de finition (#101 lot C) — le corollaire de « la rafale ne s'arrête
 * jamais ». Un scan qui ne se résout pas n'est pas un échec : il est CAPTÉ ici
 * avec son intention, et finalisé plus tard.
 *
 * Ces actions ne touchent jamais au barème : finaliser un élément rejoue
 * exactement les gestes de #101 lot B (`recordOwnership` / `recordPastReading`),
 * qui n'atteignent pas le moteur de score.
 */

/** Ce que la rafale capte quand elle n'a pas pu créer le livre. */
export type ScanInboxCapture = {
  barcodeRaw: string | null;
  barcodeType: "isbn" | "upc" | null;
  /** La couverture trouvée malgré l'identification ratée, ou la photo prise. */
  coverUrl: string | null;
  /**
   * Ce que la cascade a trouvé de partiel — un brouillon pour pré-remplir la
   * finition. Typé `Json` (et non `Record<string, unknown>`) : c'est ce que la
   * colonne jsonb accepte, et ça interdit d'y glisser une valeur non
   * sérialisable qui casserait à l'écriture.
   */
  resolvedMetadata: Json | null;
  intent: ScanIntent;
  /** La source et l'échéance de la session (#439) — seules celles que l'intention lit sont gardées. */
  loan: LoanDetails;
} & CaptureDates;

const validateCaptureDates = (capture: ScanInboxCapture): string | null => {
  if (capture.ownedSince !== null && !isValidIsoDate(capture.ownedSince)) return "Date d'acquisition invalide.";
  if (capture.finishedAt !== null && !isValidIsoDate(capture.finishedAt)) return "Date de fin invalide.";
  if (capture.borrowedAt !== null && !isValidIsoDate(capture.borrowedAt)) return "Date d'emprunt invalide.";
  return null;
};

/**
 * Capter un scan à finaliser. Rend `duplicate: true` quand le même code est
 * DÉJÀ en attente : en rafale on repasse forcément sur des livres, et ça ne
 * doit produire ni doublon ni interruption — juste un signal doux.
 */
export async function addToScanInbox(
  capture: ScanInboxCapture,
): Promise<{ ok: true; id: string | null; duplicate: boolean } | { ok: false; error: string }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const invalidDate = validateCaptureDates(capture);
  if (invalidDate) return { ok: false, error: invalidDate };
  // La base l'impose aussi (`scan_inbox_identifiable`), mais le message est
  // plus clair ici : sans code ni photo, il ne resterait rien à identifier.
  if (capture.barcodeRaw === null && capture.coverUrl === null) {
    return { ok: false, error: "Sans code-barres, une photo est nécessaire." };
  }
  // Un achat a TOUJOURS une date (#120) — la rafale l'envoie (session, défaut
  // aujourd'hui) ; sans elle, la finition ne saurait pas dater le malus.
  if (capture.intent === "purchase" && capture.ownedSince === null) {
    return { ok: false, error: PURCHASE_NEEDS_DATE_MESSAGE };
  }
  // La cover_url soumise doit venir d'un endroit connu (#180) : soit une photo
  // maison DU DOSSIER DE L'APPELANT (le bucket est public — sans cette garde,
  // on pourrait référencer la photo d'un autre en la rejouant depuis un
  // export), soit un hôte de couvertures de la cascade (« image oui, infos
  // non »). Tout le reste est refusé — c'est une URL forgée.
  if (capture.coverUrl !== null) {
    // Une copie du pool partagé (#278) est chez nous mais dans le dossier
    // commun : acceptée, c'est le défaut au scan d'un code sans image.
    const acceptable = isHouseCoverPhotoUrl(capture.coverUrl)
      ? isOwnHouseCoverPhotoUrl(capture.coverUrl, user.id) || isSharedCoverUrl(capture.coverUrl)
      : isKnownCoverImageUrl(capture.coverUrl);
    if (!acceptable) {
      return { ok: false, error: GENERIC_ERROR_MESSAGE };
    }
  }

  // Le code brut du scan, et rien d'autre (review #398, N2) : la normalisation
  // ne doit pas faire d'une saisie forgée un code vide ou tronqué.
  if (capture.barcodeRaw !== null && !RAW_BARCODE_PATTERN.test(capture.barcodeRaw)) {
    return { ok: false, error: "Le code-barres est invalide." };
  }
  // La forme stockée du code (#397) : la dédup de la boîte et l'écriture voient la même.
  const barcodeRaw = capture.barcodeRaw === null ? null : canonicalBarcode(capture.barcodeRaw);
  if (barcodeRaw !== null) {
    const { data: existing, error } = await supabase
      .from("scan_inbox")
      .select("id")
      .eq("user_id", user.id)
      .eq("barcode_raw", barcodeRaw)
      .eq("status", "pending")
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      console.error("[scan-inbox] addToScanInbox:", error.message);
      return { ok: false, error: GENERIC_ERROR_MESSAGE };
    }
    if (existing) return { ok: true, id: existing.id, duplicate: true };
  }

  const storedDates = datesReadBy(capture.intent, capture);
  // Les mêmes gardes que le geste qui les rejouera (#439) : une capture forgée ne stocke pas une source invalide.
  const storedLoan = validateLoanDetails(loanDetailsReadBy(capture.intent, capture.loan), storedDates.borrowedAt);
  if ("error" in storedLoan) return { ok: false, error: storedLoan.error };
  const { data: inserted, error } = await supabase
    .from("scan_inbox")
    .insert({
      user_id: user.id,
      barcode_raw: barcodeRaw,
      barcode_type: capture.barcodeType,
      cover_url: capture.coverUrl,
      resolved_metadata: capture.resolvedMetadata,
      intent: capture.intent,
      // Seules les dates que l'intention rejouera (#164, review #427 N6) : la base ne
      // contraint pas la paire intention/date, la capture le garantit.
      owned_since: storedDates.ownedSince,
      finished_at: storedDates.finishedAt,
      borrowed_at: storedDates.borrowedAt,
      lender_kind: storedLoan.lender.kind,
      lender_name: storedLoan.lender.name,
      due_at: storedLoan.dueAt,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[scan-inbox] addToScanInbox:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  // PAS de `revalidatePath("/")` ici, volontairement : `/` est l'écran sur
  // lequel on se trouve en pleine rafale, et capter un livre déclencherait un
  // rendu serveur de cet écran à chaque scan non résolu — des dizaines par
  // étagère, pendant que la caméra tourne. La pastille de `/` n'a pas besoin
  // d'être juste PENDANT la session (la rafale tient son propre compteur, en
  // local) : elle sert à ne pas oublier la boîte en revenant, et le compteur
  // est alors recalculé au chargement de la page.
  revalidatePath("/finition");
  return { ok: true, id: inserted.id, duplicate: false };
}

/**
 * Finaliser un élément : créer le livre et appliquer l'INTENTION captée au
 * scan. L'utilisateur a déjà dit ce qu'il voulait — on ne le redemande pas.
 *
 * Idempotence : la ligne ne passe à `completed` que si elle était `pending`
 * (le `.eq("status", "pending")` filtre la mise à jour). Deux soumissions
 * concurrentes créeraient au pire deux livres — mais `findOrCreateBook`
 * déduplique déjà sur `barcode_raw`, donc en pratique le second geste
 * réutilise le premier livre.
 */
export async function completeScanInboxItem(itemId: string, input: BookInput): Promise<ScanActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const { data: item, error: readError } = await supabase
    .from("scan_inbox")
    .select("id, intent, owned_since, finished_at, borrowed_at, lender_kind, lender_name, due_at, status")
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) {
    console.error("[scan-inbox] completeScanInboxItem:", readError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!item) return { ok: false, error: "Élément introuvable." };
  if (item.status === "completed") return { ok: false, error: "Cet élément est déjà finalisé." };

  const result = await replayIntent(item, input);
  if (!result.ok) return result;

  const { error: updateError } = await supabase
    .from("scan_inbox")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .eq("status", "pending");
  if (updateError) {
    // Le livre EXISTE déjà (le geste a réussi) : on ne fait pas échouer
    // l'utilisateur pour une ligne de suivi. L'élément restera en attente et
    // sera re-finalisable — `findOrCreateBook` réutilisera le même livre.
    console.error("[scan-inbox] completeScanInboxItem (marquage):", updateError.message);
  }

  revalidatePath("/");
  revalidatePath("/finition");
  return result;
}

/**
 * On rejoue EXACTEMENT les gestes du scan — pas une écriture parallèle : toutes
 * leurs gardes (doublon de pile, lecture en cours, dates) valent ici. Exhaustif
 * par construction : une intention de plus sans geste casse le build.
 */
type StoredCapture = Pick<
  Database["public"]["Tables"]["scan_inbox"]["Row"],
  "intent" | "owned_since" | "finished_at" | "borrowed_at" | "lender_kind" | "lender_name" | "due_at"
>;

async function replayIntent(item: StoredCapture, input: BookInput): Promise<ScanActionResult> {
  const lender = { kind: item.lender_kind, name: item.lender_name };
  switch (item.intent) {
    case "own":
      return recordOwnership(input, item.owned_since);
    case "own_read":
      // Possédé ET lu — les deux, comme en rafale (§4.13) : la boîte rejoue
      // l'intention à l'identique, sans la réinterpréter.
      return recordOwnedPastReading(input, item.finished_at);
    case "read":
      // L'emprunt lu (#113) : lu, jamais possédé — aucune possession fabriquée.
      return recordPastReading(input, item.finished_at, undefined, lender);
    case "purchase":
      // Le retour de librairie (#120) : l'achat daté, malus compris. La date
      // vit dans owned_since (une acquisition) — exigée à la capture.
      return item.owned_since === null
        ? { ok: false, error: PURCHASE_NEEDS_DATE_MESSAGE }
        : recordPurchase(input, item.owned_since);
    case "loan":
      // Le retour de médiathèque (#164) : emprunté, pas commencé — hors pile, hors barème.
      return recordLoan(input, item.borrowed_at, { lender, dueAt: item.due_at });
  }
}

/** La borne de l'écart groupé (#258) — même esprit que MAX_BULK_BOOKS : un lot n'est pas un import. */
const MAX_DISMISS_ITEMS = 100;

/**
 * Écarter PLUSIEURS éléments d'un coup (#258) — la fin de rafale qui balaie
 * les scans ratés. Même sémantique que le geste unitaire : suppression douce
 * (§7, rien n'est effacé), photos non touchées. UN seul UPDATE `in(ids)`
 * scopé `user_id` — atomique gratuitement ; le `count` dit combien ont
 * réellement basculé (des lignes déjà traitées entre-temps ne comptent pas),
 * le client annonce l'écart sans inventer lesquels.
 */
export async function dismissScanInboxItems(
  itemIds: string[],
): Promise<{ ok: true; dismissed: number } | { ok: false; error: string }> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const ids = [...new Set(itemIds)];
  if (ids.length === 0) return { ok: false, error: "Aucun élément sélectionné." };
  if (ids.length > MAX_DISMISS_ITEMS) {
    return { ok: false, error: `Pas plus de ${MAX_DISMISS_ITEMS} éléments à la fois.` };
  }

  const { error, count } = await supabase
    .from("scan_inbox")
    .update({ deleted_at: new Date().toISOString() }, { count: "exact" })
    .in("id", ids)
    .eq("user_id", user.id)
    .is("deleted_at", null);
  if (error) {
    console.error("[scan-inbox] dismissScanInboxItems:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath("/");
  revalidatePath("/finition");
  return { ok: true, dismissed: count ?? 0 };
}

/** Écarter un élément — scan raté, livre de quelqu'un d'autre. Suppression douce (§7). */
export async function dismissScanInboxItem(itemId: string): Promise<JournalActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Authentification requise." };
  const { supabase, user } = session;

  const { error, count } = await supabase
    .from("scan_inbox")
    .update({ deleted_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null);
  if (error) {
    console.error("[scan-inbox] dismissScanInboxItem:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: "Élément introuvable." };

  revalidatePath("/");
  revalidatePath("/finition");
  return { ok: true };
}
