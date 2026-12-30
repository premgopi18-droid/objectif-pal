import { describe, expect, it } from "vitest";
import { burstUndoOf, undoOutcomeOf } from "./burst-undo";

const line = (overrides: Parameters<typeof burstUndoOf>[0] extends infer T ? Partial<T> : never) => ({
  status: "added" as const,
  intent: "own" as const,
  bookId: "book-1",
  inboxId: null,
  loanId: null,
  bookCreated: true,
  ...overrides,
});

describe("burstUndoOf — le « × » d'une ligne de rafale", () => {
  it("un livre ajouté : « Retirer de la bibliothèque » (§4.12)", () => {
    expect(burstUndoOf(line({}))).toEqual({ kind: "remove-book", bookId: "book-1" });
    expect(burstUndoOf(line({ intent: "read", bookCreated: false }))).toEqual({ kind: "remove-book", bookId: "book-1" });
  });

  it("un emprunt sur une fiche qui existait (réemprunt pour relire) : l'emprunt SEUL, jamais la fiche (#164)", () => {
    expect(burstUndoOf(line({ intent: "loan", loanId: "loan-1", bookCreated: false }))).toEqual({ kind: "cancel-loan", loanId: "loan-1" });
  });

  it("un emprunt sur une fiche que le scan vient de créer : un livre-erreur, la fiche part (review #427, S1)", () => {
    expect(burstUndoOf(line({ intent: "loan", loanId: "loan-1", bookCreated: true }))).toEqual({ kind: "remove-book", bookId: "book-1" });
  });

  it("origine de la fiche inconnue (session d'avant le champ) : on ne parie pas son passé", () => {
    expect(burstUndoOf(line({ intent: "loan", loanId: "loan-1", bookCreated: undefined }))).toEqual({ kind: "cancel-loan", loanId: "loan-1" });
    expect(burstUndoOf(line({ intent: "loan", loanId: undefined, bookCreated: undefined }))).toEqual({ kind: "line-only" });
  });

  it("une capture de la boîte est écartée, quelle que soit l'intention", () => {
    expect(burstUndoOf(line({ status: "inbox", intent: "loan", bookId: null, inboxId: "inbox-1" }))).toEqual({
      kind: "dismiss-inbox",
      inboxId: "inbox-1",
    });
  });

  it("rien côté serveur : la ligne seule — un doublon ne défait jamais ce qui existait", () => {
    expect(burstUndoOf(line({ status: "error", bookId: null }))).toEqual({ kind: "line-only" });
    expect(burstUndoOf(line({ status: "duplicate", intent: "loan", bookId: null }))).toEqual({ kind: "line-only" });
  });
});

describe("undoOutcomeOf — la ligne part-elle, son code avec elle ? (#430)", () => {
  const NO_LONGER_OPEN = "Cet emprunt n'est plus en cours.";
  const loanPlan = { kind: "cancel-loan" as const, loanId: "loan-1" };
  const bookPlan = { kind: "remove-book" as const, bookId: "book-1" };

  it("rien côté serveur, ou le serveur a défait : elle part", () => {
    expect(undoOutcomeOf({ kind: "line-only" }, null, NO_LONGER_OPEN)).toBe("drop");
    expect(undoOutcomeOf(bookPlan, { ok: true }, NO_LONGER_OPEN)).toBe("drop");
  });

  it("un emprunt commencé entre-temps : la ligne périmée part", () => {
    expect(undoOutcomeOf(loanPlan, { ok: false, error: NO_LONGER_OPEN }, NO_LONGER_OPEN)).toBe("drop");
  });

  it("un refus ou le réseau : elle reste — et son code reste réservé", () => {
    expect(undoOutcomeOf(bookPlan, { ok: false, error: "Livre introuvable." }, NO_LONGER_OPEN)).toBe("keep");
    expect(undoOutcomeOf(bookPlan, { ok: false, error: NO_LONGER_OPEN }, NO_LONGER_OPEN)).toBe("keep");
    expect(undoOutcomeOf(loanPlan, "network-error", NO_LONGER_OPEN)).toBe("keep");
  });
});
