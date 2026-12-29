"use client";

import { type ReactNode, useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NETWORK_ERROR_MESSAGE } from "@/lib/books/errors";
import { confirmDisplayName } from "@/lib/profile/actions";
import { type CardName, DISPLAY_NAME_MAX_LENGTH, normalizeDisplayName } from "@/lib/profile/display-name";
import { SHARE_COPY } from "@/lib/share/copy";

/**
 * La porte du nom de la carte image (#403, specs §4.15) : une carte faite pour
 * circuler n'écrit qu'un pseudo CHOISI. Tant que le compte n'a pas confirmé le
 * sien (nom Google ou début d'email par défaut), la partie image de la feuille
 * est remplacée par ce petit formulaire — pré-rempli, modifiable. Le confirmer
 * l'enregistre (`confirmDisplayName`, qui n'écrase jamais un choix fait entre-
 * temps ailleurs) ; la carte apparaît aussitôt, et le focus la suit.
 *
 * Confirmer son pseudo ne fait PAS entrer au cercle : le compte ne devient pas
 * cherchable (§4.14). Le texte d'antenne, sans pseudo, n'attend rien.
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
  const titleId = useId();
  const errorId = useId();
  // Après confirmation, le formulaire disparaît : sans ce relais, le focus
  // tomberait sur <body>, hors du dialogue (review #404).
  const cardRef = useRef<HTMLDivElement>(null);
  const confirmedHere = useRef(false);
  useEffect(() => {
    if (confirmedName !== null && confirmedHere.current) cardRef.current?.focus();
  }, [confirmedName]);

  if (confirmedName !== null) {
    return (
      <div ref={cardRef} tabIndex={-1} className="outline-none">
        {children(confirmedName)}
      </div>
    );
  }

  return (
    <form
      className="rounded-xl border border-line bg-card2 p-3"
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault();
        const normalized = normalizeDisplayName(input);
        if (!normalized.ok) {
          setError(normalized.error);
          return;
        }
        setError(null);
        startTransition(async () => {
          try {
            const result = await confirmDisplayName(normalized.value);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            confirmedHere.current = true;
            setConfirmedName(result.name);
          } catch {
            // Une action serveur injoignable rejette : sans ce filet, l'erreur
            // remonterait jusqu'à l'écran d'erreur global (review #404).
            setError(NETWORK_ERROR_MESSAGE);
          }
        });
      }}
    >
      <h3 id={titleId} className="text-sm font-extrabold text-ink">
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
          aria-describedby={error === null ? undefined : errorId}
          placeholder={COPY.placeholder}
          autoComplete="nickname"
          className={INPUT_CLASS}
        />
        <Button type="submit" disabled={isPending} aria-busy={isPending}>
          {isPending ? COPY.pending : COPY.confirm}
        </Button>
      </div>
      {error !== null && (
        <p id={errorId} role="alert" className="mt-2 text-sm text-red">
          {error}
        </p>
      )}
    </form>
  );
}
