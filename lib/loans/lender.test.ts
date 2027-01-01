import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { dueStatusLabel, lenderBreakdownLabel, lenderLabel } from "./copy";
import { countLender, emptyLenderTally, TOP_LENDER_MIN_BOOKS, topLenderOf } from "./lender-stats";
import {
  attachedLenderOf,
  defaultDueDateOf,
  dueStatusOf,
  extendedDueDateOf,
  isDueBeforeBorrowed,
  LENDER_NAME_MAX_LENGTH,
  LENDER_SUGGESTION_LIMIT,
  lenderSuggestionsOf,
  LIBRARY_LOAN_DAYS,
  loanCompletionOf,
  normalizeLender,
  type LenderHistoryRow,
  type StoredLoanDetails,
} from "./lender";

describe("addDays", () => {
  it("décale une date calendaire, mois et années franchis, années bissextiles comprises", () => {
    expect(addDays("2026-12-20", 21)).toBe("2027-01-10");
    expect(addDays("2028-02-20", 10)).toBe("2028-03-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    // Le changement d'heure ne décale pas d'un jour (UTC de bout en bout).
    expect(addDays("2027-03-20", 14)).toBe("2027-04-03");
  });
});

describe("normalizeLender — la source telle que le serveur l'écrit (#439)", () => {
  it("nettoie le nom : bords et espaces multiples", () => {
    expect(normalizeLender("library", "  Médiathèque   de  Roubaix ")).toEqual({ kind: "library", name: "Médiathèque de Roubaix" });
  });

  it("une source sans nom est valide, un nom vide devient « pas de nom »", () => {
    expect(normalizeLender("library", null)).toEqual({ kind: "library", name: null });
    expect(normalizeLender("person", "   ")).toEqual({ kind: "person", name: null });
    expect(normalizeLender(null, null)).toEqual({ kind: null, name: null });
    expect(normalizeLender(null, "  ")).toEqual({ kind: null, name: null });
  });

  it("refuse un nom sans source, une source inconnue, un nom trop long ou d'un autre type", () => {
    expect(normalizeLender(null, "Léna")).toBeNull();
    expect(normalizeLender("friend", "Léna")).toBeNull();
    expect(normalizeLender("person", "x".repeat(LENDER_NAME_MAX_LENGTH + 1))).toBeNull();
    expect(normalizeLender("person", "x".repeat(LENDER_NAME_MAX_LENGTH))).toEqual({
      kind: "person",
      name: "x".repeat(LENDER_NAME_MAX_LENGTH),
    });
    expect(normalizeLender("person", 42)).toBeNull();
  });
});

describe("defaultDueDateOf et extendedDueDateOf — l'échéance d'une médiathèque", () => {
  it("21 jours après l'emprunt, ou après aujourd'hui si sa date est inconnue", () => {
    expect(LIBRARY_LOAN_DAYS).toBe(21);
    expect(defaultDueDateOf("library", "2026-12-20", "2026-12-31")).toBe("2027-01-10");
    expect(defaultDueDateOf("library", null, "2026-12-31")).toBe("2027-01-21");
  });

  it("aucune échéance pour une personne, ni sans source", () => {
    expect(defaultDueDateOf("person", "2026-12-20", "2026-12-31")).toBeNull();
    expect(defaultDueDateOf(null, "2026-12-20", "2026-12-31")).toBeNull();
  });

  it("« Prolonger » compte depuis la date prévue", () => {
    expect(extendedDueDateOf("2027-01-10")).toBe("2027-01-31");
  });
});

describe("dueStatusOf — le badge relatif", () => {
  const today = "2027-01-10";
  it("en retard, aujourd'hui, bientôt (3 jours ou moins), plus tard", () => {
    expect(dueStatusOf("2027-01-08", today)).toEqual({ kind: "overdue", days: 2 });
    expect(dueStatusOf("2027-01-10", today)).toEqual({ kind: "today" });
    expect(dueStatusOf("2027-01-13", today)).toEqual({ kind: "soon", days: 3 });
    expect(dueStatusOf("2027-01-14", today)).toEqual({ kind: "later", days: 4 });
    expect(dueStatusOf(null, today)).toBeNull();
  });

  it("se dit au pluriel de la locale", () => {
    expect(dueStatusLabel({ kind: "overdue", days: 1 })).toBe("En retard de 1 jour");
    expect(dueStatusLabel({ kind: "overdue", days: 2 })).toBe("En retard de 2 jours");
    expect(dueStatusLabel({ kind: "today" })).toBe("À rendre aujourd'hui");
    expect(dueStatusLabel({ kind: "soon", days: 3 })).toBe("À rendre dans 3 jours");
  });
});

describe("loanCompletionOf — re-noter complète, n'efface jamais (review #440, B2)", () => {
  const blank: StoredLoanDetails = { borrowed_at: "2026-12-01", lender_kind: null, lender_name: null, due_at: null };
  const lena = { kind: "person" as const, name: "Léna" };

  it("un emprunt qui ne savait rien prend la source et l'échéance", () => {
    expect(loanCompletionOf(blank, lena, "2026-12-22")).toEqual({ lender_kind: "person", lender_name: "Léna", due_at: "2026-12-22" });
  });

  it("une source connue ne se remplace pas ; même source sans nom, le nom se complète", () => {
    expect(loanCompletionOf({ ...blank, lender_kind: "library" }, lena, null)).toEqual({});
    expect(loanCompletionOf({ ...blank, lender_kind: "person", lender_name: "Léna" }, { kind: "person", name: null }, null)).toEqual({});
    expect(loanCompletionOf({ ...blank, lender_kind: "person", lender_name: "Léna" }, { kind: "person", name: "Paul" }, null)).toEqual({});
    expect(loanCompletionOf({ ...blank, lender_kind: "person" }, lena, null)).toEqual({ lender_name: "Léna" });
  });

  it("une échéance connue ne recule pas ; une échéance avant SA date d'emprunt est ignorée", () => {
    expect(loanCompletionOf({ ...blank, due_at: "2027-01-12" }, lena, "2026-12-22")).not.toHaveProperty("due_at");
    expect(loanCompletionOf(blank, { kind: null, name: null }, "2026-11-30")).toEqual({});
    expect(loanCompletionOf({ ...blank, borrowed_at: null }, { kind: null, name: null }, "2026-11-30")).toEqual({ due_at: "2026-11-30" });
  });
});

describe("isDueBeforeBorrowed", () => {
  it("vrai seulement si les deux dates sont connues et dans le mauvais ordre", () => {
    expect(isDueBeforeBorrowed("2026-12-01", "2026-12-02")).toBe(true);
    expect(isDueBeforeBorrowed("2026-12-02", "2026-12-02")).toBe(false);
    expect(isDueBeforeBorrowed(null, "2026-12-02")).toBe(false);
    expect(isDueBeforeBorrowed("2026-12-01", null)).toBe(false);
  });
});

describe("lenderLabel — la source sous le titre", () => {
  it("le nom s'il est connu, la source sinon, rien si non précisée", () => {
    expect(lenderLabel("library", "Médiathèque de Roubaix")).toBe("🏛️ Médiathèque de Roubaix");
    expect(lenderLabel("library", null)).toBe("🏛️ Médiathèque");
    expect(lenderLabel("person", "Léna")).toBe("👤 Léna");
    expect(lenderLabel(null, null)).toBeNull();
  });
});

describe("lenderSuggestionsOf — les noms déjà donnés à une source", () => {
  const row = (lender_kind: LenderHistoryRow["lender_kind"], lender_name: string | null, created_at: string): LenderHistoryRow => ({
    lender_kind,
    lender_name,
    created_at,
  });

  it("le plus récent d'abord, sans doublon de casse ni d'accent, pour la seule source demandée", () => {
    const rows = [
      row("library", "Médiathèque de Roubaix", "2026-10-01T10:00:00+00:00"),
      row("library", "médiathèque de roubaix", "2026-12-01T10:00:00+00:00"),
      row("library", "Bibliothèque Faidherbe", "2026-11-01T10:00:00+00:00"),
      row("person", "Léna", "2026-12-15T10:00:00+00:00"),
      row("library", null, "2026-12-20T10:00:00+00:00"),
    ];
    expect(lenderSuggestionsOf(rows, "library")).toEqual(["médiathèque de roubaix", "Bibliothèque Faidherbe"]);
    expect(lenderSuggestionsOf(rows, "person")).toEqual(["Léna"]);
  });

  it("borne la liste", () => {
    const rows = Array.from({ length: LENDER_SUGGESTION_LIMIT + 5 }, (_, index) =>
      row("person", `Ami ${index}`, `2026-12-${String((index % 28) + 1).padStart(2, "0")}T10:00:00+00:00`),
    );
    expect(lenderSuggestionsOf(rows, "person")).toHaveLength(LENDER_SUGGESTION_LIMIT);
  });
});

describe("attachedLenderOf — la source de l'emprunt d'une lecture", () => {
  it("la source de l'emprunt vivant, NO_LENDER s'il n'en a pas, null sans emprunt", () => {
    expect(attachedLenderOf([{ lender_kind: "library", lender_name: "Faidherbe", deleted_at: null }])).toEqual({ kind: "library", name: "Faidherbe" });
    expect(attachedLenderOf([{ lender_kind: null, lender_name: null, deleted_at: null }])).toEqual({ kind: null, name: null });
    expect(attachedLenderOf([{ lender_kind: "person", lender_name: "Léna", deleted_at: "2026-12-01T00:00:00Z" }])).toBeNull();
    expect(attachedLenderOf(null)).toBeNull();
  });
});

describe("lenderBreakdownLabel — la ventilation dite", () => {
  it("nomme les sources connues, au pluriel de la locale, et se tait sans elles", () => {
    expect(lenderBreakdownLabel({ library: 2, person: 1 })).toBe("dont 2 à la médiathèque et 1 prêtée par quelqu'un");
    expect(lenderBreakdownLabel({ library: 0, person: 3 })).toBe("dont 3 prêtées par quelqu'un");
    expect(lenderBreakdownLabel({ library: 1, person: 0 })).toBe("dont 1 à la médiathèque");
    expect(lenderBreakdownLabel({ library: 0, person: 0 })).toBeNull();
  });
});

describe("countLender — la ventilation par source", () => {
  it("compte la médiathèque et la personne, jamais le non précisé", () => {
    const tally = emptyLenderTally();
    countLender(tally, { kind: "library", name: null });
    countLender(tally, { kind: "person", name: "Léna" });
    countLender(tally, { kind: "library", name: "Faidherbe" });
    countLender(tally, { kind: null, name: null });
    countLender(tally, null);
    expect(tally).toEqual({ library: 2, person: 1 });
  });
});

describe("topLenderOf — le prêteur de l'année", () => {
  const lena = (bookId: string, finishedAt: string, name = "Léna") => ({ bookId, finishedAt, lender: { kind: "person" as const, name } });

  it("la personne qui a prêté le plus de livres DIFFÉRENTS, noms comparés sans casse ni accents", () => {
    expect(
      topLenderOf([lena("b1", "2026-02-01", "lena"), lena("b2", "2026-05-01"), lena("b2", "2026-06-01"), lena("p1", "2026-03-01", "Paul")]),
    ).toEqual({ name: "Léna", bookCount: 2 });
  });

  it("sous le seuil, personne ; une médiathèque ou un prêt sans nom ne sont jamais « le prêteur »", () => {
    expect(TOP_LENDER_MIN_BOOKS).toBe(2);
    expect(topLenderOf([lena("b1", "2026-02-01"), lena("b1", "2026-03-01")])).toBeNull();
    expect(
      topLenderOf([
        { bookId: "b1", finishedAt: "2026-02-01", lender: { kind: "library", name: "Faidherbe" } },
        { bookId: "b2", finishedAt: "2026-02-02", lender: { kind: "library", name: "Faidherbe" } },
        { bookId: "b3", finishedAt: "2026-02-03", lender: { kind: "person", name: null } },
        { bookId: "b4", finishedAt: "2026-02-04", lender: { kind: "person", name: null } },
      ]),
    ).toBeNull();
  });

  it("à égalité, la lecture la plus récente l'emporte", () => {
    expect(
      topLenderOf([lena("b1", "2026-01-01"), lena("b2", "2026-02-01"), lena("p1", "2026-03-01", "Paul"), lena("p2", "2026-11-01", "Paul")]),
    ).toEqual({ name: "Paul", bookCount: 2 });
  });
});
