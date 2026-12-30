import { describe, expect, it } from "vitest";
import { derivePal } from "@/lib/pal/derive-pal";
import { isInInventory } from "@/lib/library/derive-library";
import { LOAN_COPY } from "./copy";
import { loanRefusalOf } from "./loan-guard";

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
    expect(loanRefusalOf({ readings: [], purchases: [], ownerships: [ownership()] })).toBe(LOAN_COPY.alreadyOwned);
    expect(loanRefusalOf({ readings: [], purchases: [{ purchased_at: "2026-12-01", deleted_at: null }], ownerships: [] })).toBe(
      LOAN_COPY.alreadyOwned,
    );
  });

  it("une lecture en cours : refus doux ; supprimée, elle ne compte pas", () => {
    expect(loanRefusalOf({ readings: [reading("reading")], purchases: [], ownerships: [] })).toBe(LOAN_COPY.alreadyReading);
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
