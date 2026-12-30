"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { Button, buttonClassName } from "@/components/ui/button";
import { CATALOG_SCREEN_COPY } from "@/lib/catalog/copy";
import { BarcodeScanner } from "./barcode-scanner";
import { BookFlowSteps } from "./book-flow-steps";
import { BurstMode } from "./burst-mode";
import { hasBurstSession } from "./burst-session";
import { unlockSound } from "@/lib/scan/beep";
import { PendingInboxLink } from "./pending-inbox-link";
import { GradientWord, ScreenTitle } from "./screen-title";
import { useBookFlow } from "./use-book-flow";

/**
 * L'écran de scan — specs §5.3 : la porte du viseur. Le parcours d'un livre
 * (feuille, « quel numéro ? », saisie manuelle) est partagé avec la recherche
 * catalogue (`useBookFlow`, #383) ; ici vivent le viseur, le code tapé et la
 * rafale.
 */

/** Le lien du Scanner vers la recherche (#383) : « Pas de code-barres ? Cherche-le ». */
const SEARCH_FROM_SCANNER_HREF = "/recherche?depuis=scanner";

/**
 * `pendingInboxCount` : le compteur de la boîte de finition, en PROMESSE depuis
 * le serveur (#331 item 5) — l'écran monte sans l'attendre, la caméra part tout
 * de suite ; seule la pastille (`PendingInboxLink`, sous Suspense) le lit.
 */
export function ScanScreen({ pendingInboxCount = 0 }: { pendingInboxCount?: Promise<number> | number }) {
  const flow = useBookFlow();
  const { state } = flow;
  const [manualCode, setManualCode] = useState("");
  // Le scan d'étagère (#101 lot C) : un mode plein écran, sa propre boucle.
  const [isBurst, setIsBurst] = useState(false);

  // Une session de rafale interrompue par une navigation (aller compléter la
  // boîte de finition) REPREND toute seule (#131) — en effet, pas dans
  // l'initialisation : l'HTML serveur ne connaît pas sessionStorage, et un
  // état initial divergent casserait l'hydratation.
  useEffect(() => {
    // Un seul re-rendu, une seule fois au montage, sur condition rare : le
    // « cascading render » que la règle craint n'existe pas ici — et
    // l'alternative (initialiser l'état depuis sessionStorage) diverge du HTML
    // serveur et casse l'hydratation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hasBurstSession()) setIsBurst(true);
  }, []);

  if (isBurst) {
    // La sortie repart d'une porte propre, comme avant l'extraction (review #392, N2) : ni
    // l'avis d'avant la rafale, ni une feuille rouverte par un geste refusé pendant.
    return (
      <BurstMode
        pendingInboxCount={pendingInboxCount}
        onExit={() => {
          setIsBurst(false);
          flow.reset();
        }}
      />
    );
  }

  // La section du scanner est TOUJOURS montée (item 7), cachée hors du repos :
  // le flux caméra reste ouvert en veille pendant la feuille, la reprise ne
  // rejoue ni getUserMedia ni l'autofocus. Elle est DÉMONTÉE quand la feuille
  // couverture est ouverte (photo : deux flux ne cohabitent pas) et en rafale
  // (son propre scanner). Les étapes du parcours rendent SOUS elle.
  const isIdle = state.step === "idle";
  return (
    <>
      <section className={`flex flex-col gap-4 ${isIdle ? "" : "hidden"}`} aria-hidden={!isIdle}>
        <ScreenTitle subtitle="Vise le code-barres, le reste suit.">
          Scanner <GradientWord>un bouquin</GradientWord>
        </ScreenTitle>
        {state.step === "idle" && state.notice && (
          <p role="alert" className="rounded-card border border-amber/40 bg-amber/10 p-3 text-sm text-ink">
            {state.notice}
          </p>
        )}
        {flow.coverSheetBook === null && <BarcodeScanner onCode={flow.lookup} paused={!isIdle} />}

        {/* Le champ « search » du proto (§5) : surface --card, une pill. */}
        <form
          className="flex items-center gap-2 rounded-2xl border border-line bg-card px-4 py-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (manualCode.trim()) void flow.lookup(manualCode.trim());
          }}
        >
          <input
            value={manualCode}
            onChange={(event) => setManualCode(event.target.value)}
            inputMode="numeric"
            placeholder="Ou tape le code-barres…"
            aria-label="Code-barres"
            className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink3 focus-visible:outline-none"
          />
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-ink2 transition active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan disabled:opacity-40"
          >
            Chercher
          </button>
        </form>

        {/* Sans code-barres, on cherche d'abord (#383) : le catalogue trouve
            l'édition et ses infos ; la saisie à la main reste au bout de la
            recherche, pré-remplie avec ce qui a été tapé. */}
        <Link href={SEARCH_FROM_SCANNER_HREF} className={buttonClassName("ghost", true)}>
          {CATALOG_SCREEN_COPY.scannerEntry}
        </Link>
        <button
          type="button"
          onClick={() => flow.openManual({ scannedCode: null })}
          className="-mt-2 min-h-11 py-2 text-sm text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        >
          Saisie manuelle
        </button>

        {/* L'entrée du scan d'étagère (#101 lot C) — un mode à part, pas un
            réglage du scan normal : l'intention y vaut pour toute la session. */}
        {/* Le tap d'entrée est le geste qui réveille le bip de la rafale (#138, politique d'autoplay). */}
        <Button
          type="button"
          variant="ghost"
          block
          onClick={() => {
            unlockSound();
            setIsBurst(true);
          }}
        >
          Scanner une étagère (rafale)
        </Button>

        {/* La pastille : impossible d'oublier ce qui attend, jamais intrusive.
            Sous Suspense : le compte arrive en streaming, rien ne l'attend. */}
        <Suspense fallback={null}>
          <PendingInboxLink count={pendingInboxCount} className="text-center" />
        </Suspense>
      </section>
      <BookFlowSteps flow={flow} />
    </>
  );
}
