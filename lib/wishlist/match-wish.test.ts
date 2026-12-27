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
      seriesName: "Blacksad",
      issueNumber: "7",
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

  it("VETO : un autre tome lisible n'est jamais proposé, même titre et mêmes auteurs (review #396, I1)", () => {
    // La fixture BnF 9791026828822 : titre « Fables », série « Fables », tome 7.
    const fables7 = { title: "Fables", seriesName: "Fables", issueNumber: "7", authors: "Bill Willingham" };
    const fables3 = wish({ title: "Fables", seriesName: "Fables", issueNumber: "3", authors: "Bill Willingham" });
    expect(matchCodelessWish(fables7, [fables3])).toBeNull();
    const onePiece3 = wish({ title: "One Piece", seriesName: null, issueNumber: "Tome 3", authors: "Eiichirō Oda" });
    expect(matchCodelessWish({ title: "One Piece", seriesName: "One Piece", issueNumber: "12", authors: "Eiichirō Oda" }, [onePiece3])).toBeNull();
  });

  it("VETO : deux séries connues et différentes ne sont pas le même livre", () => {
    const other = wish({ title: "Intégrale", seriesName: "Thorgal", issueNumber: null, authors: "Jean Van Hamme" });
    expect(matchCodelessWish({ title: "Intégrale", seriesName: "XIII", issueNumber: null, authors: "Jean Van Hamme" }, [other])).toBeNull();
  });

  it("un tome absent d'un côté ne contredit rien : titre et auteurs suffisent", () => {
    const novel = wish({ title: "Fables", seriesName: null, issueNumber: null, authors: "Bill Willingham" });
    expect(matchCodelessWish({ title: "Fables", seriesName: "Fables", issueNumber: "7", authors: "Bill Willingham" }, [novel])).not.toBeNull();
  });

  it("titre : apostrophe typographique et sous-titre de la BnF ignorés (review #396, M4)", () => {
    const arabe = wish({ title: "L'Arabe du futur", seriesName: null, issueNumber: null, authors: "Riad Sattouf" });
    expect(matchCodelessWish({ title: "L’Arabe du futur", seriesName: null, issueNumber: null, authors: "Riad Sattouf" }, [arabe])).not.toBeNull();
    const joyland = wish({ title: "Joyland", seriesName: null, issueNumber: null, authors: "Stephen King" });
    expect(matchCodelessWish({ title: "Joyland : roman", seriesName: null, issueNumber: null, authors: "King, Stephen" }, [joyland])).not.toBeNull();
  });

  it("auteurs : ceux de l'envie, tous présents parmi ceux du scan — un coauteur de plus ne gêne pas", () => {
    const asterix = wish({ title: "Le Tour de Gaule", seriesName: null, issueNumber: null, authors: "Goscinny" });
    const scan = { title: "Le Tour de Gaule", seriesName: null, issueNumber: null, authors: "René Goscinny ; Albert Uderzo" };
    expect(matchCodelessWish(scan, [asterix])).not.toBeNull();
    // L'inverse ne vaut pas : un auteur de l'envie absent du scan.
    expect(matchCodelessWish({ ...scan, authors: "Albert Uderzo" }, [asterix])).toBeNull();
  });

  it("ne propose rien sans envie candidate", () => {
    expect(matchCodelessWish(scanned(), [])).toBeNull();
  });
});
