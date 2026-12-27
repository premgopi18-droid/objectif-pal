import { describe, expect, it } from "vitest";
import { deriveYearReview, type YearReviewBookRecord, type YearReviewData } from "@/lib/year-review/derive-year-review";
import { buildYearReviewSlides } from "./year-review-slides";

/**
 * Quels écrans s'empilent (#370) : « Tes débuts » en a cinq, la story complète
 * masque chaque écran qui n'a rien à dire.
 */
let sequence = 0;
function book(finishedAt: string, extra: Partial<YearReviewBookRecord> = {}, rating: number | null = null): YearReviewBookRecord {
  sequence += 1;
  return {
    id: `book-${sequence}`,
    title: `Titre ${sequence}`,
    category: "bd",
    publisher: null,
    seriesName: null,
    pageCount: 48,
    coverUrl: null,
    deletedAt: null,
    purchases: [],
    readings: [{ id: `reading-${sequence}`, status: "finished", startedAt: null, finishedAt, rating, deletedAt: null }],
    ownerships: [],
    ...extra,
  };
}

function review(books: YearReviewBookRecord[]): YearReviewData {
  const result = deriveYearReview("2026", "2027-01", { books, objectivesByMonth: {}, picks: [], readingEvents: [], arrivalMonth: null });
  if (result.kind !== "ready") throw new Error(`attendu « ready », reçu « ${result.kind} »`);
  return result;
}

const keysOf = (data: YearReviewData) => buildYearReviewSlides(data, { isLatestClosedYear: true }).map((slide) => slide.key);

const TEN_DATES = ["2026-03-10", "2026-03-20", "2026-05-02", "2026-05-03", "2026-05-04", "2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-09-05"];

describe("buildYearReviewSlides", () => {
  it("« Tes débuts » : couverture, volume, pile, score, récap — rien d'autre (la pile y reste, même vide)", () => {
    expect(keysOf(review([book("2026-11-02"), book("2026-12-01")]))).toEqual(["cover", "volume", "pile", "score", "recap"]);
  });

  it("story complète sans notes, série, éditeur, abandons ni pile (que des emprunts) : ces écrans se masquent", () => {
    expect(keysOf(review(TEN_DATES.map((date) => book(date))))).toEqual(["cover", "volume", "category", "months", "score", "recap"]);
  });

  it("story complète avec notes, série et éditeur : leurs écrans apparaissent, dans l'ordre", () => {
    const books = TEN_DATES.map((date, index) =>
      book(
        date,
        { publisher: "Dupuis", seriesName: index < 2 ? "Spirou" : null, purchases: [{ purchasedAt: "2026-01-01", deletedAt: null }] },
        index === 0 ? 5 : null,
      ),
    );
    expect(keysOf(review(books))).toEqual(["cover", "volume", "category", "months", "pile", "score", "top-rated", "series", "publisher", "recap"]);
  });
});

describe("buildYearReviewSlides — le rendu", () => {
  it("chaque écran se rend sans erreur, et dit les non-datés et l'avant-arrivée", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const books = [
      ...TEN_DATES.map((date, index) => book(date, { publisher: "Dupuis", seriesName: index < 2 ? "Spirou" : null }, index === 0 ? 5 : null)),
      book("2026-01-01", { readings: [{ id: "undated", status: "finished", startedAt: null, finishedAt: null, rating: null, deletedAt: null }] }),
    ];
    const result = deriveYearReview("2026", "2027-01", {
      books,
      objectivesByMonth: {},
      picks: [],
      readingEvents: [],
      arrivalMonth: "2026-07",
    });
    if (result.kind !== "ready") throw new Error("attendu « ready »");
    const html = buildYearReviewSlides(result, { isLatestClosedYear: true }).map((slide) => renderToStaticMarkup(<>{slide.content}</>)).join("\n");
    expect(html).toContain("Hors de l&#x27;année");
    expect(html).toContain("depuis ton arrivée en juillet");
    expect(html).toContain("Avant juillet,");
  });
});

describe("buildYearReviewSlides — les promesses de la story", () => {
  it("« Tes débuts » ne promet la suite que pour la dernière année close", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const data = review([book("2026-11-02")]);
    const render = (isLatestClosedYear: boolean) =>
      buildYearReviewSlides(data, { isLatestClosedYear }).map((slide) => renderToStaticMarkup(<>{slide.content}</>)).join("");
    expect(render(true)).toContain("2027 est tout à toi");
    expect(render(false)).not.toContain("est tout à toi");
  });
});
