import { classifyScannedCode } from "@/lib/resolution/barcode-router";
import { isLoanOpen, type LoanEmbedRow } from "@/lib/loans/open-loan";
import { isWishOpen, type WishEmbedRow } from "@/lib/wishlist/open-wish";
import { isInInventory, type InventoryFacts } from "@/lib/library/derive-library";
import type { Database } from "@/lib/supabase/database.types";
import type { ResolvedBook } from "@/lib/resolution/types";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Le provider « bibliothèque » — issue #10 : AVANT toute la cascade (cache,
 * GCD, BnF, Google Books, Metron), chercher le code dans les livres DÉJÀ
 * enregistrés par l'utilisateur. Rescanner un indé saisi à la main ne doit
 * plus retomber sur « introuvable » : le livre existe, l'app le sait, elle le
 * dit (« tu l'as déjà » — specs §4.2). Bonus : zéro appel externe, zéro quota.
 *
 * Le match suit la règle de la dédup à l'écriture (`findOrCreateBook`) :
 * `(user_id, barcode_raw)` exact. Plus un repli pour les ISBN : le même livre
 * scanné avec puis sans le supplément prix donne deux codes bruts différents —
 * on matche alors sur la colonne `isbn` (l'EAN-13 normalisé), exactement la
 * clé qu'utilise le cache de résolutions (specs §5.1).
 */

type SessionSupabaseClient = Awaited<ReturnType<typeof createServerSupabaseClient>>;

// L'embed `readings` sert au « tu le relis ? » posé AVANT (specs §4.2, #35) :
// l'info « déjà terminé » arrive avec le livre, sans aller-retour de plus.
// Les embeds portent AUSSI les faits d'inventaire (#160) : « déjà dans ta
// bibliothèque » se dérive de la règle partagée (isInInventory), plus jamais
// de la simple existence de la fiche — les deux notions ont divergé en #152.
// Et l'envie active (#384) : « ♡ sur ta liste » au scan, dans la même requête ;
// l'emprunt en cours aussi (#164) : « dans tes emprunts ».
const LIBRARY_BOOK_COLUMNS =
  "title, series_name, issue_number, authors, publisher, page_count, published_date, category, cover_url, barcode_raw, barcode_type, isbn, metadata_source, metadata_source_id, readings (status, started_at, finished_at, deleted_at), purchases (purchased_at, deleted_at), ownerships (owned_since, disposed_at, deleted_at, declared_at, reopened_after), wishlist_items (closed_at, deleted_at), loans (ended_at, deleted_at)";

/**
 * Cherche le code scanné dans la bibliothèque de l'utilisateur. Un livre
 * supprimé en douceur n'est PAS un match : l'utilisateur l'a retiré, le scan
 * repart par la cascade normale (et la dédup d'écriture le ressuscitera s'il
 * le re-enregistre).
 */
/** Le livre trouvé, et de quoi poser « tu le relis ? » AVANT de créer la lecture. */
export type LibraryMatch = {
  book: ResolvedBook;
  /** Au moins une lecture TERMINÉE (active) : rescanner = probablement une relecture. */
  hasFinishedReading: boolean;
  /**
   * Le livre appartient à l'INVENTAIRE (#160) — la règle partagée avec la
   * Biblio. Une fiche connue mais hors inventaire (emprunt lu, cédé) sert au
   * pré-remplissage, en silence : ce n'est pas « ta bibliothèque ».
   */
  isOwned: boolean;
  /** Une envie active (#384) : la feuille l'annonce, « ♡ sur ta liste ». */
  isWished: boolean;
  /** Un emprunt en cours (#164) : la feuille l'annonce, « dans tes emprunts » — jamais « ta bibliothèque ». */
  isLoaned: boolean;
};

export async function findBookInLibrary(
  supabase: SessionSupabaseClient,
  userId: string,
  raw: string,
): Promise<LibraryMatch | null> {
  const code = classifyScannedCode(raw);
  // Code inexploitable : aucun livre n'a pu être enregistré sous lui, inutile
  // de requêter.
  if (code.type === "invalid") return null;
  // TOUJOURS les chiffres normalisés (`code.raw`), jamais le paramètre brut
  // (review #40) : c'est sous cette forme que la résolution stocke
  // `barcode_raw`, et c'est la garantie « 100 % chiffres » qui rend le filtre
  // `or` PostgREST non forgeable.
  const digits = code.raw;
  const ean13 = code.type === "isbn" ? code.ean13 : null;

  let query = supabase.from("books").select(LIBRARY_BOOK_COLUMNS).eq("user_id", userId).is("deleted_at", null);
  // Pour un UPC, le supplément est SIGNIFIANT (numéro, couverture) : match brut uniquement.
  query = ean13 ? query.or(`barcode_raw.eq.${digits},isbn.eq.${ean13}`) : query.eq("barcode_raw", digits);

  const { data, error } = await query.limit(2);
  if (error) {
    // Le provider bibliothèque ne casse jamais le scan : on descend d'un cran
    // (la cascade normale), comme pour toute source en échec (specs §8).
    console.error("[library-lookup] findBookInLibrary:", error.message);
    return null;
  }
  if (!data || data.length === 0) return null;

  // Deux exemplaires possibles (raw + isbn) : le match exact sur le code brut
  // l'emporte — c'est LE livre scanné, pas son jumeau sans supplément.
  const row = data.find((candidate) => candidate.barcode_raw === digits) ?? data[0];
  return toLibraryMatch(row, code.type === "upc" ? "upc" : "isbn");
}

/**
 * Le même livre, relu par son ID (#393) : après « oui, c'est elle », la fiche
 * de l'envie vient de recevoir un code — c'est ELLE qu'on veut relire, son id
 * le dit sans détour, quelle que soit la forme du code (review #396, M2 ; la
 * forme stockée est unique depuis #397).
 */
export async function findLibraryBookById(
  supabase: SessionSupabaseClient,
  userId: string,
  bookId: string,
): Promise<LibraryMatch | null> {
  const { data: row, error } = await supabase
    .from("books")
    .select(LIBRARY_BOOK_COLUMNS)
    .eq("id", bookId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[library-lookup] findLibraryBookById:", error.message);
    return null;
  }
  return row ? toLibraryMatch(row, "isbn") : null;
}

/** Une ligne de `LIBRARY_BOOK_COLUMNS` — ses colonnes et ses embeds (les faits d'inventaire, les envies). */
type LibraryBookRow = Pick<
  Database["public"]["Tables"]["books"]["Row"],
  | "title"
  | "series_name"
  | "issue_number"
  | "authors"
  | "publisher"
  | "page_count"
  | "published_date"
  | "category"
  | "cover_url"
  | "barcode_raw"
  | "barcode_type"
  | "isbn"
  | "metadata_source"
  | "metadata_source_id"
> &
  InventoryFacts & {
    readings: Pick<Database["public"]["Tables"]["readings"]["Row"], "status" | "deleted_at">[] | null;
    wishlist_items: WishEmbedRow[] | null;
    loans: LoanEmbedRow[] | null;
  };

/** `fallbackBarcodeType` : le type à supposer quand la fiche ne le dit pas (saisie ancienne). */
function toLibraryMatch(row: LibraryBookRow, fallbackBarcodeType: "isbn" | "upc"): LibraryMatch {
  return {
    book: {
      title: row.title,
      seriesName: row.series_name,
      issueNumber: row.issue_number,
      // Le livre est déjà en base : son rattachement à une série est l'affaire du lot A (#291).
      seriesRef: null,
      authors: row.authors,
      publisher: row.publisher,
      pageCount: row.page_count,
      publishedDate: row.published_date,
      coverUrl: row.cover_url,
      // La catégorie du livre : le choix (éventuellement corrigé) de
      // l'utilisateur — la meilleure suggestion possible.
      suggestedCategory: row.category,
      source: row.metadata_source,
      sourceId: row.metadata_source_id,
      barcodeType: row.barcode_type ?? fallbackBarcodeType,
      barcode: row.barcode_raw,
      isbn: row.isbn,
    },
    hasFinishedReading: (row.readings ?? []).some(
      (reading) => reading.deleted_at === null && reading.status === "finished",
    ),
    isOwned: isInInventory(row),
    isWished: isWishOpen(row.wishlist_items),
    isLoaned: isLoanOpen(row.loans),
  };
}
