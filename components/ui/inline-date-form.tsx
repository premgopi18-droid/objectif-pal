"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { localToday } from "@/lib/dates";

/**
 * Le petit formulaire daté qui s'ouvre SOUS une ligne de liste — « J'achète »
 * d'une envie, « Je commence » d'un emprunt : une date (aujourd'hui par
 * défaut, jamais future), un bouton qui répète le geste, « Annuler ». Le
 * libellé du bouton peut dépendre de la date (le malus d'un achat, #394).
 */
export function InlineDateForm({
  dateLabel,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  dateLabel: string;
  confirmLabel: (date: string) => string;
  cancelLabel: string;
  onConfirm: (date: string) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(localToday());
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2 rounded-card border border-line bg-card2 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (date) onConfirm(date);
      }}
    >
      <label className="flex items-center gap-2 text-sm text-ink2">
        {dateLabel}
        <input
          type="date"
          value={date}
          max={localToday()}
          required
          onChange={(event) => setDate(event.target.value)}
          className="rounded-xl border border-line bg-card px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="grad" disabled={!date}>
          {confirmLabel(date)}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </form>
  );
}
