"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import { CardNameGate } from "@/components/share/card-name-gate";
import { CopyFallback } from "@/components/share/copy-fallback";
import { ShareSheetDialog } from "@/components/share/share-sheet-dialog";
import { useShareText } from "@/components/share/use-share-text";
import { YearCardComposer } from "@/components/year-review/year-card-composer";
import { Toast } from "@/components/ui/toast";
import { NETWORK_ERROR_MESSAGE } from "@/lib/books/errors";
import type { YearPalmares } from "@/lib/circle/year-palmares";
import { localMonthOfTimestamp } from "@/lib/dates";
import type { CardName } from "@/lib/profile/display-name";
import { YEAR_REVIEW_COPY as COPY } from "@/lib/year-review/copy";
import { electYearWork, removeYearWork } from "@/lib/year-review/actions";
import {
  deriveYearReview,
  resolveYearWork,
  yearWorkCandidates,
  type YearReviewData,
  type YearReviewFacts,
  type YearReviewPick,
  type YearWorkElection,
} from "@/lib/year-review/derive-year-review";
import { useDeviceToday } from "@/lib/hooks/use-device-today";
import { deriveYearShareCardData } from "@/lib/share/year-card-data";
import { yearReviewToText } from "@/lib/year-review/share-text";
import { buildYearReviewSlides, glowBackground } from "./year-review-slides";
import { YearWorkPicker } from "./year-work-picker";
import { toUpperText } from "@/lib/locale";

/**
 * La rétrospective plein écran (#370, specs §4.19). Le calcul se fait ICI,
 * côté client : « l'année est close » se juge au jour de l'APPAREIL, qu'on
 * attend avant de rien dériver (`useDeviceToday` — le serveur est en UTC, et
 * l'heure d'ouverture est minuit pile au réveillon).
 *
 * Une vraie modale : portée dans `<body>`, au-dessus de la barre d'onglets, le
 * reste de la page rendu `inert` (le Tab ne s'échappe pas vers une nav cachée)
 * — la route reste sous `(app)`, sans groupe de routes dédié pour un écran.
 */

const LINK_CLASSES =
  "inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-3 text-[15px] font-bold transition active:scale-[0.97] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

/** Le toast « Annuler » de l'œuvre de l'année reste le temps de se raviser. */
const UNDO_TOAST_DURATION_MS = 5000;

const FOCUS_BUTTON_CLASSES =
  "rounded-lg bg-card2 px-3 py-2 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-cyan";

type YearReviewStoryProps = {
  year: string;
  /** Les faits, sans le mois d'arrivée — calculé ici, au fuseau de l'appareil. */
  facts: Omit<YearReviewFacts, "arrivalMonth">;
  /** `profiles.created_at`, horodatage ISO. */
  arrivedAt: string | null;
  /** Le nom que la story et la carte image peuvent écrire : un pseudo confirmé seulement (#403). */
  cardName: CardName;
  /** La photo du profil, pour la carte image — l'initiale la remplace sinon. */
  avatarUrl: string | null;
  /** Là d'où l'on vient : le volet Bilan, ou les Stats (« Mes années »). */
  returnHref: string;
  /**
   * Le palmarès du cercle pour cette année (#372), dérivé côté serveur des
   * agrégats servis — `null` hors du cercle, sans ami qui ait quelque chose à
   * montrer, ou pour une année pas encore écoulée : l'écran ne s'empile pas.
   */
  palmares: YearPalmares | null;
  /**
   * L'élection de l'œuvre de l'année est-elle ouverte (#373) ? Non quand sa
   * lecture a échoué : on ne propose pas d'élire par-dessus une élection qu'on
   * ne voit pas — l'écran retombe sur la liste des coups de cœur.
   */
  canElectYearWork: boolean;
};

