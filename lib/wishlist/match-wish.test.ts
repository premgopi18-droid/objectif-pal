import { describe, expect, it } from "vitest";
import { matchCodelessWish, type CodelessWish, type ScannedBookIdentity } from "./match-wish";

const wish = (overrides: Partial<CodelessWish> = {}): CodelessWish => ({
  wishId: "wish-1",
  bookId: "book-1",
  title: "Amarillo",
  seriesName: "Blacksad",
  issueNumber: "7",
  authors: "Juan Díaz Canales",
  ...overrides,
});

const scanned = (overrides: Partial<ScannedBookIdentity> = {}): ScannedBookIdentity => ({
  title: "Blacksad - Tome 7 - Alors, tout tombe (1re partie)",
  seriesName: "Blacksad",
  issueNumber: "Tome 7",
  authors: null,
  ...overrides,
});

describe("matchCodelessWish (#393)", () => {
  it("rapproche par série et tome, casse, accents et écriture du tome ignorés", () => {
    expect(matchCodelessWish(scanned({ seriesName: "BLACKSAD", issueNumber: "T07" }), [wish()])).toEqual({
      wishId: "wish-1",
      bookId: "book-1",
      title: "Amarillo",
    });
    expect(matchCodelessWish(scanned({ seriesName: "Astérix" }), [wish({ seriesName: "asterix" })])).not.toBeNull();
  });

  it("ne rapproche pas un autre tome de la même série", () => {
    expect(matchCodelessWish(scanned({ issueNumber: "6" }), [wish()])).toBeNull();
  });

  it("exige le tome des DEUX côtés : une série seule ne suffit pas", () => {
    expect(matchCodelessWish(scanned({ issueNumber: null }), [wish()])).toBeNull();
    expect(matchCodelessWish(scanned(), [wish({ issueNumber: null })])).toBeNull();
    // Un tome illisible n'est pas un tome.
    expect(matchCodelessWish(scanned({ issueNumber: "41 (842)" }), [wish({ issueNumber: "41" })])).toBeNull();
  });

  it("rapproche par titre et auteurs, quels que soient l'ordre et la ponctuation des noms", () => {
    const novel = wish({ title: "L'Étranger", seriesName: null, issueNumber: null, authors: "Albert Camus" });
    expect(matchCodelessWish({ title: "l'etranger", seriesName: null, issueNumber: null, authors: "Camus, Albert" }, [novel])).not.toBeNull();
  });

  it("exige les auteurs des DEUX côtés : un titre seul ne suffit pas", () => {
    const novel = wish({ title: "L'Étranger", seriesName: null, issueNumber: null, authors: null });
    expect(matchCodelessWish({ title: "L'Étranger", seriesName: null, issueNumber: null, authors: "Albert Camus" }, [novel])).toBeNull();
    const withAuthor = wish({ title: "L'Étranger", seriesName: null, issueNumber: null, authors: "Albert Camus" });
    expect(matchCodelessWish({ title: "L'Étranger", seriesName: null, issueNumber: null, authors: null }, [withAuthor])).toBeNull();
  });

  it("ne rapproche pas un même titre d'un autre auteur", () => {
    const novel = wish({ title: "Le Prophète", seriesName: null, issueNumber: null, authors: "Khalil Gibran" });
    expect(matchCodelessWish({ title: "Le Prophète", seriesName: null, issueNumber: null, authors: "Jacques Martin" }, [novel])).toBeNull();
  });

  it("ignore les champs vides ou blancs plutôt que de les égaler", () => {
    const blank = wish({ title: "  ", seriesName: " ", issueNumber: null, authors: " ; " });
    expect(matchCodelessWish({ title: "", seriesName: "", issueNumber: null, authors: "" }, [blank])).toBeNull();
  });

  it("rend la PREMIÈRE envie candidate dans l'ordre donné", () => {
    const older = wish({ wishId: "older", bookId: "book-older" });
    const newer = wish({ wishId: "newer", bookId: "book-newer" });
    expect(matchCodelessWish(scanned(), [older, newer])?.wishId).toBe("older");
  });

  it("ne propose rien sans envie candidate", () => {
    expect(matchCodelessWish(scanned(), [])).toBeNull();
  });
});
