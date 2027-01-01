"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/error-alert";
import { CategoryDrawer } from "./category-drawer";
import { BarcodeScanner } from "./barcode-scanner";
import { BurstPhotoCapture } from "./burst-photo-capture";
import { PendingInboxLink } from "./pending-inbox-link";
import {
  recordOwnership,
  recordOwnedPastReading,
  recordPastReading,
  recordPurchase,
  type BookInput,
  type ScanActionResult,
} from "@/lib/books/actions";
import { createTaskQueue } from "@/lib/books/repair-queue";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { addToScanInbox, dismissScanInboxItem } from "@/lib/books/scan-inbox-actions";
import { softDeleteBook } from "@/lib/books/library-actions";
import { cancelLoan, recordLoan } from "@/lib/books/loan-actions";
import { LOAN_COPY } from "@/lib/loans/copy";
import { NETWORK_ERROR_MESSAGE } from "@/lib/books/errors";
import { CATEGORY_LABELS } from "@/lib/books/categories";
import { localToday } from "@/lib/dates";
import { isBooklandCode } from "@/lib/resolution/barcode-router";
import { isCategoryGuessed } from "@/lib/resolution/guess-category";
import type { ResolvedBook, ScanLookupResult } from "@/lib/resolution/types";
import type { BookCategory } from "@/lib/scoring/types";
import {
  captureDatesOf,
  captureLoanDetailsOf,
  sessionDueOf,
  withSessionBorrowedAt,
  PURCHASE_NEEDS_DATE_MESSAGE,
  type CaptureDates,
  type ScanIntent,
  type SessionLoanSettings,
} from "@/lib/books/scan-inbox";
import { LenderFields } from "@/components/loans/lender-fields";
import { isDueBeforeBorrowed, NO_LENDER, type LoanDetails } from "@/lib/loans/lender";
import { burstUndoOf, undoOutcomeOf } from "./burst-undo";
import type { Json } from "@/lib/supabase/database.types";
import { clearBurstSession, loadBurstSession, saveBurstSession } from "./burst-session";
import { createSessionCodes, isSameSessionBook } from "./session-codes";
import { LOOKUP_RATE_LIMIT_MESSAGE } from "@/lib/resolution/lookup-rate-limit";
import { isSoundEnabled, setSoundEnabled, SOUND_UNLOCK_EVENTS, suspendSound, unlockSound } from "@/lib/scan/beep";
import { scanFeedback } from "@/lib/scan/feedback";
import { pluralNoun } from "@/lib/locale";

/**
 * La persistance de la session est DÉBOUNCÉE (fluidité #332, item 10) : chaque
 * `patch` sérialisait toute la liste (`JSON.stringify`) sur le thread
 * principal, pendant le décodage — sensible après 50-80 lignes. 300 ms, avec
 * un flush sur `pagehide` et au démontage : rien ne se perd.
 */
const SESSION_SAVE_DEBOUNCE_MS = 300;
/** Au plus ce temps sans sauvegarde, même sous un flot continu de patches. */
const SESSION_SAVE_MAX_WAIT_MS = 2_000;
/**
 * Le quota du lookup (60/min) en rafale (item 9) : un 429 met la file en pause
 * ce temps-là puis RÉESSAIE une fois — avant, tout partait « À compléter » sans
 * dire pourquoi.
 */
const RATE_LIMIT_PAUSE_MS = 10_000;

/**
 * Le scan d'étagère en rafale (#101 lot C, specs §4.13).
 *
 * **La chaîne ne s'arrête jamais.** Scanner une étagère, c'est 50 scans
 * d'affilée : s'arrêter sur chaque livre introuvable, c'est abandonner au
 * dixième. Trois principes en découlent :
 *
 *  1. **la capture est découplée de la résolution** — le scan enregistre le
 *     code et rend la main tout de suite ; la cascade tourne en arrière-plan ;
 *  2. **aucun scan n'est perdu** — tout ce qui ne se résout pas part dans la
 *     boîte de finition avec son intention, jamais dans le vide ;
 *  3. **l'intention est décidée une fois**, pour toute la session — c'est le
 *     geste réel : on range une étagère de possédés, puis une de déjà-lus.
 *
 * Aucun de ces gestes ne touche au barème (§4.13).
 */

