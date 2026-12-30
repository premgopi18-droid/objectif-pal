import type { ManualEntryInitialValues } from "@/components/scan/manual-entry-form";
import type { BookInput } from "@/lib/books/actions";
import { displayableIssueNumber } from "@/lib/books/format";
import type { LibraryMatch } from "@/lib/books/library-lookup";
import type { CodelessMatch } from "@/lib/books/match-codeless";
import type { IssueCandidate, ResolvedBook, ScanLookupResult, SeriesCandidate } from "@/lib/resolution/types";
import type { BookCategory } from "@/lib/scoring/types";
import type { SheetWishOrigin } from "@/lib/wishlist/copy";

/**
 * Les étapes du parcours d'un livre (`useBookFlow`) et la décision qui suit
 * une réponse de la cascade — pure, testée sans DOM ni réseau.
 */

/** La saisie manuelle — le filet ultime, avec ce qu'on sait déjà du livre. */
export type ManualStep = {
  step: "manual";
  scannedCode: string | null;
  // suggestedCoverUrl : la chaîne couverture a abouti malgré l'identification
  // ratée (#55) — le formulaire l'affiche et explique le « image oui, infos non ».
  suggestedCoverUrl?: string | null;
  /** Ce que le catalogue savait du livre (#383) : un brouillon, écrasable. */
  initialValues?: ManualEntryInitialValues;
};

export type SheetStep = {
  step: "sheet";
  book: ResolvedBook;
  scannedCode: string | null;
  error?: string;
  // isInLibrary : le livre vient de la bibliothèque de l'utilisateur (issue
  // #10) — la feuille l'annonce, « tu l'as déjà ». wasFinished : il a déjà été
  // TERMINÉ — la question « tu le relis ? » se pose AVANT de créer (§4.2, #35).
  isInLibrary?: boolean;
  wasFinished?: boolean;
  isOwned?: boolean;
  /** Une envie active (#384) : « ♡ sur ta liste ». */
  isWished?: boolean;
  /** Un emprunt en cours (#164) : « dans tes emprunts ». */
  isLoaned?: boolean;
  // coverPending (#332 item 3) : l'identité est là, l'image arrive — la feuille
  // s'affiche avec le placeholder, la vignette se pose quand la seconde phase répond.
  coverPending?: boolean;
  /**
   * Une envie ou un emprunt SANS code qui ressemble au livre (#393, #426) : la
   * feuille demande « c'est elle ? » / « c'est lui ? » — UNE proposition à la
   * fois, par construction. `attaching` : la réponse « oui » est en vol — les
   * gestes attendent, sinon ils créeraient la seconde fiche qu'on évite.
   */
  codelessMatch?: CodelessMatch & { attaching?: boolean };
};

export type BookFlowState =
  // L'écran d'accueil de la porte (le viseur, la recherche) : le parcours est au repos.
  | { step: "idle"; notice?: string }
  // `code` nul : une série choisie dans le catalogue, il n'y a pas de code à montrer.
  // `manualFallback` : la porte de sortie « Saisie manuelle » pendant l'attente.
  | { step: "loading"; code: string | null; manualFallback: ManualStep }
  | SheetStep
  // `scannedCode` nul : la série vient du catalogue, aucun préfixe n'a été scanné.
  | { step: "pick-issue"; seriesName: string; issues: IssueCandidate[]; scannedCode: string | null }
  | { step: "pick-series"; candidates: SeriesCandidate[]; scannedCode: string }
  | ManualStep;
// Plus d'étape « done » (fluidité #332, item 6) : un geste enregistré ramène
// À LA PORTE tout de suite, le toast porte la confirmation et « Changer la
// couverture » (#275) ; « Annuler » un achat vit à la Pile (« Je ne l'ai pas
// acheté »), où il était déjà.

/** Le brouillon de la saisie manuelle tiré de ce qu'on sait déjà d'un livre (un résultat du catalogue, un numéro GCD). */
export const manualValuesOf = (book: ResolvedBook): ManualEntryInitialValues => ({
  title: book.title ?? undefined,
  seriesName: book.seriesName,
  issueNumber: book.issueNumber,
  authors: book.authors,
  publisher: book.publisher,
  pageCount: book.pageCount,
  publishedDate: book.publishedDate,
});

/**
 * L'étape qui suit la réponse de `/api/lookup/[code]`, et si l'image arrive en
 * seconde phase (`?defer=cover`, #332 item 3). `fallback` : ce qu'on savait
 * déjà du livre d'où vient le code (un résultat du catalogue, un numéro GCD
 * relu par son ISBN — #383) : introuvable pour la cascade, il ouvre la feuille
 * sur ce savoir, jamais une saisie vide.
 */
