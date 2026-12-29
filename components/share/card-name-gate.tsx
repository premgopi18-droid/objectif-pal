"use client";

import { type ReactNode, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { updateDisplayName } from "@/lib/profile/actions";
import { type CardName, DISPLAY_NAME_MAX_LENGTH, normalizeDisplayName } from "@/lib/profile/display-name";
import { SHARE_COPY } from "@/lib/share/copy";

/**
 * La porte du nom de la carte image (#403, specs §4.15) : une carte faite pour
 * circuler n'écrit qu'un pseudo CHOISI. Tant que le compte n'a pas confirmé le
 * sien (nom Google ou début d'email par défaut), la partie image de la feuille
 * est remplacée par ce petit formulaire — pré-rempli, modifiable. Le confirmer
 * enregistre le pseudo (`updateDisplayName`, le geste du Profil) ; la carte
 * apparaît aussitôt avec lui. Le texte d'antenne, sans pseudo, n'attend rien.
 *
 * Confirmer son pseudo ne fait PAS entrer au cercle : le compte ne devient pas
 * cherchable (§4.14).
 */

const COPY = SHARE_COPY.nameGate;

const INPUT_CLASS =
  "min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2.5 text-base text-ink " +
  "placeholder:text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

type CardNameGateProps = {
  cardName: CardName;
  /** La carte, rendue avec le nom confirmé. */
  children: (name: string) => ReactNode;
};

export function CardNameGate({ cardName, children }: CardNameGateProps) {
  const [confirmedName, setConfirmedName] = useState<string | null>(cardName.confirmed ? cardName.name : null);
  const [input, setInput] = useState(cardName.confirmed ? cardName.name : cardName.suggestion);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (confirmedName !== null) return <>{children(confirmedName)}</>;

  return (
    <form
      className="rounded-xl border border-line bg-card2 p-3"
      aria-labelledby="card-name-gate-title"
      onSubmit={(event) => {
        event.preventDefault();
        const normalized = normalizeDisplayName(input);
        if (!normalized.ok) {
          setError(normalized.error);
          return;
        }
        setError(null);
        startTransition(async () => {
          const result = await updateDisplayName(normalized.value);
          if (result.ok) setConfirmedName(normalized.value);
          else setError(result.error);
        });
      }}
    >
      <h3 id="card-name-gate-title" className="text-sm font-extrabold text-ink">
        {COPY.title}
      </h3>
      <p className="mt-1 text-sm text-ink2">{COPY.explanation}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          aria-label={COPY.inputLabel}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : "card-name-gate-error"}
          placeholder={COPY.placeholder}
          autoComplete="nickname"
          className={INPUT_CLASS}
        />
        <Button type="submit" disabled={isPending}>
          {COPY.confirm}
        </Button>
      </div>
      {error !== null && (
        <p id="card-name-gate-error" role="alert" className="mt-2 text-sm text-red">
          {error}
        </p>
      )}
    </form>
  );
}