export function YearReviewStory({
  year,
  facts,
  arrivedAt,
  cardName,
  avatarUrl,
  returnHref,
  palmares,
  canElectYearWork,
}: YearReviewStoryProps) {
  const today = useDeviceToday();
  const review = useMemo(() => {
    if (today === null) return null;
    const arrivalMonth =
      arrivedAt === null ? null : localMonthOfTimestamp(arrivedAt);
    return deriveYearReview(year, today.slice(0, 7), {
      ...facts,
      arrivalMonth,
    });
  }, [today, year, facts, arrivedAt]);

  // Avant de connaître le jour de l'appareil : la silhouette du chargement.
  if (today === null || review === null) {
    return (
      <div
        role="status"
        aria-label={COPY.loading}
        className="fixed inset-0 z-40 grid place-items-center bg-bg0"
      >
        <div
          aria-hidden
          className="h-1 w-24 animate-pulse rounded-full bg-grad"
        />
      </div>
    );
  }

  if (review.kind !== "ready") {
    return (
      <ModalShell
        label={COPY.storyLabel(year)}
        glow={glowBackground(["violet", "cyan"])}
        returnHref={returnHref}
      >
        <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 overflow-y-auto px-6 py-12">
          <p aria-hidden className="text-4xl">
            {review.kind === "not-yet" ? "📼" : "🌱"}
          </p>
          <h1 className="text-3xl font-black text-ink">
            {review.kind === "not-yet"
              ? COPY.rendezVous.notYetTitle(year)
              : COPY.rendezVous.emptyTitle(year)}
          </h1>
          <p className="text-[15px] leading-relaxed text-ink2">
            {review.kind === "not-yet"
              ? COPY.rendezVous.notYet(year)
              : COPY.rendezVous.empty(year)}
          </p>
          <Link
            href={returnHref}
            replace
            className={`${LINK_CLASSES} mt-2 bg-grad text-bg0 shadow-grad`}
          >
            {COPY.rendezVous.back}
          </Link>
        </div>
      </ModalShell>
    );
  }

  // « Tes débuts » ne promet la suite que pour la DERNIÈRE année close.
  const isLatestClosedYear = Number(year) === Number(today.slice(0, 4)) - 1;
  return (
    <StoryPlayer
      data={review}
      cardName={cardName}
      avatarUrl={avatarUrl}
      returnHref={returnHref}
      isLatestClosedYear={isLatestClosedYear}
      palmares={palmares}
      canElectYearWork={canElectYearWork}
    />
  );
}

/**
 * Le calque modal commun (story et carte « rendez-vous ») : portail dans
 * `<body>`, tout le reste `inert` le temps de l'ouverture, Échap ramène d'où
 * l'on vient. `dialogRef` (facultatif) laisse l'appelant y rendre le focus.
 */
function ModalShell({
  label,
  glow,
  returnHref,
  onKeyDown,
  dialogRef: providedRef,
  children,
}: {
  label: string;
  glow: string;
  returnHref: string;
  onKeyDown?: (event: KeyboardEvent) => void;
  dialogRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const router = useRouter();
  const ownRef = useRef<HTMLDivElement>(null);
  const dialogRef = providedRef ?? ownRef;

  // Le reste du document sort de l'arbre d'accessibilité et du focus.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    dialog.focus();
    const siblings = Array.from(document.body.children).filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        !element.contains(dialog) &&
        !element.inert,
    );
    for (const element of siblings) element.inert = true;
    return () => {
      for (const element of siblings) element.inert = false;
    };
  }, [dialogRef]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Les raccourcis du navigateur (Alt+← = retour…) ne sont pas à nous.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      // Une feuille ouverte par-dessus (`ShareSheetDialog`, #371) arrête son
      // Échap sur `document` : il n'arrive jamais ici, la story reste ouverte.
      if (event.key === "Escape") {
        router.replace(returnHref);
        return;
      }
      onKeyDown?.(event);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onKeyDown, returnHref, router]);

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-bg0 outline-none"
      style={{ backgroundImage: glow }}
    >
      {children}
    </div>,
    document.body,
  );
}