export function stepAfterLookup(
  result: ScanLookupResult,
  code: string,
  fallback?: ResolvedBook,
): { state: BookFlowState; awaitsCover: boolean } {
  switch (result.kind) {
    case "resolved":
      return {
        state: {
          step: "sheet",
          book: result.book,
          scannedCode: code,
          coverPending: result.coverPending === true,
          ...(result.codelessMatch ? { codelessMatch: result.codelessMatch } : {}),
        },
        awaitsCover: result.coverPending === true,
      };
    case "in-library":
      // scannedCode: null — la feuille retombe sur book.barcode (le
      // barcode_raw STOCKÉ) : la dédup d'écriture matche à coup sûr. Passer
      // le code fraîchement scanné créerait un doublon quand le match vient
      // du repli ISBN (supplément prix scanné ou non — review #40).
      return {
        state: {
          step: "sheet",
          book: result.book,
          scannedCode: null,
          isInLibrary: true,
          wasFinished: result.hasFinishedReading,
          isOwned: result.isOwned,
          isWished: result.isWished === true,
          isLoaned: result.isLoaned === true,
        },
        awaitsCover: false,
      };
    case "pick-issue":
      return { state: { step: "pick-issue", seriesName: result.seriesName, issues: result.issues, scannedCode: code }, awaitsCover: false };
    case "pick-series":
      return { state: { step: "pick-series", candidates: result.candidates, scannedCode: code }, awaitsCover: false };
    case "not-found":
    case "invalid": {
      if (fallback) {
        // L'image de la cascade comble un résultat sans couverture, en seconde
        // phase si elle est différée.
        const foundCoverUrl = result.kind === "not-found" ? result.coverUrl : null;
        const coverUrl = fallback.coverUrl ?? foundCoverUrl;
        const coverPending = coverUrl === null && result.kind === "not-found" && result.coverPending === true;
        return {
          state: { step: "sheet", book: { ...fallback, coverUrl }, scannedCode: fallback.barcode ?? code, coverPending },
          awaitsCover: coverPending,
        };
      }
      if (result.kind === "not-found") {
        // Le filet ultime — avec, parfois, la couverture quand même (#55),
        // qui arrive en seconde phase quand elle est différée.
        return {
          state: { step: "manual", scannedCode: code, suggestedCoverUrl: result.coverUrl },
          awaitsCover: result.coverPending === true,
        };
      }
      // invalid : un code inexploitable ne mérite pas d'être gardé.
      return { state: { step: "manual", scannedCode: null }, awaitsCover: false };
    }
  }
}

/**
 * « Oui, c'est elle / lui » confirmé par le serveur (#393, #426) : la feuille se
 * rouvre sur le livre de l'envie ou de l'emprunt, exactement comme si le scan
 * l'avait trouvé dans la bibliothèque — ses faits, son titre, son code. Sans image à lui, il prend
 * celle du scan, arrivée entre-temps ou pas (review #396, N3) : le geste la
 * lui posera (le serveur ne comble qu'un trou) ; encore en route, elle reste
 * attendue.
 */
export function stepAfterCodelessAttach(previous: SheetStep, match: LibraryMatch, code: string): SheetStep {
  const { state } = stepAfterLookup({ kind: "in-library", ...match }, code);
  if (state.step !== "sheet") return previous; // in-library rend toujours une feuille
  const coverUrl = match.book.coverUrl ?? previous.book.coverUrl;
  return { ...state, book: { ...state.book, coverUrl }, coverPending: previous.coverPending === true && coverUrl === null };
}

/**
 * Le toast ne dit « il était déjà dans ta bibliothèque » que d'un livre qui y
 * ÉTAIT (#160 : la bibliothèque est l'inventaire, pas l'existence d'une fiche ;
 * review #432, S3). Une feuille qui l'a trouvé hors inventaire — l'emprunt ou
 * l'envie, rapprochés (#426, #393) ou par leur code — ne le dit jamais ; une
 * feuille de scan s'en remet au serveur, qui a pu trouver la fiche entre-temps.
 */
export const toastSaysAlreadyInLibrary = (sheet: SheetStep | null, bookAlreadyExisted: boolean): boolean =>
  bookAlreadyExisted && (sheet?.isInLibrary !== true || sheet.isOwned === true);

/**
 * Le titre proposé par la feuille : celui du livre, sinon la série et son
 * numéro. Sans numéro affichable (dont le « [nn] » GCD, issue #58) : la série
 * seule — jamais de « #[nn] » ni de « #? » qui partirait en base dans le titre.
 */
export function defaultTitleOf(book: ResolvedBook): string {
  if (book.title) return book.title;
  if (!book.seriesName) return "";
  const issueNumber = displayableIssueNumber(book.issueNumber);
  return issueNumber ? `${book.seriesName} #${issueNumber}` : book.seriesName;
}

/**
 * Le livre de la feuille en `BookInput`, avec le titre et la catégorie que
 * l'utilisateur a pu corriger. `scannedCode` d'abord : le code-barres connu
 * du livre n'est que le repli (cf. `stepAfterLookup`, in-library).
 */
export const bookInputOf = (
  book: ResolvedBook,
  scannedCode: string | null,
  { title, category }: { title: string; category: BookCategory },
): BookInput => ({
  title,
  seriesName: book.seriesName,
  issueNumber: book.issueNumber,
  authors: book.authors,
  publisher: book.publisher,
  pageCount: book.pageCount,
  publishedDate: book.publishedDate,
  coverUrl: book.coverUrl,
  category,
  barcodeRaw: scannedCode ?? book.barcode,
  barcodeType: book.barcodeType,
  isbn: book.isbn,
  metadataSource: book.source,
  metadataSourceId: book.sourceId,
  seriesRef: book.seriesRef,
});

/** La porte d'où le parcours est parti : le viseur, ou la recherche (#383). */
export type BookFlowDoor = "scan" | "search";

/**
 * L'origine d'une envie notée par la feuille (#384) : une saisie à la main
 * reste une saisie, d'où qu'on l'ouvre ; sinon, la porte dit tout.
 */
export const wishOriginOf = (input: Pick<BookInput, "metadataSource">, door: BookFlowDoor): SheetWishOrigin =>
  input.metadataSource === "manual" ? "manual" : door === "search" ? "title_search" : "scan";
