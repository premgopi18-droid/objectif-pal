"use client";

import dynamic from "next/dynamic";
import { ErrorAlert } from "@/components/error-alert";
import { Button } from "@/components/ui/button";
import { Toast } from "@/components/ui/toast";
import {
  recordOwnedPastReading,
  recordOwnership,
  recordPastReading,
  recordPurchase,
  startReading,
  type BookInput,
  type ScanActionResult,
} from "@/lib/books/actions";
import { recordLoan } from "@/lib/books/loan-actions";
import { recordWish } from "@/lib/books/wishlist-actions";
import { formatBookSubtitle } from "@/lib/books/format";
import type { CodelessKind } from "@/lib/books/match-codeless";
import { LOAN_COPY } from "@/lib/loans/copy";
import { codelessMatchTitle, WISHLIST_COPY } from "@/lib/wishlist/copy";
import { wishOriginOf, type BookFlowDoor } from "./book-flow-state";
import { GCD_UNNUMBERED_ISSUE_NUMBER } from "@/lib/resolution/types";
import { SCORING_SCALE } from "@/lib/scoring/scale";
import { BookActionSheet } from "./book-action-sheet";
import { ManualEntryForm } from "./manual-entry-form";
import { ScreenTitle } from "./screen-title";
import type { BookFlow, SheetStep } from "./use-book-flow";

/**
 * La feuille « Changer la couverture » en import DYNAMIQUE (fluidité #332,
 * item 11) : un geste rare, dont tout le sous-arbre (candidates, partage,
 * mutations) pesait sur le premier chargement de `/` — l'écran le plus pressé
 * de l'app. Le chunk ne part qu'au premier rendu de la feuille ; `ssr: false`
 * — elle ne s'ouvre qu'après un geste.
 */
const CoverChooserSheet = dynamic(
  () => import("@/components/covers/cover-chooser-sheet").then((module) => module.CoverChooserSheet),
  { ssr: false },
);

/** Le malus affiché vient du barème — jamais recopié en dur (CLAUDE.md). */
const PENALTY_POINTS = Math.abs(SCORING_SCALE.unreadPurchasePenalty);

/** Le libellé d'un numéro dans les listes de choix — « [nn] » GCD = sans numéro (issue #58). */
const issueNumberLabel = (number: string) => (number === GCD_UNNUMBERED_ISSUE_NUMBER ? "Sans numéro" : `#${number}`);

/**
 * Les gestes qui notent un livre HORS de la bibliothèque — l'envie (#384),
 * l'emprunt (#164). La fiche a pu exister (un emprunt lu, un livre cédé) : le
 * toast ne dit pas « il était déjà dans ta bibliothèque » d'un livre qu'on note
 * justement parce qu'il n'y est pas.
 */
const asNewToLibrary =
  <Args extends unknown[]>(action: (...args: Args) => Promise<ScanActionResult>) =>
  async (...args: Args): Promise<ScanActionResult> => {
    const result = await action(...args);
    return result.ok ? { ...result, bookAlreadyExisted: false } : result;
  };

/** « ♡ Envie » (#384) avec l'origine de sa porte. */
const wishFrom = (door: BookFlowDoor) =>
  asNewToLibrary((input: BookInput, wishedAt: string) => recordWish(input, wishedAt, wishOriginOf(input, door)));

const recordLoanFromScan = asNewToLibrary(recordLoan);

/**
 * La question et le ton de la bannière, par nature de la fiche sans code :
 * l'envie garde son magenta (#393), l'emprunt le neutre de ses badges (#426).
 */
const CODELESS_MATCH_BANNER: Record<
  CodelessKind,
  { question: string; accept: string; decline: string; declineLabel: string; className: string }
> = {
  wish: {
    question: WISHLIST_COPY.matchQuestion,
    accept: WISHLIST_COPY.matchAccept,
    decline: WISHLIST_COPY.matchDecline,
    declineLabel: WISHLIST_COPY.matchDeclineLabel,
    className: "border-magenta/40 bg-magenta/10",
  },
  loan: {
    question: LOAN_COPY.matchQuestion,
    accept: LOAN_COPY.matchAccept,
    decline: LOAN_COPY.matchDecline,
    declineLabel: LOAN_COPY.matchDeclineLabel,
    className: "border-line bg-card2",
  },
};

/**
 * « ♡ C'est l'envie que tu avais notée ? » (#393) ou « 📚 C'est l'emprunt que
 * tu avais noté ? » (#426). La série et le tome sous le titre (review #396,
 * I1) : de quoi reconnaître la fiche, ou voir que ce n'est pas elle.
 * `attaching` : la réponse « oui » est en vol.
 */
