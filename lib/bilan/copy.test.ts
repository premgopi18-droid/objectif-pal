import { describe, expect, it } from "vitest";
import type { YearToDate } from "@/lib/scoring/year-to-date";
import { YEAR_TO_DATE_COPY } from "./copy";

const yearToDate = (closedTotal: number, currentMonthTotal: number, closedMonthCount: number): YearToDate => ({
  year: "2027",
  closedTotal,
  currentMonthTotal,
  total: closedTotal + currentMonthTotal,
  closedMonthCount,
});

describe("YEAR_TO_DATE_COPY (#368)", () => {
  it("« Ton année 2027 : +14 pts — dont +4 pts ce mois-ci, provisoires »", () => {
    const value = yearToDate(10, 4, 2);
    expect(YEAR_TO_DATE_COPY.total(value)).toBe("Ton année 2027 : +14 pts");
    expect(YEAR_TO_DATE_COPY.provisional(value)).toBe("dont +4 pts ce mois-ci, provisoires");
  });

  it("l'accord suit celui des points : 1 pt, 0 pt, −1 pt sont au singulier", () => {
    expect(YEAR_TO_DATE_COPY.provisional(yearToDate(10, 1, 2))).toBe("dont +1 pt ce mois-ci, provisoire");
    expect(YEAR_TO_DATE_COPY.provisional(yearToDate(10, 0, 2))).toBe("dont 0 pt ce mois-ci, provisoire");
    expect(YEAR_TO_DATE_COPY.provisional(yearToDate(10, -1, 2))).toBe("dont −1 pt ce mois-ci, provisoire");
    expect(YEAR_TO_DATE_COPY.provisional(yearToDate(10, -3, 2))).toBe("dont −3 pts ce mois-ci, provisoires");
  });

  it("janvier : « tout est provisoire », invariable", () => {
    const value = yearToDate(0, 4, 0);
    expect(YEAR_TO_DATE_COPY.total(value)).toBe("Ton année 2027 : +4 pts");
    expect(YEAR_TO_DATE_COPY.provisional(value)).toBe("tout est provisoire");
    expect(YEAR_TO_DATE_COPY.provisional(yearToDate(0, 1, 0))).toBe("tout est provisoire");
  });
});
