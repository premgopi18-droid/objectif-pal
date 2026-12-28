"use client";

import { useCallback, useState } from "react";

/**
 * Le partage d'un TEXTE d'antenne (bilan du mois, rétrospective de l'année) —
 * extrait de la vue du bilan (#371) pour servir aux deux.
 *
 * Le partage NATIF d'abord (#245) : la feuille iOS/Android, qui contient déjà
 * « Copier » parmi ses cibles. Refermer la feuille n'est pas une erreur. Sinon
 * le presse-papiers ; et s'il refuse (permission, focus), un échec muet est
 * interdit pour LE geste du livrable : le texte revient en `fallbackText`, à
 * afficher dans une zone sélectionnable (`CopyFallback`).
 */
export function useShareText(onCopied: (message: string) => void) {
  const [fallbackText, setFallbackText] = useState<string | null>(null);

  const shareText = useCallback(
    async (text: string, copiedMessage: string) => {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ text });
          setFallbackText(null); // un repli d'un essai précédent n'a plus lieu d'être (review #401)
          return; // Partagé — ou copié via la feuille native, c'est son affaire.
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
          // Autre refus (permission, contexte) : on retombe sur la copie.
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        setFallbackText(null);
        onCopied(copiedMessage);
      } catch {
        setFallbackText(text);
      }
    },
    [onCopied],
  );

  return { shareText, fallbackText };
}
