import { formatPublishedDate, PUBLISHED_DATE_LABELS } from "@/lib/books/published-date";

/**
 * La date de parution sous une ligne de livre (#357, décision 5) — montrée
 * quand la liste est triée par parution, sinon l'ordre ne se comprend pas.
 * Partagée par la Pile, la Biblio et le Journal.
 */
export function PublishedDateMeta({ date }: { date: string | null }) {
  return (
    <div className="mt-0.5 truncate text-ink3">
      {date === null ? PUBLISHED_DATE_LABELS.rowUnknown : `${PUBLISHED_DATE_LABELS.rowPrefix} ${formatPublishedDate(date)}`}
    </div>
  );
}
