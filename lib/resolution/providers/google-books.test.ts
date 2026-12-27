import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "@/lib/resolution/types";
import { createGoogleBooksProvider, parseGoogleBooksSearch } from "./google-books";

/**
 * La recherche catalogue Google Books (#383), au tap seulement. Forme de
 * réponse de l'API `volumes?q=` (champs `volumeInfo.industryIdentifiers`).
 */

describe("parseGoogleBooksSearch", () => {
  it("l'ISBN-13 d'abord, l'ISBN-10 converti sinon ; sans ISBN valide, le volume tombe", () => {
    const books = parseGoogleBooksSearch({
      items: [
        {
          volumeInfo: {
            title: "Seul sur Mars",
            authors: ["Andy Weir"],
            publisher: "Bragelonne",
            publishedDate: "2016-04-20",
            pageCount: 480,
            industryIdentifiers: [
              { type: "ISBN_10", identifier: "2811217711" },
              { type: "ISBN_13", identifier: "9782811217716" },
            ],
            imageLinks: { thumbnail: "http://books.google.com/books/content?id=x&img=1" },
          },
        },
        { volumeInfo: { title: "Dix seulement", industryIdentifiers: [{ type: "ISBN_10", identifier: "2811215727" }] } },
        { volumeInfo: { title: "Numérisation", industryIdentifiers: [{ type: "OTHER", identifier: "UOM:39015" }] } },
        { volumeInfo: { industryIdentifiers: [{ type: "ISBN_13", identifier: "9782811215729" }] } },
      ],
    });
    expect(books).toEqual([
      {
        isbn: "9782811217716",
        title: "Seul sur Mars",
        authors: "Andy Weir",
        publisher: "Bragelonne",
        publishedDate: "2016-04-20",
        pageCount: 480,
        coverUrl: "https://books.google.com/books/content?id=x&img=1",
      },
      { isbn: "9782811215729", title: "Dix seulement", authors: null, publisher: null, publishedDate: null, pageCount: null, coverUrl: null },
    ]);
  });

  it("une charge sans `items` ne rend rien", () => {
    expect(parseGoogleBooksSearch({ totalItems: 0 })).toEqual([]);
    expect(parseGoogleBooksSearch(null)).toEqual([]);
  });
});

describe("createGoogleBooksProvider().searchBooks", () => {
  it("sans clé : rien, et ni quota ni réseau consommés", async () => {
    const fetchSpy = vi.fn();
    const consumeQuota = vi.fn();
    expect(await createGoogleBooksProvider(undefined, fetchSpy as unknown as typeof fetch, consumeQuota).searchBooks("mars")).toEqual([]);
    expect(consumeQuota).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("le quota de la clé épuisé : indisponible, et aucun appel réseau", async () => {
    const fetchSpy = vi.fn();
    const provider = createGoogleBooksProvider("key", fetchSpy as unknown as typeof fetch, async () => false);
    await expect(provider.searchBooks("mars")).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("la requête est passée telle quelle, encodée, bornée à 10 volumes de livres", async () => {
    const urls: string[] = [];
    const provider = createGoogleBooksProvider(
      "key",
      (async (url: string | URL) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ totalItems: 0 }), { status: 200 });
      }) as typeof fetch,
      async () => true,
    );
    await provider.searchBooks("isbn:1 & q=2");
    const params = new URL(urls[0]).searchParams;
    expect(params.get("q")).toBe("isbn:1 & q=2");
    expect(params.get("maxResults")).toBe("10");
    expect(params.get("printType")).toBe("books");
  });
});