function StoryPlayer({
  data,
  cardName,
  avatarUrl,
  returnHref,
  isLatestClosedYear,
  palmares,
  canElectYearWork,
}: {
  data: YearReviewData;
  cardName: CardName;
  avatarUrl: string | null;
  returnHref: string;
  isLatestClosedYear: boolean;
  palmares: YearPalmares | null;
  canElectYearWork: boolean;
}) {
  // Le partage (#371) : la feuille Texte / Image depuis le récap. La feuille,
  // le toast et le repli de copie vivent DANS le calque — le reste du document
  // est `inert`, ils y seraient inaccessibles.
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Le seul toast à geste : « Annuler » après un retrait ou un changement d'élue.
  const [toastUndo, setToastUndo] = useState<(() => void) | null>(null);
  const showToast = useCallback((message: string, undo: (() => void) | null = null) => {
    setToastMessage(message);
    setToastUndo(() => undo);
  }, []);
  const dismissToast = useCallback(() => {
    setToastMessage(null);
    setToastUndo(null);
  }, []);

  // L'œuvre de l'année (#373) : le tap s'affiche AVANT la réponse du serveur
  // (optimisme = règle, epic #330) ; la revalidation ramène l'élection
  // enregistrée, un échec la fait retomber et se dit au toast.
  const storedElection: YearWorkElection | null =
    data.yearWork === null ? null : { readingId: data.yearWork.readingId, comment: data.yearWork.comment };
  const [election, setOptimisticElection] = useOptimistic(storedElection);
  const [, startElection] = useTransition();
  // Le récit suit l'élection optimiste — l'écran ET le texte d'antenne.
  const shownData = useMemo(() => ({ ...data, yearWork: resolveYearWork(data.picks, election) }), [data, election]);
  const candidates = useMemo(() => yearWorkCandidates(data.picks), [data.picks]);

  // `undoTo` : l'élection à rendre si l'on se ravise — présente quand le geste
  // efface quelque chose (retrait, changement d'élue). Un tap égaré dans une
  // story où l'on tape pour avancer se rattrape ainsi (review #423).
  const changeElection = useCallback(
    function change(next: YearWorkElection | null, success: string, undoTo?: YearWorkElection | null) {
      startElection(async () => {
        setOptimisticElection(next);
        try {
          const result =
            next === null ? await removeYearWork(data.year) : await electYearWork(data.year, next.readingId, next.comment);
          if (!result.ok) showToast(result.error);
          else if (undoTo === undefined) showToast(success);
          else showToast(success, () => change(undoTo, COPY.yearWork.restored));
        } catch {
          // Serveur injoignable : la Server Action rejette. Sans ce catch,
          // l'erreur de la transition remonterait à l'error boundary globale et
          // emporterait l'app (review #423) — l'élection optimiste retombe seule.
          showToast(NETWORK_ERROR_MESSAGE);
        }
      });
    },
    [data.year, setOptimisticElection, showToast],
  );
  const toggleYearWork = useCallback(
    (candidate: YearReviewPick) =>
      election?.readingId === candidate.readingId
        ? changeElection(null, COPY.yearWork.retracted, election)
        : changeElection(
            { readingId: candidate.readingId, comment: null },
            COPY.yearWork.elected(candidate.title),
            election ?? undefined,
          ),
    [election, changeElection],
  );
  const saveYearWorkComment = useCallback(
    (comment: string) =>
      election !== null && changeElection({ readingId: election.readingId, comment: comment.trim() || null }, COPY.yearWork.commentSaved),
    [election, changeElection],
  );

  const yearWorkPicker = useMemo(
    () =>
      !canElectYearWork || candidates.length === 0 ? null : (
        <YearWorkPicker
          candidates={candidates}
          elected={shownData.yearWork}
          onToggle={toggleYearWork}
          onSaveComment={saveYearWorkComment}
        />
      ),
    [canElectYearWork, candidates, shownData.yearWork, toggleYearWork, saveYearWorkComment],
  );
  const slides = useMemo(
    () => buildYearReviewSlides(shownData, { isLatestClosedYear, palmares, yearWorkPicker }),
    [shownData, isLatestClosedYear, palmares, yearWorkPicker],
  );
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { shareText, fallbackText } = useShareText(showToast);
  const closeShare = useCallback(() => setIsShareOpen(false), []);
  const isFirst = index === 0;
  const isLast = index === slides.length - 1;
  const slide = slides[index];

  const go = useCallback(
    (offset: number) =>
      setIndex((current) =>
        Math.max(0, Math.min(slides.length - 1, current + offset)),
      ),
    [slides.length],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      // La feuille ouverte garde le clavier : les flèches ne tournent pas les écrans derrière elle.
      if (isShareOpen) return;
      // Un champ en cours d'écriture (le mot de l'œuvre de l'année, #373) garde ses flèches.
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        go(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(-1);
      }
    },
    [go, isShareOpen],
  );

  // Un bouton qui disparaît (« Revoir depuis le début ») laisserait le focus
  // sur `<body>` : à chaque écran, le focus revient au calque s'il l'a quitté.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
  }, [index]);

  // Un tap sur le contenu : le tiers gauche recule, le reste avance — sauf sur
  // un lien, un bouton ou ce qui est marqué `data-no-tap` (le repli de copie).
  const onTap = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("a, button, [data-no-tap]"))
      return;
    const bounds = event.currentTarget.getBoundingClientRect();
    go(event.clientX - bounds.left < bounds.width / 3 ? -1 : 1);
  };

  return (
    <ModalShell
      label={COPY.storyLabel(data.year)}
      glow={glowBackground(slide.glow)}
      returnHref={returnHref}
      onKeyDown={handleKeyDown}
      dialogRef={dialogRef}
    >
      {/* La feuille de partage ouverte rend la story inerte (review #401) : ni Tab,
          ni bouton d'écran ne passent dessous. La feuille est sa sœur, pas sa fille. */}
      <div
        inert={isShareOpen}
        className="relative mx-auto flex w-full max-w-md flex-1 flex-col overflow-hidden pt-[max(env(safe-area-inset-top),0.75rem)]"
      >
        {/* La progression : un trait par écran. */}
        <div aria-hidden className="flex gap-1 px-4">
          {slides.map((candidate, position) => (
            <span
              key={candidate.key}
              className={`h-1 flex-1 rounded-full ${position < index ? "bg-ink" : position === index ? "bg-grad" : "bg-ink/20"}`}
            />
          ))}
        </div>

        <header className="relative z-20 flex items-center gap-3 px-4 pt-3">
          {/* La story plein écran se montre (antenne, capture) : comme la carte
              image, elle ne nomme qu'un pseudo CONFIRMÉ (#403, review #404). */}
          {cardName.confirmed && (
            <span
              aria-hidden
              className="grid size-9 place-items-center rounded-full bg-grad text-sm font-black text-bg0"
            >
              {/* `Array.from` découpe en caractères : un emoji en tête de pseudo reste entier. */}
              {toUpperText(Array.from(cardName.name)[0] ?? "")}
            </span>
          )}
          <span className="min-w-0 flex-1 leading-tight">
            {cardName.confirmed && (
              <span className="block truncate text-sm font-bold text-ink">
                {cardName.name}
              </span>
            )}
            <span className="block text-xs text-ink3">
              {COPY.formatTitle[data.format]} {data.year}
            </span>
          </span>
          <span className="text-xs font-bold tabular-nums text-ink3">
            {COPY.progress(index, slides.length)}
          </span>
          <Link
            href={returnHref}
            replace
            aria-label={COPY.close}
            className="grid size-11 place-items-center rounded-full text-xl text-ink2 transition hover:text-ink focus-visible:outline-2 focus-visible:outline-cyan"
          >
            ✕
          </Link>
        </header>

        {/* Le clavier et les lecteurs d'écran ont leurs vrais boutons, visibles
                au focus. `aria-disabled` plutôt que `disabled` : un bouton désactivé
                perdrait le focus au dernier écran. */}
        <div className="relative z-20 flex justify-between px-4">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-disabled={isFirst}
            className={`sr-only focus:not-sr-only aria-disabled:opacity-40 ${FOCUS_BUTTON_CLASSES}`}
          >
            {COPY.previous}
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-disabled={isLast}
            className={`sr-only focus:not-sr-only aria-disabled:opacity-40 ${FOCUS_BUTTON_CLASSES}`}
          >
            {COPY.next}
          </button>
        </div>

        {/* La zone de tap EST le contenu (il défile si l'écran est petit). `key`
                rejoue l'entrée à chaque écran ; `my-auto` centre sans rogner le haut
                d'un contenu qui déborde. */}
        <div
          aria-live="polite"
          onClick={onTap}
          className="relative z-10 flex flex-1 cursor-pointer flex-col overflow-y-auto px-6 pb-8 pt-4"
        >
          <div
            key={slide.key}
            className="my-auto animate-[slide-in_350ms_ease-out]"
          >
            {slide.content}
            {isLast && (
              <div className="mt-7 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsShareOpen(true)}
                  className={`${LINK_CLASSES} bg-grad text-bg0 shadow-grad`}
                >
                  {COPY.share.cta} ↗
                </button>
                <div data-no-tap>
                  <CopyFallback text={fallbackText} />
                </div>
                <button
                  type="button"
                  onClick={() => setIndex(0)}
                  className={`${LINK_CLASSES} border border-line bg-card2 text-ink`}
                >
                  {COPY.recap.restart}
                </button>
                <Link
                  href={returnHref}
                  replace
                  className={`${LINK_CLASSES} border border-line bg-card2 text-ink`}
                >
                  {COPY.recap.back}
                </Link>
              </div>
            )}
          </div>
        </div>

        {isFirst && (
          <div
            aria-hidden
            className="pointer-events-none flex justify-between px-6 pb-[max(env(safe-area-inset-bottom),1rem)] text-xs font-bold text-ink3"
          >
            <span>{COPY.tapBack}</span>
            <span>{COPY.tapNext}</span>
          </div>
        )}
      </div>

      {isShareOpen && (
        <ShareSheetDialog
          title={COPY.share.sheetTitle}
          onShareText={() => shareText(yearReviewToText(shownData), COPY.share.copied)}
          onClose={closeShare}
        >
          <CardNameGate cardName={cardName}>
            {(name) => (
              <YearCard data={data} name={name} avatarUrl={avatarUrl} onToast={showToast} onShared={closeShare} />
            )}
          </CardNameGate>
        </ShareSheetDialog>
      )}
      <Toast
        message={toastMessage}
        onDismiss={dismissToast}
        action={toastUndo === null ? undefined : { label: COPY.yearWork.undo, onClick: toastUndo }}
        // Le temps de se raviser : plus long qu'une simple confirmation.
        duration={toastUndo === null ? undefined : UNDO_TOAST_DURATION_MS}
      />
    </ModalShell>
  );
}

/** La carte image de l'année, avec le nom confirmé (#403) — mémoïsée : le composeur redessine quand `cardData` change d'identité. */
function YearCard({
  data,
  name,
  avatarUrl,
  onToast,
  onShared,
}: {
  data: YearReviewData;
  name: string;
  avatarUrl: string | null;
  onToast: (message: string) => void;
  onShared: () => void;
}) {
  const cardData = useMemo(() => deriveYearShareCardData(data, name), [data, name]);
  return (
    <YearCardComposer
      data={cardData}
      avatarUrl={avatarUrl}
      fileName={`objectif-pal-annee-${data.year}.jpg`}
      onToast={onToast}
      onShared={onShared}
    />
  );
}
