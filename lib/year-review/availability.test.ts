import { describe, expect, it } from "vitest";
import { listReviewYears, yearReviewAnnouncement } from "./availability";

const finished = ["2026-03-10", "2026-11-02", null, "2025-06-01"];

describe("yearReviewAnnouncement", () => {
  it("avant le 15 décembre : rien", () => {
    expect(yearReviewAnnouncement("2026-12-14", finished)).toBeNull();
    expect(yearReviewAnnouncement("2026-07-01", finished)).toBeNull();
  });

  it("du 15 au 31 décembre : la ligne d'annonce de l'année qui finit", () => {
    expect(yearReviewAnnouncement("2026-12-15", finished)).toEqual({ kind: "teaser", year: "2026" });
    expect(yearReviewAnnouncement("2026-12-31", finished)).toEqual({ kind: "teaser", year: "2026" });
  });

  it("tout janvier : la bannière de l'année écoulée", () => {
    expect(yearReviewAnnouncement("2027-01-01", finished)).toEqual({ kind: "banner", year: "2026", finished: 2 });
    expect(yearReviewAnnouncement("2027-01-31", finished)).toEqual({ kind: "banner", year: "2026", finished: 2 });
  });

  it("février : la bannière s'efface (« Mes années » prend le relais)", () => {
    expect(yearReviewAnnouncement("2027-02-01", finished)).toBeNull();
  });

  it("une année sans lecture datée ne s'annonce pas", () => {
    expect(yearReviewAnnouncement("2027-01-05", [null, "2025-01-01"])).toBeNull();
    expect(yearReviewAnnouncement("2026-12-20", [null])).toBeNull();
  });
});

describe("listReviewYears", () => {
  it("les années closes avec une lecture datée, la plus récente d'abord", () => {
    expect(listReviewYears(finished, "2027-01")).toEqual([
      { year: "2026", finished: 2 },
      { year: "2025", finished: 1 },
    ]);
  });

  it("l'année en cours n'y est pas encore", () => {
    expect(listReviewYears(finished, "2026-12")).toEqual([{ year: "2025", finished: 1 }]);
  });
});
