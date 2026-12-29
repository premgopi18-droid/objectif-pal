import { describe, expect, it } from "vitest";
import { buildSearchIndex, searchIndex } from "@/lib/search/entry-search";
import { sortEntriesBy, type EntrySortOption } from "./entry-sort";

/** Le tri commun des listes (#217) — chaque option, ses égalités, sa stabilité. */

type Fixture = { id: string; createdAt: string; title: string; activityAt?: string };
const get = {
  createdAt: (entry: Fixture) => entry.createdAt,
  title: (entry: Fixture) => entry.title,
};

const entries: Fixture[] = [
  { id: "vieux", createdAt: "2026-01-10T08:00:00Z", title: "Zola" },
  { id: "recent", createdAt: "2026-08-01T08:00:00Z", title: "Astérix" },
  { id: "milieu", createdAt: "2026-05-01T08:00:00Z", title: "La Dernière Flamme" },
];

describe("sortEntriesBy", () => {
  it("« ajout » : le plus récent d'abord (le défaut demandé — #217)", () => {
    expect(sortEntriesBy(entries, "ajout", get).map((entry) => entry.id)).toEqual(["recent", "milieu", "vieux"]);
  });

  it("« ajout-ancien » : l'ordre inverse", () => {
    expect(sortEntriesBy(entries, "ajout-ancien", get).map((entry) => entry.id)).toEqual(["vieux", "milieu", "recent"]);
  });

  it("alphabétique fr, article COMPTÉ (décision du 15/08/2026) — et son inverse", () => {
    expect(sortEntriesBy(entries, "titre", get).map((entry) => entry.title)).toEqual([
      "Astérix",
      "La Dernière Flamme", // à L, pas à D — l'article compte
      "Zola",
    ]);
    expect(sortEntriesBy(entries, "titre-inverse", get).map((entry) => entry.title)).toEqual([
      "Zola",
      "La Dernière Flamme",
      "Astérix",
    ]);
  });

  it("« activite » suit activityAt quand il existe, retombe sur l'ajout sinon", () => {
    const withActivity = entries.map((entry) => ({ ...entry, activityAt: entry.id === "vieux" ? "2026-08-10" : "2026-02-01" }));
    const sorted = sortEntriesBy(withActivity, "activite", { ...get, activityAt: (entry) => entry.activityAt ?? "" });
    expect(sorted[0].id).toBe("vieux"); // vieille fiche, activité d'hier → en tête
    expect(sortEntriesBy(entries, "activite", get).map((entry) => entry.id)).toEqual(["recent", "milieu", "vieux"]);
  });

  it("égalité de date : départage par titre — une rafale sort lisible, et rien n'est muté", () => {
    const burst: Fixture[] = [
      { id: "b", createdAt: "2026-08-01T08:00:00Z", title: "Beta" },
      { id: "a", createdAt: "2026-08-01T08:00:00Z", title: "Alpha" },
    ];
    const sorted = sortEntriesBy(burst, "ajout", get);
    expect(sorted.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(burst.map((entry) => entry.id)).toEqual(["b", "a"]); // l'entrée est intacte
  });
});

describe("sortEntriesBy — la date de parution (#357)", () => {
  type Dated = Fixture & { publishedDate: string | null };
  const dated: Dated[] = [
    { id: "annee", createdAt: "2026-01-01T00:00:00Z", title: "B", publishedDate: "2023" },
    { id: "jour", createdAt: "2026-01-02T00:00:00Z", title: "C", publishedDate: "2023-10-18" },
    { id: "sans", createdAt: "2026-01-03T00:00:00Z", title: "A", publishedDate: null },
    { id: "vieux", createdAt: "2026-01-04T00:00:00Z", title: "D", publishedDate: "1987-04" },
    { id: "sans-2", createdAt: "2026-01-05T00:00:00Z", title: "Z", publishedDate: null },
  ];
  const withDate = { ...get, publishedDate: (entry: Dated) => entry.publishedDate };

  it("« parution » : la plus récente d'abord, les sans-date en bas (par titre)", () => {
    expect(sortEntriesBy(dated, "parution", withDate).map((entry) => entry.id)).toEqual(["jour", "annee", "vieux", "sans", "sans-2"]);
  });

  it("« parution-ancienne » : la plus ancienne d'abord, les sans-date TOUJOURS en bas", () => {
    expect(sortEntriesBy(dated, "parution-ancienne", withDate).map((entry) => entry.id)).toEqual(["vieux", "annee", "jour", "sans", "sans-2"]);
  });

  it("à date égale, le titre départage", () => {
    const twins: Dated[] = [
      { id: "z", createdAt: "2026-01-01T00:00:00Z", title: "Zénith", publishedDate: "2024-05-02" },
      { id: "a", createdAt: "2026-01-02T00:00:00Z", title: "Aube", publishedDate: "2024-05-02" },
    ];
    expect(sortEntriesBy(twins, "parution", withDate).map((entry) => entry.id)).toEqual(["a", "z"]);
  });

  it("une liste qui ne branche pas la date : tout le monde est « sans date », ordre alphabétique", () => {
    expect(sortEntriesBy(entries, "parution", get).map((entry) => entry.title)).toEqual(["Astérix", "La Dernière Flamme", "Zola"]);
  });
});

describe("trier, puis chercher (#333, item 6)", () => {
  type Book = { title: string; seriesName: string | null; createdAt: string; publishedDate: string | null };
  const books: Book[] = [
    { title: "Astérix le Gaulois", seriesName: "Astérix", createdAt: "2026-07-19T12:00:00Z", publishedDate: "1961" },
    { title: "Élodie", seriesName: null, createdAt: "2026-09-01T08:00:00Z", publishedDate: null },
    { title: "Blacksad", seriesName: "Blacksad", createdAt: "2026-07-19T12:00:00Z", publishedDate: "2000-11" },
    { title: "astérix chez les Belges", seriesName: "Astérix", createdAt: "2026-12-24T18:30:00Z", publishedDate: "1979-03-01" },
    { title: "Zorro", seriesName: null, createdAt: "2026-08-15T10:00:00Z", publishedDate: "2000" },
    { title: "Œuvre au noir", seriesName: null, createdAt: "2026-09-01T08:00:00Z", publishedDate: "1968" },
  ];
  const accessors = { createdAt: (book: Book) => book.createdAt, title: (book: Book) => book.title, publishedDate: (book: Book) => book.publishedDate };
  const fields = { title: (book: Book) => book.title, seriesName: (book: Book) => book.seriesName };
  const options: EntrySortOption[] = ["ajout", "ajout-ancien", "activite", "titre", "titre-inverse", "parution", "parution-ancienne"];

  it.each(options)("« %s » : filtrer la liste triée donne le tri des résultats filtrés", (option) => {
    for (const needle of ["", "asterix", "a", "oeuvre", "zzz"]) {
      const sortThenSearch = searchIndex(buildSearchIndex(sortEntriesBy(books, option, accessors), fields), needle);
      const searchThenSort = sortEntriesBy(searchIndex(buildSearchIndex(books, fields), needle), option, accessors);
      expect(sortThenSearch.map((book) => book.title)).toEqual(searchThenSort.map((book) => book.title));
    }
  });

  it("A → Z suit la collation française : accents et casse ne repoussent pas un titre en fin de liste", () => {
    expect(sortEntriesBy(books, "titre", accessors).map((book) => book.title)).toEqual([
      "astérix chez les Belges",
      "Astérix le Gaulois",
      "Blacksad",
      "Élodie",
      "Œuvre au noir",
      "Zorro",
    ]);
  });
});
