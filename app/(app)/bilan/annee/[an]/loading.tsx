/**
 * Le temps du chargement de la rétrospective : le fond de la story, plein
 * écran, sans la silhouette du bilan mensuel (le `loading.tsx` du Bilan
 * s'appliquerait sinon à ce segment imbriqué).
 */
export default function YearReviewLoading() {
  return (
    <div role="status" aria-label="Chargement de la rétrospective" className="fixed inset-0 z-40 grid place-items-center bg-bg0">
      <span className="sr-only">Chargement…</span>
      <div aria-hidden className="h-1 w-24 animate-pulse rounded-full bg-grad" />
    </div>
  );
}
