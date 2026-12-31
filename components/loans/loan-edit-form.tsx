"use client";

import { useState } from "react";
import { LenderFields } from "@/components/loans/lender-fields";
import { Button } from "@/components/ui/button";
import type { LoanEditInput } from "@/lib/books/loan-actions";
import { localToday } from "@/lib/dates";
import { LOAN_COPY } from "@/lib/loans/copy";
import type { LoanEntry } from "@/lib/loans/derive-loans";
import { isDueBeforeBorrowed } from "@/lib/loans/lender";

/**
 * La petite feuille d'un emprunt en cours (#439) : sa source, sa date
 * d'emprunt et sa date de retour. Les anciens emprunts, notés avant #439, se
 * complètent ici. Les champs partent tels quels : vider un champ l'efface.
 */
export function LoanEditForm({
  entry,
  onSave,
  onCancel,
}: {
  entry: LoanEntry;
  onSave: (edit: LoanEditInput) => void;
  onCancel: () => void;
}) {
  const [lender, setLender] = useState(entry.lender);
  const [borrowedAt, setBorrowedAt] = useState(entry.borrowedAt);
  const [dueAt, setDueAt] = useState(entry.dueAt);
  const dueBeforeBorrowed = isDueBeforeBorrowed(dueAt, borrowedAt);

  return (
    <form
      className="mt-2 flex flex-col gap-3 rounded-card border border-line bg-card2 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ lender, borrowedAt, dueAt });
      }}
    >
      <LenderFields lender={lender} onLenderChange={setLender} due={{ value: dueAt, onChange: setDueAt, min: borrowedAt }} />
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-ink2">
          {LOAN_COPY.borrowedAtLabel}<span className="font-normal text-ink3"> {LOAN_COPY.optional}</span>
        </span>
        <input
          type="date"
          value={borrowedAt ?? ""}
          max={localToday()}
          onChange={(event) => setBorrowedAt(event.target.value === "" ? null : event.target.value)}
          className="rounded-xl border border-line bg-card px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        />
      </label>
      {dueBeforeBorrowed && <p className="text-sm text-amber">{LOAN_COPY.dueBeforeBorrowed}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {LOAN_COPY.cancel}
        </Button>
        <Button type="submit" variant="grad" disabled={dueBeforeBorrowed}>
          {LOAN_COPY.editSave}
        </Button>
      </div>
    </form>
  );
}
