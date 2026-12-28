import { SHARE_COPY } from "@/lib/share/copy";

/**
 * Le repli quand la copie automatique est bloquée (#245) : le texte dans une
 * zone sélectionnable — un échec muet est interdit pour le geste du livrable.
 */
export function CopyFallback({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p role="alert" className="text-sm text-ink2">
        {SHARE_COPY.copyBlocked}
      </p>
      <textarea
        readOnly
        value={text}
        rows={text.split("\n").length}
        onFocus={(event) => event.target.select()}
        className="rounded-xl border border-line bg-card2 p-3 font-mono text-sm text-ink"
      />
    </div>
  );
}
