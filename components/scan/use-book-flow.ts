"use client";

import { useCallback, useRef, useState } from "react";
import type { CoverSheetBook } from "@/components/covers/cover-chooser-sheet";
import type { ManualEntryInitialValues } from "@/components/scan/manual-entry-form";
import type { BookInput, ScanActionResult } from "@/lib/books/actions";
import { adoptResolvedCover, adoptResolvedPublishedDate } from "@/lib/books/cover-adopt-actions";
import { FUTURE_DATE_MESSAGE, NETWORK_ERROR_MESSAGE } from "@/lib/books/errors";
import type { CodelessAttachResult } from "@/lib/books/codeless-attach";
import { attachScanToLoan } from "@/lib/books/loan-actions";
import type { CodelessKind } from "@/lib/books/match-codeless";
import { attachScanToWish } from "@/lib/books/wishlist-actions";
import { CATALOG_COPY } from "@/lib/catalog/copy";
import type { CatalogSeries } from "@/lib/catalog/types";
import { localToday } from "@/lib/dates";
import { LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import type { ResolvedBook, ScanLookupResult } from "@/lib/resolution/types";
import {
  bookInputOf,
  defaultTitleOf,
  manualValuesOf,
  stepAfterLookup,
  stepAfterCodelessAttach,
  type BookFlowDoor,
  type BookFlowState,
  type ManualStep,
  type SheetStep,
} from "./book-flow-state";

export type { BookFlowState, ManualStep, SheetStep } from "./book-flow-state";

/**
 * Le parcours d'un livre — specs §5.3, dégradation douce : code complet = zéro
 * question, préfixe net = un tap (« quel numéro ? »), préfixe partagé = deux
 * taps, introuvable = saisie manuelle. Jamais d'échec sec.
 *
 * Partagé par le Scanner et la recherche catalogue (#383 : une recherche,
 * plusieurs portes) : un résultat choisi passe par EXACTEMENT les mêmes
 * étapes qu'un code scanné. Le hook tient l'état ; `BookFlowSteps` le rend.
 */

/** La porte qui donne le code scanné à la fiche sans code — une par nature (#393, #426). */
const ATTACH_SCAN_TO: Record<CodelessKind, (id: string, input: BookInput) => Promise<CodelessAttachResult>> = {
  wish: attachScanToWish,
  loan: attachScanToLoan,
};

/** Le toast du parcours : la confirmation d'un geste, avec son action (#332 item 6). */
export type BookFlowToast = { message: string; action?: { label: string; onClick: () => void } };

export type BookFlowAction<D extends string | null> = (input: BookInput, date: D) => Promise<ScanActionResult>;

const SESSION_EXPIRED_NOTICE = "Session expirée — reconnecte-toi.";
const LOOKUP_FAILED_NOTICE = "La recherche a échoué — réessaie ou saisis à la main.";

type LookupOptions = {
  /**
   * Ce qu'on savait déjà du livre d'où vient le code (#383 : un résultat du
   * catalogue, un numéro GCD relu par son ISBN) : si la cascade du scan ne le
   * connaît pas, la feuille s'ouvre sur ce savoir — pas sur une saisie vide
   * d'un livre qu'on vient de trouver.
   */
  fallback?: ResolvedBook;
};

/**
 * `onSaved` : appelé quand le serveur a CONFIRMÉ un geste (la loupe y relit
 * ses livres : l'édition ajoutée passe dans « Ta bibliothèque »). `door` : la
 * porte du parcours — elle date l'origine d'une envie (#384).
 */
export function useBookFlow({ onSaved, door = "scan" }: { onSaved?: () => void; door?: BookFlowDoor } = {}) {
  const [state, setState] = useState<BookFlowState>({ step: "idle" });
  const [toast, setToast] = useState<BookFlowToast | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);
  /** La feuille « Changer la couverture », ouverte depuis le toast — le Scanner démonte sa caméra tant qu'elle est là (photo). */
  const [coverSheetBook, setCoverSheetBook] = useState<CoverSheetBook | null>(null);
  /**
   * Le dernier livre enregistré depuis ce parcours (item 6) : l'image de la
   * seconde phase (#345) peut arriver après le retour à la porte, voire après
   * un NOUVEAU scan — elle est adoptée par code, pas par requête.
   */
  const savedBooksRef = useRef(new Map<string, { bookId: string; coverUrl: string | null; publishedDate: string | null }>());

  // Le compteur de requêtes en vol : « Saisie manuelle » pendant la résolution
  // incrémente le compteur, et la réponse d'une requête périmée est IGNORÉE
  // quand elle revient — sinon elle écraserait la saisie en cours (course).
  const lookupIdRef = useRef(0);
  /**
   * L'image arrivée en seconde phase pour le scan COURANT (review #345) : lue
   * par `performAction` au succès — si l'utilisateur a enregistré le livre
   * pendant que l'image voyageait, elle est posée après coup. Remise à zéro à
   * chaque nouveau lookup.
   */
  const deferredCoverRef = useRef<{ code: string; coverUrl: string } | null>(null);
  /** La date affinée par la seconde phase (#357) — même rôle que `deferredCoverRef`, pour un enregistrement en vol. */
  const deferredDateRef = useRef<{ code: string; publishedDate: string } | null>(null);
  /**
   * Le code dont la date de parution ne s'affine plus (review #396, N4) : la
   * fiche d'une envie rapprochée (#393) a SA date, et le scan ne fait que
   * combler — la seconde phase ne doit pas l'écraser, même en compare-and-swap.
   */
  const dateLockedCodeRef = useRef<string | null>(null);

  /**
   * Retour à la porte. La requête courante n'est PAS périmée (review #392,
   * M4) : son image différée doit encore pouvoir rejoindre un livre enregistré
   * pendant qu'elle voyageait — elle ne touche l'écran que sur une étape qui
   * l'attend (feuille en attente d'image, saisie de CE code).
   */
  const reset = useCallback(() => setState({ step: "idle" }), []);

  /**
   * La SECONDE phase du scan (#332, item 3) : l'identité est affichée, l'image
   * arrive ensuite. Elle se pose là où en est l'utilisateur — sur la feuille
   * (vignette), sur la saisie manuelle (image pré-remplie, #55), ou, s'il a
   * déjà enregistré le livre sans attendre, le serveur l'adopte
   * (`adoptResolvedCover`, jamais par-dessus une image ni un choix). Une
   * requête périmée (autre scan entre-temps) est ignorée.
   */
  const fetchDeferredCover = useCallback(async (code: string, requestId: number) => {
    let coverUrl: string | null = null;
    let publishedDate: string | null = null;
    try {
      const response = await fetch(`/api/lookup/${encodeURIComponent(code)}/cover`);
      // Un 429 (le quota partagé avec le lookup) ou un 5xx : pas d'image — la
      // feuille garde son placeholder, la photo (#33) reste le filet.
      if (!response.ok) return;
      const payload = (await response.json()) as { coverUrl: string | null; publishedDate?: string | null };
      coverUrl = payload.coverUrl;
      publishedDate = payload.publishedDate ?? null;
    } catch {
      return; // réseau coupé : même repli
    }
    // La date affinée au passage (#357) : prise par la feuille encore ouverte
    // sur CE code, et ADOPTÉE par le livre déjà enregistré depuis ce code
    // (review #358 — comme la couverture), en compare-and-swap sur la date
    // qu'il a reçue à l'enregistrement.
    if (publishedDate !== null && dateLockedCodeRef.current !== code) {
      const refinedDate = publishedDate;
      deferredDateRef.current = { code, publishedDate: refinedDate };
      const savedBook = savedBooksRef.current.get(code);
      if (savedBook && savedBook.publishedDate !== refinedDate) {
        void adoptResolvedPublishedDate(savedBook.bookId, refinedDate, savedBook.publishedDate);
        savedBook.publishedDate = refinedDate;
      }
      if (requestId === lookupIdRef.current) {
        setState((previous) =>
          previous.step === "sheet" && previous.scannedCode === code && previous.book.publishedDate !== refinedDate
            ? { ...previous, book: { ...previous.book, publishedDate: refinedDate } }
            : previous,
        );
      }
    }
    if (coverUrl === null) return;
    const resolvedCoverUrl = coverUrl;
    // Le livre déjà enregistré depuis CE code (item 6 : l'utilisateur est
    // reparti à la porte, peut-être vers un autre livre) : adopté par code,
    // quelle que soit la requête courante.
    const saved = savedBooksRef.current.get(code);
    if (saved && saved.coverUrl === null) {
      saved.coverUrl = resolvedCoverUrl;
      void adoptResolvedCover(saved.bookId, resolvedCoverUrl);
    }
    if (requestId !== lookupIdRef.current) return; // un autre scan a pris la main : rien à afficher
    deferredCoverRef.current = { code, coverUrl: resolvedCoverUrl };
    setState((previous) => {
      if (previous.step === "sheet" && previous.coverPending) {
        return { ...previous, book: { ...previous.book, coverUrl: resolvedCoverUrl }, coverPending: false };
      }
      if (previous.step === "manual" && previous.scannedCode === code && !previous.suggestedCoverUrl) {
        return { ...previous, suggestedCoverUrl: resolvedCoverUrl };
      }
      return previous;
    });
  }, []);

  const lookup = useCallback(
    async (code: string, { fallback }: LookupOptions = {}) => {
      const requestId = ++lookupIdRef.current;
      deferredCoverRef.current = null;
      deferredDateRef.current = null;
      dateLockedCodeRef.current = null;
      setState({
        step: "loading",
        code,
        manualFallback: { step: "manual", scannedCode: code, initialValues: fallback ? manualValuesOf(fallback) : undefined },
      });
      try {
        // `?defer=cover` (#332 item 3) : l'identité d'abord, l'image ensuite.
        const response = await fetch(`/api/lookup/${encodeURIComponent(code)}?defer=cover`);
        if (requestId !== lookupIdRef.current) return; // l'utilisateur est déjà passé en saisie manuelle
        if (response.status === 401) {
          setState({ step: "idle", notice: SESSION_EXPIRED_NOTICE });
          return;
        }
        if (response.status === 429) {
          setState({ step: "idle", notice: LOOKUP_RATE_LIMIT_MESSAGE });
          return;
        }
        const result = (await response.json()) as ScanLookupResult;
        if (requestId !== lookupIdRef.current) return;
        const next = stepAfterLookup(result, code, fallback);
        setState(next.state);
        if (next.awaitsCover) void fetchDeferredCover(code, requestId);
      } catch {
        if (requestId !== lookupIdRef.current) return;
        setState({ step: "idle", notice: LOOKUP_FAILED_NOTICE });
      }
    },
    [fetchDeferredCover],
  );

  /**
   * Une série GCD choisie dans le catalogue (#383) → « quel numéro ? », la
   * même liste que le scan d'un préfixe ; le numéro choisi passe ensuite par
   * `resolvePickedIssue`, comme au scan.
   */
  const openGcdSeries = useCallback(async (series: CatalogSeries) => {
    const requestId = ++lookupIdRef.current;
    const manualFallback: ManualStep = { step: "manual", scannedCode: null, initialValues: { seriesName: series.name, publisher: series.publisher } };
    setState({ step: "loading", code: null, manualFallback });
    try {
      const response = await fetch(`/api/catalog/gcd-series/${series.seriesId}`);
      if (requestId !== lookupIdRef.current) return;
      if (response.status === 401) {
        setState({ step: "idle", notice: SESSION_EXPIRED_NOTICE });
        return;
      }
      if (response.status === 429) {
        setState({ step: "idle", notice: LOOKUP_RATE_LIMIT_MESSAGE });
        return;
      }
      if (!response.ok) {
        setState({ step: "idle", notice: CATALOG_COPY.seriesUnavailable });
        return;
      }
      const result = (await response.json()) as ScanLookupResult;
      if (requestId !== lookupIdRef.current) return;
      if (result.kind === "pick-issue" && result.issues.length > 0) {
        setState({ step: "pick-issue", seriesName: result.seriesName, issues: result.issues, scannedCode: null });
        return;
      }
      setState(manualFallback);
    } catch {
      if (requestId !== lookupIdRef.current) return;
      setState({ step: "idle", notice: CATALOG_COPY.seriesUnavailable });
    }
  }, []);

  /**
   * Le numéro choisi dans « quel numéro ? ». `initialValues` : ce que la liste
   * savait (la série), pour la saisie si la résolution échoue ou si
   * l'utilisateur la préfère pendant l'attente (review #392, M3).
   */
  const resolvePickedIssue = useCallback(async (gcdId: number, scannedCode: string | null, initialValues?: ManualEntryInitialValues) => {
    const requestId = ++lookupIdRef.current;
    const manualFallback: ManualStep = { step: "manual", scannedCode, initialValues };
    setState({ step: "loading", code: scannedCode, manualFallback });
    try {
      const response = await fetch(`/api/lookup/gcd/${gcdId}`);
      if (requestId !== lookupIdRef.current) return; // requête périmée : la saisie manuelle a pris la main
      if (response.status === 401) {
        // Session expirée : on renvoie à la porte avec le même message que `lookup`,
        // plutôt que de forcer une ressaisie à la main d'un livre que GCD connaît.
        setState({ step: "idle", notice: SESSION_EXPIRED_NOTICE });
        return;
      }
      if (response.status === 429) {
        setState({ step: "idle", notice: LOOKUP_RATE_LIMIT_MESSAGE });
        return;
      }
      const result = (await response.json()) as ScanLookupResult;
      if (requestId !== lookupIdRef.current) return;
      if (result.kind === "resolved") {
        // Un numéro SANS code-barres mais avec ISBN (la BD franco-belge chez
        // GCD) : la feuille n'aurait aucun code pour dédoublonner — chaque
        // choix créerait un livre, et « déjà dans ta bibliothèque » ne serait
        // jamais vu (review #392, I1). Il repasse par la cascade du scan, par
        // son ISBN, comme s'il était scanné ; ce que GCD en sait reste le repli.
        if (result.book.barcode === null && result.book.isbn !== null) {
          void lookup(result.book.isbn, { fallback: result.book });
          return;
        }
        // Le code scanné était un préfixe (la série entière) : ce n'est PAS le
        // code-barres de CE livre — on garde celui que GCD connaît pour l'issue.
        // L'envie ou l'emprunt sans code qui lui ressemble est proposé comme au scan (#393, #426).
        setState({
          step: "sheet",
          book: result.book,
          scannedCode: null,
          ...(result.codelessMatch ? { codelessMatch: result.codelessMatch } : {}),
        });
        return;
      }
      setState(manualFallback);
    } catch {
      if (requestId !== lookupIdRef.current) return;
      setState(manualFallback);
    }
  }, [lookup]);

  /** Ouvre la saisie manuelle — depuis la porte ou une liste de choix. */
  const openManual = useCallback((manual: Omit<ManualStep, "step">) => setState({ step: "manual", ...manual }), []);

  /**
   * La porte de sortie pendant « Résolution en cours… » : on n'attend pas la
   * cascade. Seul geste qui PÉRIME la requête en vol — sa réponse écraserait
   * la saisie commencée (course).
   */
  const skipToManual = useCallback((manual: ManualStep) => {
    lookupIdRef.current += 1;
    setState(manual);
  }, []);

  /** Un BookInput saisi à la main, présenté comme un livre résolu pour réutiliser la feuille d'actions. */
  const submitManual = useCallback((input: BookInput) => {
    setState({ step: "sheet", book: manualInputToBook(input), scannedCode: input.barcodeRaw });
  }, []);

  /** « Non » (#393, #426) : la proposition s'efface, le livre scanné sera une fiche à part — comme avant. */
  const dismissCodelessMatch = useCallback(() => {
    setState((previous) =>
      previous.step === "sheet" && previous.codelessMatch ? { ...previous, codelessMatch: undefined } : previous,
    );
  }, []);

  /**
   * « Oui, c'est elle / lui » (#393, #426) : le livre de l'envie ou de l'emprunt
   * reçoit le code, PUIS la feuille se rouvre sur lui — le geste choisi ensuite
   * le trouve par ce code et ferme l'envie ou l'emprunt. Pas d'optimisme ici :
   * un geste lancé avant la réponse créerait la seconde fiche qu'on évite, la
   * feuille attend donc (`attaching`). Refus du serveur : la proposition tombe,
   * l'erreur dit que le livre sera noté à part. Une réponse qui arrive sur une
   * autre feuille est ignorée.
   */
  const acceptCodelessMatch = useCallback(async () => {
    if (state.step !== "sheet" || !state.codelessMatch || state.codelessMatch.attaching) return;
    const sheet = state;
    const proposal = state.codelessMatch;
    const code = sheet.scannedCode ?? sheet.book.barcode;
    if (code === null) return;
    const isSameProposal = (previous: BookFlowState): previous is SheetStep =>
      previous.step === "sheet" &&
      previous.scannedCode === sheet.scannedCode &&
      previous.codelessMatch?.kind === proposal.kind &&
      previous.codelessMatch.id === proposal.id;
    setState((previous) =>
      isSameProposal(previous) ? { ...previous, error: undefined, codelessMatch: { ...proposal, attaching: true } } : previous,
    );
    // Le titre et la catégorie de la fiche font foi (la règle de merge_books) :
    // ceux de l'input ne servent qu'à la validation.
    const input = bookInputOf(sheet.book, sheet.scannedCode, {
      title: defaultTitleOf(sheet.book) || proposal.title,
      category: sheet.book.suggestedCategory,
    });
    let result: CodelessAttachResult;
    try {
      result = await ATTACH_SCAN_TO[proposal.kind](proposal.id, input);
    } catch {
      result = { ok: false, error: NETWORK_ERROR_MESSAGE };
    }
    if (result.ok && result.match.book.publishedDate !== null) {
      dateLockedCodeRef.current = code;
      deferredDateRef.current = null;
    }
    setState((previous) => {
      if (!isSameProposal(previous)) return previous;
      return result.ok
        ? stepAfterCodelessAttach(previous, result.match, code)
        : { ...previous, codelessMatch: undefined, error: result.error };
    });
  }, [state]);

  // `D` couvre les deux familles de gestes : ceux qui EXIGENT une date (lecture,
  // achat) et ceux de #101 où elle est facultative (« je possède », « déjà lu »
  // — l'étagère d'avant n'a pas de date connue, et on ne l'invente pas).
  async function performAction<D extends string | null>(
    action: BookFlowAction<D>,
    input: BookInput,
    date: D,
    doneMessage: string,
  ) {
    // Garde « pas de date future » : le max de l'input ne bloque pas une valeur
    // tapée à la main — on la refuse ici, contre le today LOCAL (pas d'UTC).
    if (date !== null && date > localToday()) {
      setState((previous) => (previous.step === "sheet" ? { ...previous, error: FUTURE_DATE_MESSAGE } : previous));
      return;
    }
    // OPTIMISTE (fluidité #332, item 6) : retour À LA PORTE au tap, le toast
    // confirme — le scanner, resté monté en veille (item 7), reprend sans
    // rejouer la caméra. La feuille est gardée sous la main pour se rouvrir
    // avec l'erreur si le serveur refuse.
    const sheetToReopen = state.step === "sheet" ? state : null;
    setState({ step: "idle" });
    setToast({ message: doneMessage });

    let result: ScanActionResult;
    try {
      result = await action(input, date);
    } catch {
      // La promesse d'une Server Action rejette quand le serveur est injoignable
      // (réseau coupé) : sans ce catch, le geste échouerait en silence.
      result = { ok: false, error: NETWORK_ERROR_MESSAGE };
    }

    if (!result.ok) {
      const failure = result.error;
      // Le serveur a dit non : la feuille se rouvre avec l'erreur si
      // l'utilisateur est encore à la porte — s'il a déjà relancé un scan, le
      // toast le dit, sans lui voler l'écran.
      let reopened = false;
      setState((previous) => {
        if (previous.step !== "idle" || sheetToReopen === null) return previous;
        reopened = true;
        return { ...sheetToReopen, error: failure };
      });
      setToast(reopened ? null : { message: `⚠️ ${failure}` });
      return;
    }
    // L'image arrivée PENDANT l'enregistrement (review #345) : l'input a été
    // construit au tap, sans elle — on l'adopte maintenant (le serveur ne pose
    // que sur `cover_url IS NULL`).
    const deferred = deferredCoverRef.current;
    const lateCoverUrl = input.coverUrl === null && deferred && deferred.code === input.barcodeRaw ? deferred.coverUrl : null;
    if (lateCoverUrl !== null) void adoptResolvedCover(result.bookId, lateCoverUrl);
    const coverUrl = input.coverUrl ?? lateCoverUrl;
    // Par CODE (review #346) : deux livres enregistrés vite l'un après l'autre
    // reçoivent chacun leur image, même arrivée après le scan suivant.
    // La date arrivée PENDANT l'enregistrement (review #358) : même rattrapage.
    const lateDate = deferredDateRef.current;
    const savedDate = input.publishedDate ?? null;
    const publishedDate =
      lateDate && lateDate.code === input.barcodeRaw && lateDate.publishedDate !== savedDate ? lateDate.publishedDate : savedDate;
    if (publishedDate !== savedDate && publishedDate !== null) {
      void adoptResolvedPublishedDate(result.bookId, publishedDate, savedDate);
    }
    if (input.barcodeRaw !== null) {
      savedBooksRef.current.set(input.barcodeRaw, { bookId: result.bookId, coverUrl, publishedDate });
    }
    onSaved?.();

    const detail = result.isRereading
      ? "Tu l'avais déjà terminé — relecture !"
      : result.bookAlreadyExisted
        ? "Il était déjà dans ta bibliothèque."
        : null;
    // La couverture se change depuis le toast (#275) — le livre est dans la
    // main, c'est le moment de la photo. Un livre déjà connu a pu recevoir un
    // choix avant : la feuille le relira.
    const book: CoverSheetBook = { bookId: result.bookId, title: input.title, coverUrl, coverChosenAt: null };
    setToast({
      message: detail ? `${doneMessage} ${detail}` : doneMessage,
      action: { label: coverUrl === null ? "📷 Couverture" : "Changer la couverture", onClick: () => setCoverSheetBook(book) },
    });
  }

  return {
    door,
    state,
    toast,
    dismissToast,
    coverSheetBook,
    setCoverSheetBook,
    reset,
    lookup,
    skipToManual,
    openGcdSeries,
    resolvePickedIssue,
    openManual,
    submitManual,
    performAction,
    acceptCodelessMatch,
    dismissCodelessMatch,
  };
}

export type BookFlow = ReturnType<typeof useBookFlow>;

/** Un BookInput saisi à la main, présenté comme un livre résolu pour réutiliser la feuille d'actions. */
const manualInputToBook = (input: BookInput): ResolvedBook => ({
  title: input.title,
  seriesName: input.seriesName,
  issueNumber: input.issueNumber,
  seriesRef: null, // une saisie manuelle ne connaît aucune notice de série
  authors: input.authors,
  publisher: input.publisher,
  pageCount: input.pageCount,
  publishedDate: input.publishedDate ?? null,
  coverUrl: input.coverUrl,
  suggestedCategory: input.category,
  source: "manual",
  sourceId: null,
  barcodeType: input.barcodeType ?? "isbn",
  barcode: input.barcodeRaw,
  isbn: input.isbn,
});