/** Ce qu'une ligne de la liste de session raconte. */
export type BurstItem = {
  key: number;
  code: string | null;
  /**
   * `resolving` : la cascade tourne, la main est déjà rendue.
   * `added` : le livre existe. `inbox` : capté, à finaliser.
   * `duplicate` : déjà là — on continue, ce n'est pas une erreur.
   */
  status: "resolving" | "added" | "inbox" | "duplicate" | "error";
  title: string | null;
  category: BookCategory | null;
  /** Vrai quand la catégorie est une DEVINETTE (§5.5) — c'est là qu'on veut l'œil. */
  categoryGuessed: boolean;
  bookId: string | null;
  /** L'élément de la boîte de finition, quand le scan y a atterri — ce qu'écarte « Retirer ». */
  inboxId: string | null;
  /**
   * L'emprunt que le scan a noté (#164) — ce qu'efface « Retirer » sur une
   * fiche qui existait déjà : un livre réemprunté a un passé que l'erreur de
   * tap ne doit pas emporter (`burstUndoOf`). Optionnel : une session
   * persistée d'avant ce champ n'en a pas.
   */
  loanId?: string | null;
  /** Le scan a CRÉÉ la fiche (elle n'existait pas) — alors le « × » la retire, comme tout livre-erreur. */
  bookCreated?: boolean;
  message: string | null;
  /**
   * Ligne RESTAURÉE d'une session précédente (#131) : sa capture est déjà dans
   * le compteur de la boîte chargé au montage — la recompter doublerait le
   * total du bandeau (#130, vu en prod).
   */
  restored?: boolean;
  /**
   * L'intention appliquée AU MOMENT du scan (#139) — on peut switcher en cours
   * de session, la ligne doit dire SON rangement. Optionnel : une session
   * persistée d'avant ce champ retombe sur le badge générique « Ajouté ».
   */
  intent?: ScanIntent;
};

const STATUS_BADGE = {
  resolving: { label: "…", state: "idle" as const },
  // Repli seul (#139) : une ligne « added » SANS intention connue — session
  // persistée d'avant le champ. Le cas nominal passe par ADDED_BADGE.
  added: { label: "Ajouté", state: "done" as const },
  inbox: { label: "À compléter", state: "pile" as const },
  duplicate: { label: "Déjà là", state: "idle" as const },
  error: { label: "À compléter", state: "pile" as const },
};

/** Le malus affiché vient du barème — jamais recopié en dur (CLAUDE.md). */
const PENALTY_POINTS = Math.abs(SCORING_SCALE.unreadPurchasePenalty);

/**
 * La file des résolutions de rafale (#193) — 3 en vol max, partagée entre
 * toutes les instances : la capture n'attend jamais, la résolution s'égrène.
 */
const runResolution = createTaskQueue(3);

/**
 * Le badge d'une ligne réussie dit le RANGEMENT réel (#139) — on switche
 * d'intention en cours de session, « Ajouté » ne disait plus rien. Mêmes
 * couleurs que les états de la Biblio (design-specs §4) : un livre a la même
 * couleur d'état sur toutes les surfaces. Exhaustif par construction
 * (`Record<ScanIntent, …>`) : une intention de plus sans badge casserait le build.
 */
const ADDED_BADGE: Record<ScanIntent, { label: string; state: "done" | "pile" | "penalty" | "idle" }> = {
  own: { label: "Dans la PAL", state: "pile" },
  own_read: { label: "Lu", state: "done" },
  read: { label: "Emprunt lu", state: "done" },
  purchase: { label: `Acheté −${PENALTY_POINTS}`, state: "penalty" },
  // L'emprunt en cours (#164) : ni pile, ni lu — neutre, le même libellé que la loupe.
  loan: { label: LOAN_COPY.badge, state: "idle" },
};

/**
 * Les segments de l'intention de session, dans l'ordre d'affichage. Un
 * `Record` (review #427, N7) : une intention de rafale sans segment casse le
 * build, comme `ADDED_BADGE`.
 */
const INTENT_OPTION_LABELS: Record<ScanIntent, string> = {
  own: "Je possède",
  // « Déjà lu » sur une étagère = possédé ET lu (§4.13) — le libellé le dit.
  own_read: "Possédé, déjà lu",
  // L'emprunt (#113) : le retour de médiathèque — lu, jamais possédé.
  read: "Lu — emprunt",
  // Le retour de médiathèque (#164) : emprunté, aucun commencé — hors pile, hors barème.
  loan: LOAN_COPY.intentLabel,
  // Le retour de librairie (#120) : l'achat, MALUS AFFICHÉ avant de scanner —
  // c'est la seule intention de rafale qui touche au barème, et elle le dit.
  purchase: `J'achète · −${PENALTY_POINTS}/livre`,
};
const INTENT_OPTIONS = (Object.keys(INTENT_OPTION_LABELS) as ScanIntent[]).map((value) => ({
  value,
  label: INTENT_OPTION_LABELS[value],
}));

