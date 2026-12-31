"use client";

import { useId, useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { loadLenderSuggestions } from "@/lib/books/loan-actions";
import { LOAN_COPY } from "@/lib/loans/copy";
import { LENDER_NAME_MAX_LENGTH, LOAN_LENDER_KINDS, type LoanLender, type LoanLenderKind } from "@/lib/loans/lender";

/**
 * À qui j'emprunte (#439, specs §4.13) : la source, un nom libre, et, pour un
 * emprunt en cours, la date de retour. Partagé par la feuille du scan et la
 * petite feuille du segment « Emprunts ».
 *
 * « Non précisé » est le défaut et ne coûte aucun tap. Les noms passés de la
 * source choisie sont proposés par une `<datalist>` : on les charge au premier
 * choix d'une source ou au premier focus du nom (un emprunt qui a déjà sa
 * source, en édition), une seule fois.
 */

const NO_KIND = "none";
type KindChoice = LoanLenderKind | typeof NO_KIND;

const KIND_OPTIONS: readonly { value: KindChoice; label: string }[] = [
  { value: NO_KIND, label: LOAN_COPY.lenderNone },
  ...LOAN_LENDER_KINDS.map((kind) => ({ value: kind, label: `${LOAN_COPY.lenderKinds[kind].icon} ${LOAN_COPY.lenderKinds[kind].label}` })),
];

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-card2 px-3 py-2.5 text-ink placeholder:text-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

type LenderFieldsProps = {
  lender: LoanLender;
  onLenderChange: (lender: LoanLender) => void;
  /** L'échéance, pour un emprunt en cours seulement ; absente pour « Lu — emprunt ». */
  due?: { value: string | null; onChange: (value: string | null) => void; min: string | null };
};

export function LenderFields({ lender, onLenderChange, due }: LenderFieldsProps) {
  const datalistId = useId();
  const [suggestions, setSuggestions] = useState<Record<LoanLenderKind, string[]> | null>(null);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);

  const ensureSuggestions = () => {
    if (suggestions !== null || isLoadingSuggestions) return;
    setIsLoadingSuggestions(true);
    // Jamais bloquant : sans suggestions, le champ reste un champ libre.
    loadLenderSuggestions()
      .then(setSuggestions)
      .catch(() => undefined)
      .finally(() => setIsLoadingSuggestions(false));
  };

  const chooseKind = (choice: KindChoice) => {
    const kind = choice === NO_KIND ? null : choice;
    if (kind === lender.kind) return;
    // Changer de source vide le nom : « Léna » n'est pas une médiathèque.
    onLenderChange({ kind, name: null });
    if (kind !== null) ensureSuggestions();
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-sm font-medium text-ink2">{LOAN_COPY.lenderLegend}</legend>
      <SegmentedControl
        options={KIND_OPTIONS}
        value={lender.kind ?? NO_KIND}
        onChange={chooseKind}
        label={LOAN_COPY.lenderKindGroupLabel}
      />
      {lender.kind !== null && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-ink2">{LOAN_COPY.lenderNameLabel}</span>
          <input
            value={lender.name ?? ""}
            maxLength={LENDER_NAME_MAX_LENGTH}
            list={datalistId}
            autoComplete="off"
            onFocus={ensureSuggestions}
            placeholder={LOAN_COPY.lenderNamePlaceholder[lender.kind]}
            onChange={(event) => onLenderChange({ kind: lender.kind, name: event.target.value === "" ? null : event.target.value })}
            className={INPUT_CLASS}
          />
          <datalist id={datalistId}>
            {(suggestions?.[lender.kind] ?? []).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
      )}
      {due && (
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium text-ink2">
            {LOAN_COPY.dueLabel}
            <span className="font-normal text-ink3"> {LOAN_COPY.optional}</span>
          </span>
          <input
            type="date"
            value={due.value ?? ""}
            min={due.min ?? undefined}
            onChange={(event) => due.onChange(event.target.value === "" ? null : event.target.value)}
            className="rounded-xl border border-line bg-card2 px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          />
        </label>
      )}
    </fieldset>
  );
}
