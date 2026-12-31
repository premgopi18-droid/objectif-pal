import { describe, expect, it } from "vitest";
import { derivePal } from "@/lib/pal/derive-pal";
import { isInInventory } from "@/lib/library/derive-library";
import { LOAN_SERVER_COPY } from "./server-copy";
import { loanRefusalOf } from "./loan-guard";
import { pastReadingEndsLoan } from "./open-loan";

const reading = (status: "reading" | "finished" | "abandoned", finishedAt: string | null = null, deletedAt: string | null = null) => ({
  status,
  started_at: status === "finished" && finishedAt === null ? null : "2026-12-01",
  finished_at: finishedAt,
  deleted_at: deletedAt,
});
const ownership = (disposedAt: string | null = null) => ({
  owned_since: null,
  disposed_at: disposedAt,
  deleted_at: null,
  declared_at: "2026-01-01T12:00:00Z",
  reopened_after: null,
});

describe("loanRefusalOf — « Emprunté — à lire » est-il possible ? (#164)", () => {
  it("une fiche neuve, un emprunt lu, un livre cédé : oui", () => {
    expect(loanRefusalOf({ readings: [], purchases: [], ownerships: [] })).toBeNull();
    expect(loanRefusalOf({ readings: [reading("finished", "2026-03-01")], purchases: [], ownerships: [] })).toBeNull();
    expect(loanRefusalOf({ readings: [], purchases: [], ownerships: [ownership("2026-06-01")] })).toBeNull();
  });

  it("réemprunter un livre déjà lu, ou repris après abandon, est permis — « tu le relis ? » se pose au moment de commencer", () => {
    expect(loanRefusalOf({ readings: [reading("finished", "2026-03-01"), reading("abandoned")], purchases: [], ownerships: [] })).toBeNull();
  });

  it("un livre à soi (LA règle d'inventaire partagée) : refus doux", () => {
    expect(loanRefusalOf({ readings: [], purchases: [], ownerships: [ownership()] })).toBe(LOAN_SERVER_COPY.alreadyOwned);
    expect(loanRefusalOf({ readings: [], purchases: [{ purchased_at: "2026-12-01", deleted_at: null }], ownerships: [] })).toBe(
      LOAN_SERVER_COPY.alreadyOwned,
    );
  });

  it("une lecture en cours : refus doux ; supprimée, elle ne compte pas", () => {
    expect(loanRefusalOf({ readings: [reading("reading")], purchases: [], ownerships: [] })).toBe(LOAN_SERVER_COPY.alreadyReading);
    expect(loanRefusalOf({ readings: [reading("reading", null, "2026-12-02T10:00:00Z")], purchases: [], ownerships: [] })).toBeNull();
  });
});

describe("l'emprunt en cours ne touche ni la pile ni l'inventaire — sans rien changer à leurs règles (#164)", () => {
  it("une fiche empruntée (aucun achat, aucune possession, aucune lecture) : hors inventaire, hors pile, aucun flux", () => {
    // Les règles partagées ne lisent jamais `loans` : c'est l'absence de faits qui tient le livre dehors.
    expect(isInInventory({ readings: [], purchases: [], ownerships: [] })).toBe(false);
    const pal = derivePal([
      {
        id: "emprunt",
        title: "De la médiathèque",
        series_name: null,
        issue_number: null,
        category: "roman",
        cover_url: null,
        created_at: "2026-12-20T12:00:00Z",
        deleted_at: null,
        purchases: [],
        readings: [],
        ownerships: [],
      },
    ]);
    expect(pal.entries).toEqual([]);
    expect(pal.entryDates).toEqual([]);
    expect(pal.undatedEntryCount).toBe(0);
  });
});

describe("pastReadingEndsLoan — la lecture passée ferme-t-elle l'emprunt ? (review #425, S2)", () => {
  const loan = { borrowedAt: "2026-12-10", createdAt: "2026-12-10T09:00:00Z" };

  it("une lecture finie le jour de l'emprunt ou après : oui", () => {
    expect(pastReadingEndsLoan(loan, "2026-12-10")).toBe(true);
    expect(pastReadingEndsLoan(loan, "2026-12-28")).toBe(true);
  });

  it("une lecture d'avant l'emprunt (l'enfance du Petit Prince) : non, il reste à lire", () => {
    expect(pastReadingEndsLoan(loan, "2009-06-01")).toBe(false);
  });

  it("sans date de fin : le livre qu'on tient est l'emprunt — oui", () => {
    expect(pastReadingEndsLoan(loan, null)).toBe(true);
  });

  it("un emprunt sans date se juge à son jour d'enregistrement", () => {
    const undated = { borrowedAt: null, createdAt: "2026-12-10T09:00:00Z" };
    expect(pastReadingEndsLoan(undated, "2026-12-09")).toBe(false);
    expect(pastReadingEndsLoan(undated, "2026-12-10")).toBe(true);
  });
});
