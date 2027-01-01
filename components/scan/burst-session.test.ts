import { describe, expect, it } from "vitest";
import { NO_LENDER } from "@/lib/loans/lender";
import { loanSettingsOf } from "./burst-session";

/**
 * Les réglages d'emprunt de la rafale reviennent du sessionStorage : du JSON
 * non typé, éditable à la main. Une forme inattendue donne « non précisé »,
 * jamais une erreur ni une échéance que le serveur refuserait (review #441).
 */
describe("loanSettingsOf — les réglages d'emprunt restaurés", () => {
  it("restaure une source et une échéance valides", () => {
    expect(loanSettingsOf({ lender: { kind: "library", name: "Faidherbe" }, chosenDueAt: { value: "2027-01-20" } })).toEqual({
      lender: { kind: "library", name: "Faidherbe" },
      chosenDueAt: { value: "2027-01-20" },
    });
    expect(loanSettingsOf({ lender: { kind: "person", name: "Léna" }, chosenDueAt: { value: null } })).toEqual({
      lender: { kind: "person", name: "Léna" },
      chosenDueAt: { value: null },
    });
  });

  it("une échéance qui n'est pas une date ISO est oubliée : elle suit de nouveau la source", () => {
    for (const value of ["demain", "2027-1-20", "20/01/2027", 42]) {
      expect(loanSettingsOf({ lender: { kind: "library", name: null }, chosenDueAt: { value } }).chosenDueAt).toBeNull();
    }
  });

  it("une forme inattendue donne « non précisé »", () => {
    const fallback = { lender: NO_LENDER, chosenDueAt: null };
    expect(loanSettingsOf(undefined)).toEqual(fallback);
    expect(loanSettingsOf("library")).toEqual(fallback);
    expect(loanSettingsOf({ lender: { kind: "pirate", name: "x" } })).toEqual(fallback);
  });
});