/**
 * Le geste de l'intention, sur un livre identifié — exhaustif par construction :
 * une intention de plus sans geste casse le build. Les dates viennent de
 * `captureDatesOf`, la même règle que la capture dans la boîte.
 */
const writeIntent = (intent: ScanIntent, input: BookInput, dates: CaptureDates, loan: LoanDetails): Promise<ScanActionResult> => {
  switch (intent) {
    case "own":
      return recordOwnership(input, dates.ownedSince);
    case "own_read":
      return recordOwnedPastReading(input, dates.finishedAt);
    case "read":
      return recordPastReading(input, dates.finishedAt, undefined, loan.lender);
    case "purchase":
      // `captureDatesOf` date toujours un achat, AU MOMENT de la capture (#120) :
      // aucun repli ici, qui daterait le malus à la résolution (review #427, N8).
      return dates.ownedSince === null
        ? Promise.resolve({ ok: false, error: PURCHASE_NEEDS_DATE_MESSAGE })
        : recordPurchase(input, dates.ownedSince);
    case "loan":
      return recordLoan(input, dates.borrowedAt, loan);
  }
};

/** Un livre résolu → l'entrée d'écriture, catégorie proposée acceptée telle quelle. */
const resolvedToInput = (book: ResolvedBook, scannedCode: string | null): BookInput => ({
  title: book.title ?? book.seriesName ?? "Sans titre",
  seriesName: book.seriesName,
  issueNumber: book.issueNumber,
  authors: book.authors,
  publisher: book.publisher,
  pageCount: book.pageCount,
  publishedDate: book.publishedDate,
  coverUrl: book.coverUrl,
  category: book.suggestedCategory,
  barcodeRaw: scannedCode ?? book.barcode,
  barcodeType: book.barcodeType,
  isbn: book.isbn,
  metadataSource: book.source,
  metadataSourceId: book.sourceId,
  seriesRef: book.seriesRef,
});

