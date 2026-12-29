import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/locale";

/**
 * « Afficher plus » d'une liste rendue par fenêtres (#333, item 5 —
 * `useListWindow`) : les lignes sont déjà sur l'appareil, aucun chargement à
 * attendre. Rien à afficher quand tout est là.
 */
export function ShowMoreButton({ hiddenCount, onShowMore }: { hiddenCount: number; onShowMore: () => void }) {
  if (hiddenCount <= 0) return null;
  return (
    <Button type="button" variant="ghost" block onClick={onShowMore}>
      Afficher plus ({pluralize(hiddenCount, "livre restant", "livres restants")})
    </Button>
  );
}
