import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { yearReviewHref } from "@/lib/year-review/routes";
import type { StatBookRecord } from "@/lib/stats/compute-stats";
import { StatsView } from "./stats-view";

/**
 * La vue Stats se calcule côté SERVEUR (#333, item 11), au jour qu'on lui
 * passe — celui de l'appareil quand `DeviceDaySync` l'a remonté. Au réveillon,
 * le même parc ne raconte pas la même chose des deux côtés de minuit : l'année
 * close n'existe qu'au 1ᵉʳ janvier.
 */
const finishedBook = (finishedAt: string): StatBookRecord => ({
  id: "book-1",
  title: "Titre",
  category: "bd",
  publisher: null,
  seriesName: null,
  pageCount: null,
  deletedAt: null,
  purchases: [],
  readings: [{ status: "finished", startedAt: finishedAt, finishedAt, rating: null, deletedAt: null }],
});

const render = (today: string) => renderToStaticMarkup(<StatsView records={[finishedBook("2026-06-14")]} today={today} />);

describe("StatsView — au jour de la vue (#333, item 11)", () => {
  it("le 1ᵉʳ janvier, l'année écoulée devient racontable ; la veille, pas encore", () => {
    expect(render("2027-01-01")).toContain(yearReviewHref("2026", "stats"));
    expect(render("2026-12-31")).not.toContain(yearReviewHref("2026", "stats"));
  });
});
