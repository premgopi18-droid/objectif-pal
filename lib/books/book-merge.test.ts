import { describe, expect, it } from "vitest";
import { mergeBookFieldsOnRescan } from "./book-merge";
import type { BookInput } from "./actions";

/**
 * La règle de fusion au rescan (specs §4.2) : titre et catégorie de l'input
 * font TOUJOURS foi (l'utilisateur vient de les valider) ; les autres champs
 * ne COMBLENT que les NULL sans jamais écraser une valeur existante ; et le
 * livre supprimé en douceur ressuscite.
 */

function input(overrides: Partial<BookInput> = {}): BookInput {
  return {
    title: "Titre input",
    seriesName: "Série input",
    issueNumber: "3",
    authors: "Auteur input",
    publisher: "Éditeur input",
    pageCount: 200,
    coverUrl: "https://example.test/input.jpg",
    category: "manga",
    barcodeRaw: "123456789012",
    barcodeType: "isbn",
    isbn: "9781234567890",
    metadataSource: "manual",
    metadataSourceId: null,
    ...overrides,
  };
}

const existingFull = {
  series_name: "Série existante",
  series_id: "series-existante",
  issue_number: "1",
  authors: "Auteur existant",
  publisher: "Éditeur existant",
  page_count: 100,
  isbn: "9789999999999",
  cover_url: "https://example.test/existing.jpg",
  published_date: "2019-04",
};

const existingEmpty = {
  series_name: null,
  series_id: null,
  issue_number: null,
  authors: null,
  publisher: null,
  page_count: null,
  isbn: null,
  cover_url: null,
  published_date: null,
};

describe("mergeBookFieldsOnRescan", () => {
  it("titre et catégorie viennent TOUJOURS de l'input (la validation de l'utilisateur fait foi)", () => {
    const payload = mergeBookFieldsOnRescan(existingFull, input({ title: "  Nouveau titre  ", category: "roman" }));
    expect(payload.title).toBe("Nouveau titre"); // trimé
    expect(payload.category).toBe("roman");
  });

  it("un champ existant non-null n'est JAMAIS écrasé par l'input", () => {
    const payload = mergeBookFieldsOnRescan(existingFull, input());
    expect(payload.series_name).toBe("Série existante");
    expect(payload.issue_number).toBe("1");
    expect(payload.authors).toBe("Auteur existant");
    expect(payload.publisher).toBe("Éditeur existant");
    expect(payload.page_count).toBe(100);
    expect(payload.isbn).toBe("9789999999999");
    expect(payload.cover_url).toBe("https://example.test/existing.jpg");
  });

  it("un NULL en base est comblé par l'input", () => {
    const payload = mergeBookFieldsOnRescan(existingEmpty, input());
    expect(payload.series_name).toBe("Série input");
    expect(payload.issue_number).toBe("3");
    expect(payload.authors).toBe("Auteur input");
    expect(payload.publisher).toBe("Éditeur input");
    expect(payload.page_count).toBe(200);
    expect(payload.isbn).toBe("9781234567890");
    expect(payload.cover_url).toBe("https://example.test/input.jpg");
  });

  it("un NULL en base ET un NULL en input restent NULL", () => {
    const payload = mergeBookFieldsOnRescan(existingEmpty, input({ authors: null, pageCount: null }));
    expect(payload.authors).toBeNull();
    expect(payload.page_count).toBeNull();
  });

  it("deleted_at est remis à null : le livre supprimé en douceur ressuscite", () => {
    const payload = mergeBookFieldsOnRescan(existingFull, input());
    expect(payload.deleted_at).toBeNull();
  });

  it("le rescan ne touche jamais le choix de couverture (#275) : ni cover_chosen_at, ni une cover_url existante", () => {
    const payload = mergeBookFieldsOnRescan(existingFull, input({ coverUrl: "https://example.test/autre.jpg" }));
    expect("cover_chosen_at" in payload).toBe(false);
    expect(payload.cover_url).toBe("https://example.test/existing.jpg");
  });
});

describe("mergeBookFieldsOnRescan — le lien au référentiel de séries (#291)", () => {
  it("un livre pas encore relié prend la série résolue par le scan", () => {
    expect(mergeBookFieldsOnRescan(existingEmpty, input(), "series-resolue").series_id).toBe("series-resolue");
  });

  it("un livre déjà relié garde sa série, même si la source en propose une autre", () => {
    expect(mergeBookFieldsOnRescan(existingFull, input(), "series-autre").series_id).toBe("series-existante");
  });

  it("sans série résolue, rien ne bouge", () => {
    expect(mergeBookFieldsOnRescan(existingEmpty, input()).series_id).toBeNull();
  });
});

describe("mergeBookFieldsOnRescan — la date de parution (#357)", () => {
  it("comble une date absente, assainie au passage", () => {
    expect(mergeBookFieldsOnRescan(existingEmpty, input({ publishedDate: "2023-10-18" })).published_date).toBe("2023-10-18");
    expect(mergeBookFieldsOnRescan(existingEmpty, input({ publishedDate: "DL 2023" })).published_date).toBe("2023");
  });

  it("n'écrase jamais une date déjà là (peut-être corrigée à la main)", () => {
    expect(mergeBookFieldsOnRescan(existingFull, input({ publishedDate: "2023-10-18" })).published_date).toBe("2019-04");
  });

  it("une date illisible ou absente ne pose rien", () => {
    expect(mergeBookFieldsOnRescan(existingEmpty, input({ publishedDate: "n'importe quoi" })).published_date).toBeNull();
    expect(mergeBookFieldsOnRescan(existingEmpty, input()).published_date).toBeNull();
  });
});
