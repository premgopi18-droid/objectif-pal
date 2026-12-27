import type { ManualEntryInitialValues } from "@/components/scan/manual-entry-form";
import type { BookInput } from "@/lib/books/actions";
import type { IssueCandidate, ResolvedBook, ScanLookupResult, SeriesCandidate } from "@/lib/resolution/types";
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
  // coverPending (#332 item 3) : l'identité est là, l'image arrive — la feuille
  // s'affiche avec le placeholder, la vignette se pose quand la seconde phase répond.
  coverPending?: boolean;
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
        state: { step: "sheet", book: result.book, scannedCode: code, coverPending: result.coverPending === true },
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

/** La porte d'où le parcours est parti : le viseur, ou la recherche (#383). */
export type BookFlowDoor = "scan" | "search";

/**
 * L'origine d'une envie notée par la feuille (#384) : une saisie à la main
 * reste une saisie, d'où qu'on l'ouvre ; sinon, la porte dit tout.
 */
export const wishOriginOf = (input: Pick<BookInput, "metadataSource">, door: BookFlowDoor): SheetWishOrigin =>
  input.metadataSource === "manual" ? "manual" : door === "search" ? "title_search" : "scan";
