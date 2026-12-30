import { describe, expect, it } from "vitest";
import { ownershipFactOf, readingFactOf } from "@/lib/pal/derive-pal";
import { deriveSeries } from "@/lib/series/derive-series";
import {
  deriveOwnBookState,
  deriveSearchEntries,
  groupSearchResults,
  type SearchBookRow,
  type SearchEntry,
  type SearchResult,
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
    wishlist_items: [],
    loans: [],
    ...overrides,
  };
}

const shelf = { owned_since: null, disposed_at: null, deleted_at: null, declared_at: "2024-01-01T12:00:00Z", reopened_after: null };
const finished = (finishedAt: string | null) => ({ status: "finished" as const, started_at: null, finished_at: finishedAt, deleted_at: null });
const bought = (purchasedAt: string) => ({ purchased_at: purchasedAt, deleted_at: null });

describe("deriveOwnBookState — les règles partagées, jamais recalculées à part", () => {
  it("un livre de l'étagère déjà lu n'est PAS « dans la pile » (critère de #382)", () => {
    expect(deriveOwnBookState(row({ ownerships: [shelf], readings: [finished(null)] }))).toBe("read");
    // Lu à une date connue après sa déclaration : sorti de la pile (#378), donc « Lu » aujourd'hui.
    expect(deriveOwnBookState(row({ ownerships: [shelf], readings: [finished("2026-12-01")] }))).toBe("read");
  });

  it("possédé et pas lu : dans la pile ; lu après l'achat : lu", () => {
    expect(deriveOwnBookState(row({ ownerships: [shelf] }))).toBe("pile");
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")] }))).toBe("pile");
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")], readings: [finished("2026-11-20")] }))).toBe("read");
  });

  it("une lecture en cours domine, emprunt compris", () => {
    const reading = { status: "reading" as const, started_at: null, finished_at: null, deleted_at: null };
    expect(deriveOwnBookState(row({ purchases: [bought("2026-11-02")], readings: [reading] }))).toBe("reading");
    expect(deriveOwnBookState(row({ readings: [reading] }))).toBe("reading");
  });

  it("hors inventaire : l'emprunt, lu ou non, et le livre cédé", () => {
    const abandoned = { status: "abandoned" as const, started_at: null, finished_at: null, deleted_at: null };
    expect(deriveOwnBookState(row({ readings: [finished("2026-10-01")] }))).toBe("borrowed-read");
    expect(deriveOwnBookState(row({ readings: [abandoned] }))).toBe("borrowed");
    expect(
      deriveOwnBookState(row({ ownerships: [{ owned_since: null, disposed_at: "2026-12-01", deleted_at: null, declared_at: "2024-01-01T12:00:00Z", reopened_after: null }] })),
    ).toBe("disposed");
  });

  it("l'emprunt en cours (#164) : « Emprunté · à lire », avant l'envie et l'histoire ; fermé, il ne compte plus", () => {
    const openLoan = { ended_at: null, deleted_at: null };
    expect(deriveOwnBookState(row({ loans: [openLoan] }))).toBe("on-loan");
    // Emprunté, déjà lu (une relecture), et convoité : il est entre mes mains — c'est ce qui compte.
    expect(deriveOwnBookState(row({ loans: [openLoan], readings: [finished("2026-03-01")], wishlist_items: [{ closed_at: null, deleted_at: null }] }))).toBe("on-loan");
    expect(deriveOwnBookState(row({ loans: [{ ended_at: "2026-12-29T10:00:00Z", deleted_at: null }] }))).toBeNull();
    expect(deriveOwnBookState(row({ loans: [{ ended_at: null, deleted_at: "2026-12-29T10:00:00Z" }] }))).toBeNull();
    // À soi, l'inventaire l'emporte (l'acquisition ferme l'emprunt — un résidu ne ment pas).
    expect(deriveOwnBookState(row({ loans: [openLoan], ownerships: [shelf] }))).toBe("pile");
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
    seriesVolumeState: "pile",
    isInInventory: true,
    hasReadings: false,
    ...overrides,
  };
}

const onePiece = (issueNumber: string, seriesVolumeState: SearchEntry["seriesVolumeState"] = "read") =>
  entry({
    title: `One Piece ${issueNumber}`,
    seriesName: "One Piece",
    seriesId: "s-op",
    referenceSeriesName: "One Piece",
    issueNumber,
    state: seriesVolumeState === "read" ? "read" : seriesVolumeState === "pile" ? "pile" : "disposed",
    seriesVolumeState,
  });

const titles = (results: SearchResult[]) =>
  results.map((result) => (result.kind === "book" ? result.entry.title : `Série · ${result.name}`));

describe("groupSearchResults — séries d'abord, puis les livres par état", () => {
  it("deux tomes trouvés font une ligne de série, rangée par numéro ; le résumé couvre TOUTE la série", () => {
    const volumes = [onePiece("3"), onePiece("1"), onePiece("2", "pile")];
    const all = [...volumes, onePiece("4", "pile"), entry()];
    const [series, ...rest] = groupSearchResults([volumes[0], volumes[1]], all, "one piece");
    expect(series.kind === "series" && series.matchingVolumes.map((volume) => volume.issueNumber)).toEqual(["1", "3"]);
    expect(series.kind === "series" && series.summary).toEqual({ read: 2, pile: 2 });
    expect(rest).toEqual([]);
  });

  it("un seul tome trouvé reste une ligne de livre", () => {
    expect(groupSearchResults([onePiece("1")], [onePiece("1"), onePiece("2")], "one").map((result) => result.kind)).toEqual(["book"]);
  });

  it("des tomes que la fiche ne compte pas (cédé non lu, emprunt abandonné) ne font pas une série (#295, review #385 S1)", () => {
    const results = groupSearchResults([onePiece("1", "other"), onePiece("2", "other")], [], "one");
    expect(results.map((result) => result.kind)).toEqual(["book", "book"]);
  });

  it("un numéro tapé tel quel sort son tome de la ligne de série, en tête (review #385, I2)", () => {
    const matches = ["10", "100", "101", "110"].map((number) => onePiece(number));
    expect(titles(groupSearchResults(matches, matches, "one piece 10"))).toEqual(["One Piece 10", "Série · One Piece"]);
    expect(titles(groupSearchResults(matches, matches, "one piece 010"))).toEqual(["One Piece 10", "Série · One Piece"]);
    // Sans numéro tapé, tout se replie.
    expect(titles(groupSearchResults(matches, matches, "one piece"))).toEqual(["Série · One Piece"]);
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
      "a",
    );
    expect(titles(results)).toEqual(["Écume", "Delta", "Alpha", "Bravo", "Yéti", "Zèbre"]);
  });
});

describe("le résumé d'une série dans la loupe = sa fiche (review #385, B1)", () => {
  const inSeries = (overrides: Partial<SearchBookRow>) =>
    row({ series_id: "s-b", series: { name: "Blacksad" }, series_name: "Blacksad", ...overrides });
  const reading = { status: "reading" as const, started_at: null, finished_at: null, deleted_at: null };
  const disposed = { owned_since: null, disposed_at: "2026-12-01", deleted_at: null, declared_at: "2024-01-01T12:00:00Z", reopened_after: null };

  // Le scénario de la review : 3 lus possédés, un emprunt en cours, une relecture, un lu puis donné.
  const rows = [
    inSeries({ issue_number: "1", ownerships: [shelf], readings: [finished(null)] }),
    inSeries({ issue_number: "2", ownerships: [shelf], readings: [finished(null)] }),
    inSeries({ issue_number: "3", ownerships: [shelf], readings: [finished(null)] }),
    inSeries({ issue_number: "4", readings: [reading] }),
    inSeries({ issue_number: "5", ownerships: [disposed], readings: [finished("2026-11-01")] }),
    inSeries({ issue_number: "6", purchases: [bought("2026-01-02")], readings: [finished("2026-01-20"), reading] }),
  ];

  it("ni l'emprunt en cours ni la relecture ne sont « dans ta pile » ; le lu puis donné est lu", () => {
    const entries = deriveSearchEntries(rows);
    const [series] = groupSearchResults(entries, entries, "blacksad");
    expect(series.kind === "series" && series.summary).toEqual({ read: 5, pile: 0 });
  });

  it("et la fiche série dit la même chose", () => {
    const [progress] = deriveSeries(
      [
        {
          id: "s-b",
          name: "Blacksad",
          category: "bd",
          totalVolumes: null,
          isOngoing: false,
          factDeclaredBy: null,
          factDeclaredAt: null,
          factSource: "human",
          humanTotalVolumes: null,
          humanIsOngoing: null,
          humanDeclaredBy: null,
          humanDeclaredAt: null,
          factLockedAt: null,
          factConfirmedBy: null,
        },
      ],
      rows.map((book) => ({
        id: book.id,
        seriesId: "s-b",
        title: book.title,
        category: book.category,
        issueNumber: book.issue_number,
        coverUrl: null,
        publisher: null,
        purchases: (book.purchases ?? []).map((purchase) => ({ purchasedAt: purchase.purchased_at, deletedAt: purchase.deleted_at })),
        readings: (book.readings ?? []).map(readingFactOf),
        isWished: false,
        ownerships: (book.ownerships ?? []).map(ownershipFactOf),
      })),
      new Map(),
    );
    expect({ read: progress.read, pile: progress.pile }).toEqual({ read: 5, pile: 0 });
  });
});

describe("les envies dans la loupe (#384, §4.22) — « ♡ Envie », jamais de l'inventaire", () => {
  const openWish = { closed_at: null, deleted_at: null };

  it("une fiche-envie s'affiche « ♡ Envie » ; close ou supprimée, elle redevient une fiche sans trace", () => {
    expect(deriveOwnBookState(row({ wishlist_items: [openWish] }))).toBe("wish");
    expect(deriveOwnBookState(row({ wishlist_items: [{ closed_at: "2026-12-20T10:00:00Z", deleted_at: null }] }))).toBeNull();
    expect(deriveOwnBookState(row({ wishlist_items: [{ closed_at: null, deleted_at: "2026-12-20T10:00:00Z" }] }))).toBeNull();
  });

  it("ce qu'on convoite l'emporte sur l'histoire (emprunt lu, cédé), jamais sur l'inventaire ni la lecture en cours", () => {
    expect(deriveOwnBookState(row({ readings: [finished("2026-10-01")], wishlist_items: [openWish] }))).toBe("wish");
    expect(deriveOwnBookState(row({ purchases: [{ purchased_at: "2025-01-01", deleted_at: null }], ownerships: [{ ...shelf, disposed_at: "2025-06-01" }], wishlist_items: [openWish] }))).toBe("wish");
    expect(deriveOwnBookState(row({ ownerships: [shelf], wishlist_items: [openWish] }))).toBe("pile");
    expect(deriveOwnBookState(row({ readings: [{ status: "reading", started_at: "2026-12-01", finished_at: null, deleted_at: null }], wishlist_items: [openWish] }))).toBe("reading");
  });

  it("le tome en envie vaut « wish » pour sa série — un emprunt lu puis convoité reste « lu »", () => {
    const [wished, readThenWished] = deriveSearchEntries([
      row({ wishlist_items: [openWish] }),
      row({ readings: [finished("2026-10-01")], wishlist_items: [openWish] }),
    ]);
    expect(wished.seriesVolumeState).toBe("wish");
    expect(wished.isInInventory).toBe(false);
    expect(readThenWished.seriesVolumeState).toBe("read");
  });

  it("deux envies ne font pas une ligne de série : la fiche ne les compte pas", () => {
    const results = groupSearchResults([onePiece("1", "wish"), onePiece("2", "wish")], [], "one");
    expect(results.map((result) => result.kind)).toEqual(["book", "book"]);
  });

  it("une envie se range après le possédé, avant les emprunts", () => {
    const results = groupSearchResults(
      [entry({ title: "Emprunt", state: "borrowed-read" }), entry({ title: "Envie", state: "wish" }), entry({ title: "Étagère", state: "owned" })],
      [],
      "e",
    );
    expect(titles(results)).toEqual(["Étagère", "Envie", "Emprunt"]);
  });
});