function CodelessMatchBanner({
  match,
  onAccept,
  onDecline,
}: {
  match: NonNullable<SheetStep["codelessMatch"]>;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const banner = CODELESS_MATCH_BANNER[match.kind];
  const subtitle = formatBookSubtitle(match.seriesName, match.issueNumber, null);
  return (
    <div role="group" aria-labelledby="codeless-match-question" className={`rounded-card border p-3 text-sm text-ink ${banner.className}`}>
      <p id="codeless-match-question">
        {banner.question} <span className="font-semibold">{codelessMatchTitle(match.title)}</span>
        {subtitle && <span className="block text-ink2">{subtitle}</span>}
      </p>
      <div className="mt-2 flex gap-2">
        <Button type="button" variant="ghost" disabled={match.attaching} onClick={onAccept}>
          {banner.accept}
        </Button>
        <Button type="button" variant="ghost" aria-label={banner.declineLabel} disabled={match.attaching} onClick={onDecline}>
          {banner.decline}
        </Button>
      </div>
    </div>
  );
}

const CHOICE_CLASS =
  "w-full rounded-xl border border-line bg-card px-4 py-3 text-left transition active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

/**
 * Les étapes du parcours d'un livre (`useBookFlow`) : attente, feuille
 * d'actions, « quel numéro ? », « quelle série ? », saisie manuelle — plus le
 * toast et la feuille couverture. Rien au repos : la porte (le viseur, la
 * recherche) rend alors son propre écran.
 */
export function BookFlowSteps({ flow }: { flow: BookFlow }) {
  const { state, performAction } = flow;
  return (
    <>
      {state.step === "loading" && (
        <div className="py-24 text-center">
          <p className="text-sm text-ink2">Résolution en cours…</p>
          {state.code !== null && (
            <p className="mt-2 font-mono text-sm text-ink3">
              {state.code} · {state.code.length} chiffres
            </p>
          )}
          <div className="mt-6 flex justify-center">
            {/* La porte de sortie : on n'attend pas la cascade. */}
            <Button type="button" variant="ghost" onClick={() => flow.skipToManual(state.manualFallback)}>
              Saisie manuelle
            </Button>
          </div>
        </div>
      )}

      {state.step === "sheet" && (
        <div className="flex flex-col gap-3">
          {state.error && <ErrorAlert message={state.error} />}
          {/* Une envie ou un emprunt SANS code qui ressemble au livre scanné
              (#393, #426) : on PROPOSE, jamais de fusion silencieuse. Un geste
              choisi sans répondre vaut « non » : le livre scanné devient sa
              propre fiche. */}
          {state.codelessMatch && (
            <CodelessMatchBanner
              match={state.codelessMatch}
              onAccept={() => void flow.acceptCodelessMatch()}
              onDecline={flow.dismissCodelessMatch}
            />
          )}
          {/* La bannière ne dit que du VRAI (#160) : « ta bibliothèque » =
              l'inventaire (règle partagée isInInventory), plus jamais la simple
              existence d'une fiche. Fiche connue hors inventaire et jamais lue
              (emprunt écarté, cédé sans lecture) → AUCUNE bannière : le
              pré-remplissage est un service silencieux, pas un statut. */}
          {/* Un emprunt lu, puis convoité (review #394, N4) : l'envie l'emporte sur « déjà lu » — on est en librairie. */}
          {/* L'emprunt en cours (#164) : jamais « ta bibliothèque » (#160), il est dans les emprunts — et ça d'abord,
              sans perdre « tu le relis ? » d'un livre réemprunté pour être relu (review #425, N6). */}
          {state.isLoaned && !state.isOwned ? (
            <p role="status" className="rounded-card border border-line bg-card2 p-3 text-sm text-ink">
              {state.wasFinished ? LOAN_COPY.onYourLoansReread : LOAN_COPY.onYourLoans}
            </p>
          ) : state.isInLibrary && (state.isOwned || (state.wasFinished && !state.isWished)) ? (
            <p className="rounded-card border border-amber/40 bg-amber/10 p-3 text-sm text-ink">
              {state.wasFinished ? "Tu l'as déjà lu — tu le relis ?" : "Déjà dans ta bibliothèque — tes infos sont pré-remplies."}
            </p>
          ) : (
            // L'envie (#384) : un livre hors inventaire, sur la liste — le scan en librairie.
            state.isWished && (
              // `status` : après « oui, c'est elle » (#393), la bannière qui apparaît est la confirmation (review #396, N6).
              <p role="status" className="rounded-card border border-magenta/40 bg-magenta/10 p-3 text-sm text-ink">
                {WISHLIST_COPY.onYourList}
              </p>
            )
          )}
          <BookActionSheet
            // Le livre de l'envie ou de l'emprunt remplace le livre scanné (#393, #426) : la feuille
            // repart de SES valeurs (titre, catégorie), pas de celles du scan.
            key={state.isInLibrary ? "library" : "scan"}
            book={state.book}
            scannedCode={state.scannedCode}
            isRereadingPrompt={state.wasFinished ?? false}
            isSubmitting={state.codelessMatch?.attaching === true}
            onStartReading={(input, date) => performAction(startReading, input, date, "Lecture commencée !")}
            onPurchase={(input, date) =>
              performAction(recordPurchase, input, date, `Achat enregistré (−${PENALTY_POINTS}, effaçable).`)
            }
            onOwn={(input, ownedSince) => performAction(recordOwnership, input, ownedSince, "Ajouté à ta bibliothèque.")}
            onPastReading={(input, finishedAt, lender) =>
              // L'emprunt (#113) : lecture seule, aucune possession fabriquée — et sa source (#439).
              performAction(
                (bookInput: BookInput, date: string | null) => recordPastReading(bookInput, date, undefined, lender),
                input,
                finishedAt,
                finishedAt === null ? "Marqué comme lu (emprunt)." : "Lecture d'emprunt enregistrée.",
              )
            }
            onOwnedPastReading={(input, finishedAt) =>
              // Par défaut, « déjà lu » range AUSSI le livre dans l'étagère —
              // aligné sur la rafale et le titre de section (#113, §4.13).
              performAction(recordOwnedPastReading, input, finishedAt, finishedAt === null ? "Marqué comme lu." : "Lecture enregistrée.")
            }
            onWish={(input, wishedAt) => performAction(wishFrom(flow.door), input, wishedAt, WISHLIST_COPY.saved)}
            onLoan={(input, borrowedAt, details) =>
              performAction(
                (bookInput: BookInput, date: string | null) => recordLoanFromScan(bookInput, date, details),
                input,
                borrowedAt,
                LOAN_COPY.saved,
              )
            }
            onCancel={() => flow.reset()}
          />
        </div>
      )}

      {state.step === "pick-issue" && (
        <section className="flex flex-col gap-3">
          <ScreenTitle subtitle="Quel numéro ?">{state.seriesName}</ScreenTitle>
          <ul className="flex flex-col gap-2">
            {state.issues.map((issue) => (
              <li key={issue.gcdId}>
                <button
                  type="button"
                  onClick={() => flow.resolvePickedIssue(issue.gcdId, state.scannedCode, { seriesName: state.seriesName })}
                  className={CHOICE_CLASS}
                >
                  <span className="font-semibold text-ink">{issueNumberLabel(issue.number)}</span>
                  {issue.title && <span className="ml-2 text-sm text-ink2">{issue.title}</span>}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => flow.openManual({ scannedCode: state.scannedCode, initialValues: { seriesName: state.seriesName } })}
            className="py-2 text-sm text-ink3"
          >
            Aucun de ceux-là — saisie manuelle
          </button>
        </section>
      )}

      {state.step === "pick-series" && (
        <section className="flex flex-col gap-3">
          <ScreenTitle>Plusieurs séries partagent ce code</ScreenTitle>
          <ul className="flex flex-col gap-4">
            {state.candidates.map((candidate) => (
              <li key={candidate.seriesId}>
                <p className="mb-1.5 font-semibold text-ink">
                  {candidate.seriesName}
                  {candidate.publisher && <span className="ml-2 text-sm font-normal text-ink2">{candidate.publisher}</span>}
                </p>
                <div className="flex flex-wrap gap-2">
                  {candidate.issues.map((issue) => (
                    <button
                      key={issue.gcdId}
                      type="button"
                      onClick={() => flow.resolvePickedIssue(issue.gcdId, state.scannedCode, { seriesName: candidate.seriesName })}
                      className="rounded-full border border-line bg-card px-3.5 py-1.5 text-sm text-ink transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
                    >
                      {issueNumberLabel(issue.number)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => flow.openManual({ scannedCode: state.scannedCode })} className="py-2 text-sm text-ink3">
            Aucun de ceux-là — saisie manuelle
          </button>
        </section>
      )}

      {state.step === "manual" && (
        <ManualEntryForm
          scannedCode={state.scannedCode}
          suggestedCoverUrl={state.suggestedCoverUrl}
          initialValues={state.initialValues}
          onSubmit={flow.submitManual}
          onCancel={() => flow.reset()}
        />
      )}

      {/* La feuille couverture, ouverte depuis le toast (item 6) ; la vignette
          changée reste dans la feuille elle-même (elle relit l'état réel). */}
      <CoverChooserSheet
        book={flow.coverSheetBook}
        onClose={() => flow.setCoverSheetBook(null)}
        onChanged={(_bookId, cover) => flow.setCoverSheetBook((previous) => (previous ? { ...previous, ...cover } : previous))}
      />
      <Toast
        message={flow.toast?.message ?? null}
        action={flow.toast?.action}
        duration={flow.toast?.action ? 5000 : 2600}
        onDismiss={flow.dismissToast}
      />
    </>
  );
}
