import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { YearPalmares, YearPalmaresRow } from "@/lib/circle/year-palmares";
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
  const result = deriveYearReview("2026", "2027-01", { books, objectivesByMonth: {}, picks: [], readingEvents: [], yearWork: null, arrivalMonth: null });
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
      yearWork: null,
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

/** Un palmarès minimal : moi classé, un ami 🔒 — la forme que le serveur passe à la story (#372). */
function palmaresRow(extra: Partial<YearPalmaresRow>): YearPalmaresRow {
  return {
    participantId: "id",
    displayName: "nom",
    avatarUrl: null,
    isMe: false,
    state: "ranked",
    rank: 1,
    score: 12,
    readingCount: 10,
    topCategory: "bd",
    sinceMonth: null,
    waitingMonth: null,
    pendingRevealMonth: null,
    ...extra,
  };
}

const PALMARES: YearPalmares = {
  year: "2026",
  isComplete: false,
  isFilling: true,
  autoRevealMonth: "2027-02",
  rows: [
    palmaresRow({ participantId: "moi", displayName: "Prem", isMe: true, pendingRevealMonth: "2026-12", sinceMonth: "2026-10" }),
    palmaresRow({ participantId: "lena", displayName: "Léna", state: "locked", rank: null, score: null, readingCount: null, topCategory: null, waitingMonth: "2026-12" }),
    palmaresRow({ participantId: "tom", displayName: "tom_lit", state: "none", rank: null, score: null, readingCount: null, topCategory: null }),
  ],
};

describe("buildYearReviewSlides — l'écran « cercle » (#372)", () => {
  it("story complète au cercle : l'écran s'empile juste avant le récap", () => {
    const data = review(TEN_DATES.map((date) => book(date)));
    expect(buildYearReviewSlides(data, { isLatestClosedYear: true, palmares: PALMARES }).map((slide) => slide.key).slice(-2)).toEqual([
      "circle",
      "recap",
    ]);
  });

  it("absent de « Tes débuts » et hors du cercle (palmarès null)", () => {
    const debut = review([book("2026-11-02"), book("2026-12-01")]);
    expect(buildYearReviewSlides(debut, { isLatestClosedYear: true, palmares: PALMARES }).map((slide) => slide.key)).not.toContain("circle");
    const full = review(TEN_DATES.map((date) => book(date)));
    expect(buildYearReviewSlides(full, { isLatestClosedYear: true, palmares: null }).map((slide) => slide.key)).not.toContain("circle");
  });

  it("le rendu dit les trois états, mes chiffres et la mention « depuis »", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const data = review(TEN_DATES.map((date) => book(date)));
    const circle = buildYearReviewSlides(data, { isLatestClosedYear: true, palmares: PALMARES }).find((slide) => slide.key === "circle");
    const html = renderToStaticMarkup(<>{circle?.content}</>);
    expect(html).toContain("Le cercle en 2026");
    expect(html).toContain("10 lectures · BD · depuis oct.");
    expect(html).toContain("Pas encore révélé au cercle"); // le 🔒 de ma ligne
    expect(html).toContain("décembre à révéler");
    expect(html).toContain("🔒 à révéler");
    expect(html).toContain("pas de bilan en 2026");
    expect(html).toContain("Le palmarès se remplit");
    expect(html).toContain("Complet au 1ᵉʳ février au plus tard");
  });
});

describe("l'œuvre de l'année sur l'écran des distinctions (#373)", () => {
  const withFavorites = () => {
    const books = TEN_DATES.map((date) => book(date));
    const result = deriveYearReview("2026", "2027-01", {
      books,
      objectivesByMonth: {},
      picks: [
        { month: "2026-03", kind: "favorite", readingId: books[0].readings[0].id },
        { month: "2026-05", kind: "good_surprise", readingId: books[2].readings[0].id },
      ],
      readingEvents: [],
      yearWork: null,
      arrivalMonth: null,
    });
    if (result.kind !== "ready") throw new Error("attendu « ready »");
    return result;
  };
  const picksSlideHtml = async (data: YearReviewData, yearWorkPicker?: ReactNode) => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const slide = buildYearReviewSlides(data, { isLatestClosedYear: true, yearWorkPicker }).find((candidate) => candidate.key === "picks");
    if (slide === undefined) throw new Error("écran des distinctions absent");
    return renderToStaticMarkup(<>{slide.content}</>);
  };

  it("l'élection prend la place de la liste des coups de cœur, pas celle des autres distinctions", async () => {
    const html = await picksSlideHtml(withFavorites(), <p data-testid="picker">élection</p>);
    expect(html).toContain('data-testid="picker"');
    // La bonne surprise reste une liste ; le coup de cœur n'y figure plus qu'à travers l'élection.
    expect(html).toContain("Titre");
    expect(html.match(/<li/g)?.length).toBe(1);
  });

  it("sans élection fournie, la liste reste telle quelle", async () => {
    const html = await picksSlideHtml(withFavorites());
    expect(html.match(/<li/g)?.length).toBe(2);
  });
});
