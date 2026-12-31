import { describe, expect, it } from "vitest";
import { borrowedOnLabel, LOAN_COPY, loanCountLabel } from "./copy";
import { deriveLoans, type LoanRow } from "./derive-loans";

let counter = 0;
const loan = (overrides: Partial<LoanRow> = {}, title = `Livre ${counter + 1}`): LoanRow => {
  counter += 1;
  return {
    id: `loan-${counter}`,
    borrowed_at: "2026-12-20",
    created_at: "2026-12-20T15:00:00Z",
    ended_at: null,
    deleted_at: null,
    lender_kind: null,
    lender_name: null,
    due_at: null,
    books: {
      id: `book-${counter}`,
      title,
      series_name: null,
      issue_number: null,
      category: "roman",
      cover_url: null,
      authors: null,
      publisher: null,
      deleted_at: null,
      readings: [],
    },
    ...overrides,
  };
};

describe("deriveLoans — le segment « Emprunts » (#164)", () => {
  it("seuls les emprunts OUVERTS d'une fiche vivante : fermés, supprimés, fiche retirée ou absente écartés", () => {
    const open = loan();
    const rows = [
      open,
      loan({ ended_at: "2026-12-22T10:00:00Z" }),
      loan({ deleted_at: "2026-12-22T10:00:00Z" }),
      loan({ books: null }),
      { ...loan(), books: { ...open.books!, id: "retiree", deleted_at: "2026-12-22T10:00:00Z" } },
    ];
    expect(deriveLoans(rows).map((entry) => entry.loanId)).toEqual([open.id]);
  });

  it("le plus récent d'abord ; un emprunt sans date se range à son jour d'enregistrement ; le titre départage", () => {
    const older = loan({ borrowed_at: "2026-11-02" }, "Ancien");
    const undatedRecent = loan({ borrowed_at: null, created_at: "2026-12-25T09:00:00Z" }, "Sans date");
    const sameDayB = loan({ borrowed_at: "2026-12-20" }, "Brume");
    const sameDayA = loan({ borrowed_at: "2026-12-20" }, "Aube");
    expect(deriveLoans([older, sameDayB, undatedRecent, sameDayA]).map((entry) => entry.title)).toEqual([
      "Sans date",
      "Aube",
      "Brume",
      "Ancien",
    ]);
  });

  it("un livre réemprunté pour être relu le dit — une lecture finie et vivante, pas une abandonnée ni une effacée (review #425, N6)", () => {
    const withReadings = (readings: NonNullable<LoanRow["books"]>["readings"]) => {
      const row = loan();
      return { ...row, books: { ...row.books!, readings } };
    };
    expect(deriveLoans([withReadings([{ status: "finished", deleted_at: null }])])[0].wasFinished).toBe(true);
    expect(deriveLoans([withReadings([{ status: "abandoned", deleted_at: null }])])[0].wasFinished).toBe(false);
    expect(deriveLoans([withReadings([{ status: "finished", deleted_at: "2026-12-01T10:00:00Z" }])])[0].wasFinished).toBe(false);
    expect(deriveLoans([withReadings(null)])[0].wasFinished).toBe(false);
  });

  it("la date d'emprunt passe telle quelle, nulle comprise — jamais inventée (§4.13)", () => {
    expect(deriveLoans([loan({ borrowed_at: null })])[0].borrowedAt).toBeNull();
    expect(deriveLoans([loan({ borrowed_at: "2026-12-01" })])[0].borrowedAt).toBe("2026-12-01");
  });

  it("les emprunts à échéance d'abord, la plus proche en tête (un retard passe devant), puis les autres (#439)", () => {
    const later = loan({ due_at: "2027-02-01" }, "Plus tard");
    const overdue = loan({ due_at: "2026-12-28" }, "En retard");
    const soon = loan({ due_at: "2027-01-03" }, "Bientôt");
    const noDueRecent = loan({ borrowed_at: "2026-12-30" }, "Récent sans échéance");
    const noDueOld = loan({ borrowed_at: "2026-11-01" }, "Ancien sans échéance");
    expect(deriveLoans([noDueOld, later, noDueRecent, soon, overdue]).map((entry) => entry.title)).toEqual([
      "En retard",
      "Bientôt",
      "Plus tard",
      "Récent sans échéance",
      "Ancien sans échéance",
    ]);
  });

  it("la source et l'échéance passent telles quelles (#439)", () => {
    const [entry] = deriveLoans([loan({ lender_kind: "library", lender_name: "Médiathèque de Roubaix", due_at: "2027-01-10" })]);
    expect(entry.lender).toEqual({ kind: "library", name: "Médiathèque de Roubaix" });
    expect(entry.dueAt).toBe("2027-01-10");
  });
});

describe("les textes des emprunts", () => {
  it("la date inconnue se dit, la date connue se formate", () => {
    expect(borrowedOnLabel(null)).toBe(LOAN_COPY.undatedBorrowing);
    expect(borrowedOnLabel("2026-12-20")).toMatch(/^Emprunté le .*2026/);
  });

  it("le compte du segment s'accorde", () => {
    expect(loanCountLabel(1)).toBe("1 emprunt");
    expect(loanCountLabel(3)).toBe("3 emprunts");
  });
});
