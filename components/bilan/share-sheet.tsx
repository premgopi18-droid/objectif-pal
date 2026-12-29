"use client";

import { useMemo } from "react";
import { CardComposer } from "@/components/share/card-composer";
import { CardNameGate } from "@/components/share/card-name-gate";
import { ShareSheetDialog } from "@/components/share/share-sheet-dialog";
import type { CardName } from "@/lib/profile/display-name";
import { deriveShareCardData } from "@/lib/share/card-data";
import type { MonthlyReport } from "@/lib/scoring/types";

/**
 * La feuille de partage du bilan (specs §4.15, issue #263) : Texte (le
 * conducteur, inchangé) ou Image (la carte). Le dialogue est commun avec la
 * rétrospective (#371, `ShareSheetDialog`) ; le rendu, les thèmes et le geste
 * de partage vivent dans le `CardComposer` (partagé avec la carte d'invité).
 * L'image n'écrit qu'un pseudo confirmé (#403, `CardNameGate`).
 */

type ShareSheetProps = {
  report: MonthlyReport;
  cardName: CardName;
  avatarUrl: string | null;
  /** Le partage TEXTE existant (feuille native → repli copie) — réutilisé tel quel. */
  onShareText: () => void;
  onClose: () => void;
  onToast: (message: string) => void;
};

export function ShareSheet({ report, cardName, avatarUrl, onShareText, onClose, onToast }: ShareSheetProps) {
  return (
    <ShareSheetDialog title="Partager mon bilan" onShareText={onShareText} onClose={onClose}>
      <CardNameGate cardName={cardName}>
        {(name) => (
          <MonthCard report={report} name={name} avatarUrl={avatarUrl} onToast={onToast} onShared={onClose} />
        )}
      </CardNameGate>
    </ShareSheetDialog>
  );
}

function MonthCard({
  report,
  name,
  avatarUrl,
  onToast,
  onShared,
}: {
  report: MonthlyReport;
  name: string;
  avatarUrl: string | null;
  onToast: (message: string) => void;
  onShared: () => void;
}) {
  // Mémoïsée : le composeur re-dessine quand `data` change d'identité.
  const cardData = useMemo(() => deriveShareCardData(report, name), [report, name]);
  return (
    <CardComposer
      data={cardData}
      avatarUrl={avatarUrl}
      fileName={`objectif-pal-bilan-${report.month}.jpg`}
      onToast={onToast}
      onShared={onShared}
    />
  );
}