export function BurstMode({
  onExit,
  pendingInboxCount,
}: {
  onExit: () => void;
  /** La boîte d'AVANT la session — promesse serveur ou nombre (#331 item 5), lue par la pastille seule. */
  pendingInboxCount: Promise<number> | number;
}) {
  // La session survit à la navigation (#131) : aller compléter la boîte de
  // finition puis revenir retrouve la liste et les réglages tels quels.
  // Initialisation PARESSEUSE (une seule lecture) — BurstMode ne monte que
  // côté client, sessionStorage est toujours là.
  const [restored] = useState(() => loadBurstSession());
  const [intent, setIntent] = useState<ScanIntent>(restored?.intent ?? "own");
  // L'étagère d'avant n'a pas de date connue : c'est le défaut, pas l'exception.
  const [dateKnown, setDateKnown] = useState(restored?.dateKnown ?? false);
  const [date, setDate] = useState(restored?.date ?? localToday());
  // La source et l'échéance, une fois pour la session (#439) : le retour de médiathèque, cinq livres d'un coup.
  const [loanSettings, setLoanSettings] = useState<SessionLoanSettings>(
    restored?.loanSettings ?? { lender: NO_LENDER, chosenDueAt: null },
  );
  const [items, setItems] = useState<BurstItem[]>(restored?.items ?? []);
  // Les codes de la session (#430) : un objet stable, muté hors du rendu (scan,
  // « Retirer », erreur) et JAMAIS lu pendant le rendu — il n'en déclenche pas.
  const [sessionCodes] = useState(() => createSessionCodes(restored?.items ?? []));
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: number; bookId: string; category: BookCategory } | null>(null);
  /** La ligne en cours de retrait — évite le double tap pendant l'aller-retour. */
  const [removingKey, setRemovingKey] = useState<number | null>(null);
  /**
   * Le livre sans code-barres (#108) : on bascule sur la capture photo, ce qui
   * DÉMONTE le scanner — deux flux caméra ne cohabitent pas. Le remonter à la
   * sortie relance une caméra fraîche : c'est la reprise « toute seule ».
   */
  const [photoMode, setPhotoMode] = useState(false);
  /** Le bip (#138) — BurstMode ne monte que côté client : localStorage est lisible dès l'initialisation. */
  const [soundOn, setSoundOn] = useState(isSoundEnabled);

  // Le son ne part qu'après un GESTE (politique d'autoplay) : chaque tap de la
  // rafale réveille le contexte audio — la session restaurée au chargement
  // (#131), qui n'a pas eu le tap d'entrée, et l'app revenue d'arrière-plan sur
  // iOS (contexte « interrompu »). Un tap avant le premier code suffit. Les
  // événements qui ACTIVENT la page, pas `pointerdown` : au doigt, il n'en est
  // pas un (review #429, B1).
  // `isMountedRef` : les résolutions encore en vol après « Terminer » ou une
  // navigation ne sonnent ni ne vibrent sur l'écran d'après (review #429, S3) ;
  // et le contexte audio retourne au repos (batterie).
  const isMountedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    for (const type of SOUND_UNLOCK_EVENTS) window.addEventListener(type, unlockSound, { capture: true });
    return () => {
      isMountedRef.current = false;
      for (const type of SOUND_UNLOCK_EVENTS) window.removeEventListener(type, unlockSound, { capture: true });
      suspendSound();
    };
  }, []);

  const nextKeyRef = useRef(restored?.nextKey ?? 0);

  // Chaque mutation persiste la session (#131), DÉBOUNCÉE (item 10) — le
  // confort est optionnel : un échec de stockage ne casse jamais la rafale.
  // `sessionEndedRef` : « Terminer » clôt la session — le flush du démontage
  // ne doit pas la ressusciter par-dessus le `clearBurstSession`.
  // `null` jusqu'au premier effet : une ref ne se lit pas pendant le rendu
  // (règle react-hooks/refs), et `nextKeyRef` est une ref.
  const latestSessionRef = useRef<Parameters<typeof saveBurstSession>[0] | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionEndedRef = useRef(false);
  /** Depuis quand une sauvegarde attend — le plafond anti-famine (review #343). */
  const dirtySinceRef = useRef<number | null>(null);
  useEffect(() => {
    latestSessionRef.current = { intent, dateKnown, date, loanSettings, items, nextKey: nextKeyRef.current };
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    const now = Date.now();
    dirtySinceRef.current ??= now;
    // Des patches serrés remettraient le compteur à zéro indéfiniment : au-delà
    // du plafond, on sauve tout de suite.
    const delay = now - dirtySinceRef.current >= SESSION_SAVE_MAX_WAIT_MS ? 0 : SESSION_SAVE_DEBOUNCE_MS;
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      dirtySinceRef.current = null;
      if (!sessionEndedRef.current && latestSessionRef.current) saveBurstSession(latestSessionRef.current);
    }, delay);
  }, [intent, dateKnown, date, loanSettings, items]);
  useEffect(() => {
    const flush = () => {
      if (saveTimerRef.current === null) return;
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      dirtySinceRef.current = null;
      if (!sessionEndedRef.current && latestSessionRef.current) saveBurstSession(latestSessionRef.current);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  // Les réglages dans une ref : la callback du scanner est mémoïsée (la
  // remplacer redémarrerait la caméra), elle ne doit donc pas capturer un état
  // périmé — on change d'intention en pleine session. Synchronisée dans un
  // effet : écrire une ref pendant le rendu casse le rendu concurrent.
  const settingsRef = useRef({ intent, dateKnown, date, loanSettings });
  useEffect(() => {
    settingsRef.current = { intent, dateKnown, date, loanSettings };
  }, [intent, dateKnown, date, loanSettings]);

  const patch = useCallback((key: number, changes: Partial<BurstItem>) => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...changes } : item)));
    // L'haptique (#332 item 8) : le statut TERMINAL d'une ligne se sent au
    // poignet — les yeux sont sur l'étagère, pas sur la liste.
    // Le bip aussi (#138) : sur iPhone, c'est le seul retour qui existe.
    if (changes.status && changes.status !== "resolving" && isMountedRef.current) scanFeedback(changes.status);
  }, []);
  /** Jusqu'à quand la file attend après un 429 (item 9) — partagé par toutes les résolutions en vol. */
  const rateLimitPausedUntilRef = useRef(0);

  const handleCode = useCallback(
    (code: string) => {
      // « Lu » (#332 item 8) : la secousse courte qui dit que le code est pris.
      scanFeedback("read");
      const key = nextKeyRef.current++;
      const { intent: capturedIntent, dateKnown: capturedDateKnown, date: capturedDate, loanSettings: capturedLoan } = settingsRef.current;
      const shelfDate = capturedDateKnown ? capturedDate : null;
      // Un achat a TOUJOURS une date (#120) : celle de la session si cochée,
      // sinon aujourd'hui — le cas réel, on rentre de la librairie.
      const captureDates = captureDatesOf(capturedIntent, shelfDate, localToday());
      // La source et l'échéance du moment du scan (#439), comme la date.
      const captureLoan = captureLoanDetailsOf(capturedIntent, capturedLoan, captureDates.borrowedAt, localToday());

      // Le même livre rescanné plus tard dans la session ne crée PAS une
      // seconde ligne : on signale sur celle qui existe déjà. Le scanner filtre
      // les relectures immédiates (livre encore dans le cadre), mais pas celui
      // qu'on reprend dix minutes après — et deux lignes pour un livre feraient
      // douter de ce qui a réellement été enregistré. Décidé SUR-LE-CHAMP
      // (`sessionCodes`, #430), jamais dans l'updater de `setItems` : React ne
      // l'exécute tout de suite que sans mise à jour en attente.
      if (!sessionCodes.claim(code)) {
        setItems((current) =>
          current.map((item) =>
            isSameSessionBook(item.code, code) ? { ...item, message: "Déjà scanné dans cette session." } : item,
          ),
        );
        scanFeedback("duplicate"); // le même livre relu plus tard dans la session (#332 item 8)
        return;
      }
      // La ligne apparaît AVANT toute requête : c'est ce qui rend la main
      // immédiatement et permet d'enchaîner. Le reste se met à jour après.
      // Rescanner une ligne en erreur, c'est réessayer (review #431, Q3) : la neuve la remplace.
      setItems((current) => [
        { key, code, status: "resolving", title: null, category: null, categoryGuessed: false, bookId: null, inboxId: null, message: null, intent: capturedIntent },
        ...current.filter((item) => !(item.status === "error" && isSameSessionBook(item.code, code))),
      ]);

      // Volontairement NON attendu : la chaîne continue pendant que ça tourne.
      // Mais EN FILE (#193) : 3 résolutions en vol max — chaque lookup tient
      // jusqu'à ~7 connexions externes, une étagère entière en parallèle
      // saturait le serveur et les fournisseurs. La capture reste instantanée,
      // seule la résolution s'égrène (l'utilisateur scanne, il ne regarde pas
      // la liste).
      void runResolution(async () => {
        /** Le filet : quoi qu'il arrive, le scan finit quelque part. */
        const capture = async (coverUrl: string | null, metadata: Json | null) => {
          const result = await addToScanInbox({
            barcodeRaw: code,
            // Le type se DÉDUIT du code (même règle que la saisie manuelle) :
            // sans lui, la finition ne saurait pas reconstituer l'ISBN, alors
            // que le code est là.
            barcodeType: isBooklandCode(code) ? "isbn" : "upc",
            coverUrl,
            resolvedMetadata: metadata,
            intent: capturedIntent,
            loan: captureLoan,
            ...captureDates,
          });
          if (!result.ok) {
            // En erreur, le livre se rescanne pour réessayer (#430).
            sessionCodes.release(code);
            patch(key, { status: "error", message: result.error });
            return;
          }
          patch(key, {
            status: result.duplicate ? "duplicate" : "inbox",
            inboxId: result.id,
            message: result.duplicate ? "Déjà dans la boîte de finition." : null,
          });
        };

        /**
         * Le lookup sous quota (item 9) : un 429 pose une pause partagée par
         * toute la file (les créneaux de `runResolution` attendent ici, donc la
         * file marque le pas), le dit dans l'ErrorAlert, et réessaie UNE fois.
         * Si le second essai est encore un 429, la ligne part « À compléter »
         * avec la raison — plus jamais « À compléter » sans explication.
         */
        const fetchLookup = async (): Promise<Response> => {
          for (let attempt = 0; ; attempt++) {
            const wait = rateLimitPausedUntilRef.current - Date.now();
            if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
            const response = await fetch(`/api/lookup/${encodeURIComponent(code)}`);
            if (response.status !== 429) return response;
            // Chaque 429 REPOSE la pause (review #343) : un second refus après le
            // réessai étale la reprise des autres créneaux au lieu de les lâcher
            // tous sur le quota au même instant.
            rateLimitPausedUntilRef.current = Date.now() + RATE_LIMIT_PAUSE_MS;
            setError(LOOKUP_RATE_LIMIT_MESSAGE);
            if (attempt >= 1) return response;
          }
        };

        try {
          const response = await fetchLookup();
          if (!response.ok) {
            await capture(null, null);
            if (response.status === 429) patch(key, { message: LOOKUP_RATE_LIMIT_MESSAGE });
            return;
          }
          const lookup = (await response.json()) as ScanLookupResult;

          // Un livre identifié — le cas nominal (~95 % en VF). On écrit tout de
          // suite, sans rien demander : l'intention est déjà connue.
          if (lookup.kind === "resolved" || lookup.kind === "in-library") {
            const book = lookup.book;
            const input = resolvedToInput(book, lookup.kind === "in-library" ? null : code);
            // « Possédé, déjà lu » veut dire possédé ET lu : les deux faits, en
            // un appel (§4.13) — sans la possession, le livre serait
            // indiscernable d'un emprunt. « Lu — emprunt » (#113), lui, est
            // PRÉCISÉMENT cet emprunt : lecture seule, aucune possession.
            // « J'achète » (#120) : l'achat daté, malus compris — la garde
            // « déjà dans ta PAL » refuse doucement le −2 silencieux, traité
            // comme un doublon ci-dessous. « Emprunté — à lire » (#164) : la
            // fiche et l'emprunt, sans lecture ni possession.
            const written = await writeIntent(capturedIntent, input, captureDates, captureLoan);
            if (!written.ok) {
              // « Déjà dans ta bibliothèque » n'est pas un échec en rafale :
              // c'est le livre qu'on a déjà rangé. On continue, sans bruit.
              patch(key, {
                status: "duplicate",
                title: book.title ?? book.seriesName,
                message: written.error,
              });
              return;
            }
            // Déjà dans les emprunts (re-noter est idempotent, #164) : rien de
            // neuf n'a été écrit — un doublon, que « Retirer » ne doit pas défaire.
            if (capturedIntent === "loan" && written.loanId === null) {
              patch(key, { status: "duplicate", title: book.title ?? book.seriesName, message: LOAN_COPY.alreadyOnLoans });
              return;
            }
            patch(key, {
              status: "added",
              title: book.title ?? book.seriesName,
              category: book.suggestedCategory,
              categoryGuessed: isCategoryGuessed(book.source),
              bookId: written.bookId,
              loanId: written.loanId ?? null,
              bookCreated: !written.bookAlreadyExisted,
            });
            return;
          }

          // Tout le reste demande une décision humaine — introuvable, choix de
          // numéro, « image oui, infos non » : ça part dans la boîte, avec ce
          // que la cascade a quand même trouvé pour pré-remplir la finition.
          const coverUrl = lookup.kind === "not-found" ? lookup.coverUrl : null;
          const metadata =
            lookup.kind === "pick-issue"
              ? { seriesName: lookup.seriesName, publisher: lookup.publisher }
              : null;
          await capture(coverUrl, metadata);
        } catch {
          // Réseau coupé, serveur injoignable : surtout ne rien perdre.
          try {
            await capture(null, null);
          } catch {
            sessionCodes.release(code);
            patch(key, { status: "error", message: NETWORK_ERROR_MESSAGE });
          }
        }
      });
    },
    [patch, sessionCodes],
  );

  /**
   * Une photo de rafale vient d'être uploadée (#108) : on remonte le scanner
   * TOUT DE SUITE (la caméra reprend pendant que la capture part en
   * arrière-plan, exactement comme un scan de code-barres) et on capte dans la
   * boîte avec l'intention et la date de la session — barcodeRaw null, la photo
   * pour seule identité.
   */
  const handlePhotoUploaded = useCallback(
    (coverUrl: string) => {
      setPhotoMode(false);
      const key = nextKeyRef.current++;
      const { intent: capturedIntent, dateKnown: capturedDateKnown, date: capturedDate, loanSettings: capturedLoan } = settingsRef.current;
      const shelfDate = capturedDateKnown ? capturedDate : null;
      // Même règle que le scan : un achat a toujours une date (#120), l'emprunt sa source (#439).
      const captureDates = captureDatesOf(capturedIntent, shelfDate, localToday());
      const captureLoan = captureLoanDetailsOf(capturedIntent, capturedLoan, captureDates.borrowedAt, localToday());

      setItems((current) => [
        { key, code: null, status: "resolving", title: "Livre photographié", category: null, categoryGuessed: false, bookId: null, inboxId: null, message: null, intent: capturedIntent },
        ...current,
      ]);

      void (async () => {
        try {
          const result = await addToScanInbox({
            barcodeRaw: null,
            barcodeType: null,
            coverUrl,
            resolvedMetadata: null,
            intent: capturedIntent,
            loan: captureLoan,
            ...captureDates,
          });
          if (!result.ok) {
            patch(key, { status: "error", message: result.error });
            return;
          }
          patch(key, {
            status: "inbox",
            inboxId: result.id,
            message: "Photo enregistrée — à compléter dans la boîte.",
          });
        } catch {
          patch(key, { status: "error", message: NETWORK_ERROR_MESSAGE });
        }
      })();
    },
    [patch],
  );

  const addedCount = items.filter((item) => item.status === "added").length;
  // Ce que la session affiche de l'emprunt (#439) — la même règle que la capture au scan.
  const sessionBorrowedAt = dateKnown ? date : null;
  // L'échéance AFFICHÉE est celle choisie, même invalide (l'avertissement le dit) ; la capture, elle, ne l'emporte pas.
  const sessionDue = sessionDueOf(loanSettings, sessionBorrowedAt, localToday());
  /** La date de session change : l'échéance choisie qu'elle dépasse est oubliée (review #441). */
  const changeSessionDate = (known: boolean, value: string) => {
    setDateKnown(known);
    setDate(value);
    setLoanSettings((current) => withSessionBorrowedAt(current, known ? value : null));
  };
  const toCompleteCount = items.filter((item) => item.status === "inbox" || item.status === "error").length;
  /**
   * Ce que le bandeau vers /finition annonce : UNIQUEMENT ce qui est réellement
   * dans la boîte (#130 — en prod, « 4 livres » pour 2 réels). Trois pièges
   * évités : les lignes « error » n'ont PAS de capture en boîte (échec), les
   * doublons rendent l'id d'une ligne déjà comptée, et les lignes restaurées
   * (#131) sont déjà dans le compteur chargé au montage. Seules comptent en
   * PLUS du stock : les captures neuves de CETTE session.
   */
  const sessionBoxCount = items.filter((item) => item.status === "inbox" && !item.restored).length;

  /**
   * « Je me suis trompé de livre » — on défait ce que le scan vient de faire
   * (`burstUndoOf`, pur et testé). Réversible : rien n'est effacé en base (§7).
   */
  const removeItem = (item: BurstItem) => {
    const plan = burstUndoOf(item);
    /** La ligne part ou reste (`undoOutcomeOf`, pur et testé) — et son code avec elle (#430). */
    const settle = (result: Parameters<typeof undoOutcomeOf>[1]) => {
      if (undoOutcomeOf(plan, result, LOAN_COPY.noLongerOpen) === "keep") return;
      // Le livre redevient neuf : le rescanner crée une ligne neuve.
      sessionCodes.release(item.code);
      setItems((current) => current.filter((entry) => entry.key !== item.key));
    };
    // Rien à défaire côté serveur (ligne en erreur, ou capture jamais aboutie) : la ligne seule.
    if (plan.kind === "line-only") {
      settle(null);
      return;
    }
    const undo =
      plan.kind === "remove-book"
        ? softDeleteBook(plan.bookId)
        : plan.kind === "cancel-loan"
          ? cancelLoan(plan.loanId)
          : dismissScanInboxItem(plan.inboxId);

    setRemovingKey(item.key);
    void undo
      .then((result) => {
        if (!result.ok) setError(result.error);
        settle(result);
      })
      .catch(() => {
        setError(NETWORK_ERROR_MESSAGE);
        settle("network-error");
      })
      .finally(() => setRemovingKey(null));
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Scan d&apos;étagère</h1>
          {/* « Enregistré aussitôt » (#139) : l'écriture immédiate a surpris en
              prod — elle doit être annoncée, pas découverte. */}
          <p className="mt-0.5 text-sm text-ink2">
            Enchaîne les livres — chaque scan est enregistré aussitôt, rien ne se perd.
          </p>
        </div>
        {/* « Terminer » CLÔT la session (#131) : le prochain mode rafale
            repart à vide — contrairement à une navigation, qui la préserve. */}
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            sessionEndedRef.current = true;
            clearBurstSession();
            onExit();
          }}
        >
          Terminer
        </Button>
      </div>

      {error && <ErrorAlert message={error} />}

      {/* L'intention vaut pour toute la session : on range une étagère de
          possédés, puis une de déjà-lus — pas un livre sur deux. */}
      <div className="flex flex-col gap-3 rounded-card border border-line bg-card p-3">
        {/* Cinq intentions (#164) : deux rangées plutôt que des libellés écrasés sur trois lignes. */}
        <div role="group" aria-label="Ce que je fais de ces livres" className="flex flex-wrap gap-2">
          {INTENT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={intent === option.value}
              onClick={() => setIntent(option.value)}
              className={`min-w-[30%] flex-1 rounded-xl px-3 py-2 text-sm font-medium ${
                intent === option.value ? "bg-cyan/15 text-ink ring-1 ring-cyan" : "bg-card2 text-ink2"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {/* La source des deux emprunts, et l'échéance de l'emprunt en cours (#439) — pour toute la session. */}
        {(intent === "read" || intent === "loan") && (
          <LenderFields
            lender={loanSettings.lender}
            onLenderChange={(lender) => setLoanSettings((current) => ({ ...current, lender }))}
            due={
              intent === "loan"
                ? {
                    value: sessionDue,
                    onChange: (value) => setLoanSettings((current) => ({ ...current, chosenDueAt: { value } })),
                    min: sessionBorrowedAt,
                  }
                : undefined
            }
          />
        )}
        {intent === "loan" && isDueBeforeBorrowed(sessionDue, sessionBorrowedAt) && (
          <p className="text-sm text-amber">{LOAN_COPY.dueBeforeBorrowedIgnored}</p>
        )}

        {/* Le bip (#138) : coupé en médiathèque, ici même — c'est là qu'on en a besoin.
            Cibles de 44 px, comme les réglages du Profil (review #429, N9). */}
        <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink2">
          <input
            type="checkbox"
            role="switch"
            checked={soundOn}
            onChange={(event) => {
              setSoundOn(event.target.checked);
              setSoundEnabled(event.target.checked);
              // Le geste qui le rallume est aussi celui qui réveille le son.
              if (event.target.checked) unlockSound();
            }}
            className="size-4 rounded border-line bg-card2 accent-cyan"
          />
          Bip à chaque livre
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink2">
          <input
            type="checkbox"
            checked={dateKnown}
            onChange={(event) => changeSessionDate(event.target.checked, date)}
            className="size-4 rounded border-line bg-card2 accent-cyan"
          />
          Je connais la date
        </label>
        {dateKnown && (
          <input
            type="date"
            aria-label="Date"
            value={date}
            max={localToday()}
            onChange={(event) => changeSessionDate(dateKnown, event.target.value)}
            className="rounded-xl border border-line bg-card2 px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          />
        )}
      </div>

      {/* Le scanner et la capture photo ne coexistent JAMAIS : passer à la
          photo démonte le scanner (deux flux caméra ne cohabitent pas, #108),
          et en revenir le remonte — caméra fraîche, reprise « toute seule ». */}
      {photoMode ? (
        <BurstPhotoCapture onUploaded={handlePhotoUploaded} onCancel={() => setPhotoMode(false)} />
      ) : (
        <>
          <BarcodeScanner onCode={handleCode} continuous />
          {/* Le neuvième cas de l'étagère : le livre sans code-barres, sans
              quitter la rafale (#108). */}
          <Button type="button" variant="ghost" onClick={() => setPhotoMode(true)}>
            Pas de code-barres — photographier
          </Button>
        </>
      )}

      <p className="text-sm text-ink2" aria-live="polite">
        <strong className="text-ink">{addedCount}</strong> {pluralNoun(addedCount, "ajouté")}
        {toCompleteCount > 0 && ` · ${toCompleteCount} à compléter`}
      </p>

      {/* La pastille de la boîte (#130, #131) — la feuille partagée avec le scan
          unitaire ; le compte d'avant la session arrive en streaming. */}
      <Suspense fallback={null}>
        <PendingInboxLink count={pendingInboxCount} sessionBoxCount={sessionBoxCount} />
      </Suspense>

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item) => {
            // Le rangement réel quand on le connaît (#139), le statut sinon.
            const badge =
              item.status === "added" && item.intent ? ADDED_BADGE[item.intent] : STATUS_BADGE[item.status];
            return (
              <li key={item.key} className="flex items-center gap-3 rounded-card border border-line bg-card px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{item.title ?? item.code ?? "Sans code"}</p>
                  {item.message && <p className="truncate text-xs text-ink3">{item.message}</p>}
                </div>

                {/* La catégorie se corrige ICI, sans interrompre le scan : une
                    puce, un tiroir partagé. Le « ? » ne s'affiche que sur les
                    devinettes (§5.5) — l'œil va où le doute est. */}
                {item.status === "added" && item.category !== null && item.bookId !== null && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({ key: item.key, bookId: item.bookId!, category: item.category! })
                    }
                    className="shrink-0 rounded-full border border-line px-2.5 py-1 text-xs text-ink2"
                  >
                    {CATEGORY_LABELS[item.category]}
                    {item.categoryGuessed && <span className="ml-1 text-amber">?</span>}
                  </button>
                )}
                <Badge state={badge.state}>{badge.label}</Badge>

                {/* Le rattrapage d'erreur : on scanne vite, on se trompe de
                    livre. Réversible (rescanner le ressuscite), donc pas de
                    confirmation — elle casserait la cadence. */}
                {item.status !== "resolving" && (
                  <button
                    type="button"
                    aria-label={`Retirer ${item.title ?? item.code ?? "cette ligne"}`}
                    disabled={removingKey === item.key}
                    onClick={() => removeItem(item)}
                    className="shrink-0 px-1 text-lg leading-none text-ink3 disabled:opacity-40"
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* UN seul tiroir monté, recyclé pour toutes les lignes : c'est ce qui
          garde la liste légère même après 80 scans. */}
      <CategoryDrawer
        open={editing !== null}
        bookId={editing?.bookId ?? null}
        value={editing?.category ?? "bd"}
        onClose={() => setEditing(null)}
        onError={setError}
        onChanged={(category) => {
          if (editing) patch(editing.key, { category, categoryGuessed: false });
          setEditing(null);
        }}
      />
    </section>
  );
}
