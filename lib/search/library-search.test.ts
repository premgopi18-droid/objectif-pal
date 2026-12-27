import { describe, expect, it } from "vitest";
import { buildSearchIndex, searchIndex } from "./entry-search";
import {
  deriveOwnBookState,
  deriveSearchEntries,
  groupSearchResults,
  SEARCH_ENTRY_FIELDS,
  type SearchBookRow,
  type SearchEntry,
} from "./library-search";

/** La loupe (#382) — des faits aux états par les règles partagées, puis le rangement des réponses. */

let counter = 0;

function row(overrides: Partial<SearchBookRow> = {}): SearchBookRow {
  counter += 1;
  return {
    id: `book-${counter}`,
    title: `Livre ${counter}`,
    series_name: null,
    series_id: null,
    issue_number: null,
    category: "bd",
    cover_url: null,
    authors: null,
    publisher: null,
    isbn: null,
    barcode_raw: null,
    series: null,
    readings: [],
    purchases: [],
    ownerships: [],
    ...overrides,
  };
}

const shelf = { owned_since: null, disposed_at: null, deleted_at: null };
const finished = (finishedAt: string | null) => ({ status: "finished" as const, finished_at: finishedAt, deleted_at: null });
const bought = (purchasedAt: string) => ({ purchased_at: purchasedAt, deleted_at: null });

describe("deriveOwnBookState — les règles partagées, jamais recalculées à part", () => {
  it("un livre de l'étagère déjà lu n'est PAS « dans la pile » (critère de #382)", () => {
    expect(deriveOwnBookState(row({ ownerships: [shelf], readings: [finished(null)] }))).toBe("read");
    // Même lu à une date connue (la règle de l'étagère, #378 en attente) : la pile ne le compte pas.
    expect(deriveOwnBookState(row({ ownerships: [shelf], readings: [finished("2026-12-01")] }))).toBe("read");
  });

  it("possédé et pas lu : dans la pile ; lu après l'achat : lu", () => {
    expect(deriveOwnBookState(row({ ownerships: [shelf] }))).toBe("pile");
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")] }))).toBe("pile");
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")], readings: [finished("2026-11-20")] }))).toBe("read");
  });

  it("une lecture en cours domine, emprunt compris", () => {
    const reading = { status: "reading" as const, finished_at: null, deleted_at: null };
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")], readings: [reading] }))).toBe("reading");
    expect(deriveOwnBookState(row({ readings: [reading] }))).toBe("reading");
  });

  it("hors inventaire : l'emprunt, lu ou non, et le livre cédé", () => {
    const abandoned = { status: "abandoned" as const, finished_at: null, deleted_at: null };
    expect(deriveOwnBookState(row({ readings: [finished("2026-10-01")] }))).toBe("borrowed-read");
    expect(deriveOwnBookState(row({ readings: [abandoned] }))).toBe("borrowed");
    expect(
      deriveOwnBookState(row({ ownerships: [{ owned_since: null, disposed_at: "2026-12-01", deleted_at: null }] })),
    ).toBe("disposed");
  });

  it("une fiche sans trace (ou dont les traces sont supprimées) n'est plus à personne", () => {
    expect(deriveOwnBookState(row())).toBeNull();
    expect(deriveOwnBookState(row({ purchases: [{ purchased_at: "2026-11-02", deleted_at: "2026-11-03" }] }))).toBeNull();
  });
});

describe("deriveSearchEntries", () => {
  it("garde l'état, le lien d'inventaire et le nom de série du référentiel ; écarte les fiches sans trace", () => {
    const entries = deriveSearchEntries([
      row({ id: "a", ownerships: [shelf], series_id: "s1", series: { name: "Blacksad" } }),
      row({ id: "b", readings: [finished("2026-10-01")] }),
      row({ id: "c" }),
    ]);
    expect(entries.map((entry) => [entry.bookId, entry.state, entry.isInInventory, entry.hasReadings])).toEqual([
      ["a", "pile", true, false],
      ["b", "borrowed-read", false, true],
    ]);
    expect(entries[0].referenceSeriesName).toBe("Blacksad");
  });
});

/** Une entrée d'index toute faite, pour le rangement. */
function entry(overrides: Partial<SearchEntry> = {}): SearchEntry {
  counter += 1;
  return {
    bookId: `entry-${counter}`,
    title: `Livre ${counter}`,
    seriesName: null,
    seriesId: null,
    referenceSeriesName: null,
    issueNumber: null,
    authors: null,
    publisher: null,
    isbn: null,
    barcode: null,
    category: "bd",
    coverUrl: null,
    state: "pile",
    isInInventory: true,
    hasReadings: false,
    ...overrides,
  };
}

const blacksad = (issueNumber: string, state: SearchEntry["state"] = "read") =>
  entry({
    title: `Blacksad ${issueNumber}`,
    seriesName: "Blacksad",
    seriesId: "s-blacksad",
    referenceSeriesName: "Blacksad",
    issueNumber,
    authors: "Guarnido",
    state,
  });

describe("SEARCH_ENTRY_FIELDS — le prédicat commun, plus le nom du référentiel", () => {
  it("le nom de série du référentiel trouve un tome rangé sous un autre nom", () => {
    const book = entry({ seriesName: "Blake & Mortimer", referenceSeriesName: "Blake et Mortimer" });
    const index = buildSearchIndex([book], SEARCH_ENTRY_FIELDS);
    expect(searchIndex(index, "blake et mortimer")).toEqual([book]);
    expect(searchIndex(index, "blake &")).toEqual([book]);
  });
});

describe("groupSearchResults — séries d'abord, puis les livres par état", () => {
  it("deux tomes trouvés font une ligne de série, rangée par numéro ; le résumé couvre TOUTE la série", () => {
    const volumes = [blacksad("3"), blacksad("1"), blacksad("2", "pile")];
    const all = [...volumes, blacksad("4", "pile"), entry()];
    const [series, ...rest] = groupSearchResults([volumes[0], volumes[1]], all);
    expect(series.kind === "series" && series.matchingVolumes.map((volume) => volume.issueNumber)).toEqual(["1", "3"]);
    expect(series.kind === "series" && series.summary).toEqual({ read: 2, pile: 2 });
    expect(rest).toEqual([]);
  });

  it("un seul tome trouvé reste une ligne de livre", () => {
    const results = groupSearchResults([blacksad("1")], [blacksad("1"), blacksad("2")]);
    expect(results.map((result) => result.kind)).toEqual(["book"]);
  });

  it("deux tomes cédés ne font pas une série à suivre (review #295) : ils restent des livres", () => {
    const results = groupSearchResults([blacksad("1", "disposed"), blacksad("2", "disposed")], []);
    expect(results.map((result) => result.kind)).toEqual(["book", "book"]);
  });

  it("les livres se rangent par état — en cours, pile, lus, emprunts, cédés — puis par titre", () => {
    const results = groupSearchResults(
      [
        entry({ title: "Zèbre", state: "disposed" }),
        entry({ title: "Bravo", state: "read" }),
        entry({ title: "Alpha", state: "read" }),
        entry({ title: "Yéti", state: "borrowed-read" }),
        entry({ title: "Écume", state: "reading" }),
        entry({ title: "Delta", state: "pile" }),
      ],
      [],
    );
    expect(results.map((result) => (result.kind === "book" ? result.entry.title : result.name))).toEqual([
      "Écume",
      "Delta",
      "Alpha",
      "Bravo",
      "Yéti",
      "Zèbre",
    ]);
  });
});
