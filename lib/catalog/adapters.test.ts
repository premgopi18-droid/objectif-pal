import { describe, expect, it } from "vitest";
import { catalogBookFromBnf, catalogBookFromGoogle, catalogBookFromKnown, catalogSeriesFromGcd, presentOnly } from "./adapters";

describe("les adaptateurs de sources (#383)", () => {
  it("BnF : jamais de couverture (elle n'en a pas), date normalisée, titre vide = écarté", () => {
    const record = {
      isbn: "9782352947943",
      title: "Seul sur Mars",
      seriesName: null,
      issueNumber: null,
      bnfSeriesId: null,
      authors: "Andy Weir",
      publisher: "Bragelonne",
      pageCount: 403,
      publishedDate: "DL 2014",
    };
    expect(catalogBookFromBnf(record)).toMatchObject({ barcode: "9782352947943", coverUrl: null, publishedDate: "2014", source: "bnf" });
    expect(catalogBookFromBnf({ ...record, title: "  " })).toBeNull();
  });

  it("Google : la date avec heure et fuseau garde le jour écrit, une pagination nulle tombe", () => {
    expect(
      catalogBookFromGoogle({
        isbn: "9782072927515",
        title: "La Horde du Contrevent",
        authors: null,
        publisher: "",
        pageCount: 0,
        coverUrl: null,
        publishedDate: "2027-02-11T00:00:00+01:00",
      }),
    ).toMatchObject({ publishedDate: "2027-02-11", pageCount: null, publisher: null, source: "google_books" });
  });

  it("connu dans l'app : un fascicule sans titre prend le nom de sa série ; rien à afficher = écarté", () => {
    const row = {
      barcode: "76194134182700111",
      title: null,
      series_name: "Saga",
      issue_number: "1",
      authors: null,
      publisher: "Image",
      page_count: null,
      published_date: "2012-03-14",
      cover_url: "https://x/cover.jpg",
    };
    expect(catalogBookFromKnown(row)).toMatchObject({ barcode: "76194134182700111", title: "Saga", issueNumber: "1", source: "known" });
    expect(catalogBookFromKnown({ ...row, series_name: null })).toBeNull();
  });

  it("séries GCD : la VF repérée, une série sans fascicule écartée", () => {
    const row = { id: 12, name: "Astérix", publisher: "Dargaud", year_began: 1961, language_id: 34, issue_count: 40 };
    expect(catalogSeriesFromGcd(row, 34)).toEqual({ seriesId: 12, name: "Astérix", publisher: "Dargaud", yearBegan: 1961, issueCount: 40, isFrench: true });
    expect(catalogSeriesFromGcd({ ...row, language_id: 25 }, 34)?.isFrench).toBe(false);
    expect(catalogSeriesFromGcd({ ...row, issue_count: 0 }, 34)).toBeNull();
  });

  it("presentOnly retire les écartés", () => {
    expect(presentOnly([1, null, 2])).toEqual([1, 2]);
  });
});
