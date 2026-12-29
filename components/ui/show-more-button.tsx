"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { LIST_WINDOW_SIZE } from "@/lib/hooks/use-list-window";
import { OWN_BOOKS_LIST_COPY } from "@/lib/search/copy";

/**
 * « Voir plus » d'une liste rendue par fenêtres (#333, item 5 —
 * `useListWindow`) : les lignes sont déjà sur l'appareil, aucun chargement à
 * attendre.
 *
 * Accessibilité (review #414) : la liste grandit SOUS le bouton, hors de la
 * vue d'un lecteur d'écran — une région polie annonce le nouveau compte, au
 * clic seulement (pas à chaque frappe de recherche). Au dernier lot, le bouton
 * disparaît : le focus passe au conteneur, en bas de la liste, au lieu de
 * tomber sur la page.
 */
export function ShowMoreButton({
  shownCount,
  totalCount,
  onShowMore,
}: {
  shownCount: number;
  totalCount: number;
  onShowMore: () => void;
}) {
  const hiddenCount = totalCount - shownCount;
  const containerRef = useRef<HTMLDivElement>(null);
  const isFocusPending = useRef(false);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (!isFocusPending.current) return;
    isFocusPending.current = false;
    if (hiddenCount <= 0) containerRef.current?.focus();
  }, [hiddenCount]);

  function showMore() {
    isFocusPending.current = true;
    setAnnouncement(OWN_BOOKS_LIST_COPY.shown(Math.min(shownCount + LIST_WINDOW_SIZE, totalCount), totalCount));
    onShowMore();
  }

  return (
    <div ref={containerRef} tabIndex={-1} className="focus:outline-none">
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {hiddenCount > 0 && (
        <Button type="button" variant="ghost" block onClick={showMore}>
          {OWN_BOOKS_LIST_COPY.showMore(hiddenCount)}
        </Button>
      )}
    </div>
  );
}
