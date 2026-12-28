"use client";

import { useMemo } from "react";
import { CardComposer } from "@/components/share/card-composer";
import { ShareSheetDialog } from "@/components/share/share-sheet-dialog";
import { deriveShareCardData } from "@/lib/share/card-data";
import type { MonthlyReport } from "@/lib/scoring/types";

/**
 * La feuille de partage du bilan (specs §4.15, issue #263) : Texte (le
 * conducteur, inchangé) ou Image (la carte). Le dialogue est commun avec la
 * rétrospective (#371, `ShareSheetDialog`) ; le rendu, les thèmes et le geste
 * de partage vivent dans le `CardComposer` (partagé avec la carte d'invité).
 */

type ShareSheetProps = {
  report: MonthlyReport;
  displayName: string;
  avatarUrl: string | null;
  /** Le partage TEXTE existant (feuille native → repli copie) — réutilisé tel quel. */
  onShareText: () => void;
  onClose: () => void;
  onToast: (message: string) => void;
};

export function ShareSheet({ report, displayName, avatarUrl, onShareText, onClose, onToast }: ShareSheetProps) {
  // Mémoïsée : le composeur re-dessine quand `data` change d'identité.
  const cardData = useMemo(() => deriveShareCardData(report, displayName), [report, displayName]);

  return (
    <ShareSheetDialog title="Partager mon bilan" onShareText={onShareText} onClose={onClose}>
      <CardComposer
        data={cardData}
        avatarUrl={avatarUrl}
        fileName={`objectif-pal-bilan-${report.month}.jpg`}
        onToast={onToast}
        onShared={onClose}
      />
    </ShareSheetDialog>
  );
}
