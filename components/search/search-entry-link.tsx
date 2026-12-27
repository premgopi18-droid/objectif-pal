import { Search } from "lucide-react";
import Link from "next/link";
import { LIBRARY_SEARCH_COPY, type SearchOrigin } from "@/lib/search/copy";

/**
 * La porte de la loupe (#382) : à côté du titre de la Biblio et du Journal,
 * là où l'on cherche un livre. Une cible de 44 px, un libellé explicite.
 */
export function SearchEntryLink({ from }: { from: SearchOrigin }) {
  return (
    <Link
      href={`/recherche?depuis=${from}`}
      aria-label={LIBRARY_SEARCH_COPY.entryLabel}
      className="grid size-11 flex-none place-items-center rounded-xl border border-line bg-card text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
    >
      <Search aria-hidden="true" className="size-5" />
    </Link>
  );
}

/** Le titre d'une page qui ouvre la loupe : le h1 à gauche, la loupe à droite. */
export function TitleWithSearch({ title, from }: { title: string; from: SearchOrigin }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{title}</h1>
      <SearchEntryLink from={from} />
    </div>
  );
}
