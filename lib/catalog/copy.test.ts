import { describe, expect, it } from "vitest";
import {
  catalogBookMeta,
  catalogResultCountLabel,
  catalogSeriesMeta,
  googleAddedLabel,
  manualEntryLabel,
  ownedEditionsLabel,
} from "@/lib/catalog/copy";

describe("les textes du catalogue (#383)", () => {
  it("le compte des éditions déjà à soi s'accorde", () => {
    expect(ownedEditionsLabel(1)).toBe("1 édition est déjà dans ta bibliothèque : on ne la répète pas ici.");
    expect(ownedEditionsLabel(3)).toBe("3 éditions sont déjà dans ta bibliothèque : on ne les répète pas ici.");
    expect(catalogResultCountLabel(2)).toBe("2 résultats dans les catalogues");
  });

  it("Google Books dit ce qu'il a ajouté, ou rien", () => {
    expect(googleAddedLabel(0)).toBe("Google Books n'a rien de plus.");
    expect(googleAddedLabel(2)).toBe("Google Books a ajouté 2 éditions.");
  });

  it("la saisie à la main annonce son pré-remplissage, seulement quand il y en a un", () => {
    expect(manualEntryLabel("  blacksad ")).toBe("Pas trouvé ? Saisis-le à la main (pré-rempli avec « blacksad »)");
    expect(manualEntryLabel("")).toBe("Pas trouvé ? Saisis-le à la main");
  });

  it("les méta de ligne sautent ce qui manque", () => {
    expect(catalogSeriesMeta({ publisher: "Dargaud", yearBegan: 2000, issueCount: 7 })).toBe("Dargaud · 2000 · 7 numéros");
    expect(catalogSeriesMeta({ publisher: null, yearBegan: null, issueCount: 1 })).toBe("1 numéro");
    expect(catalogBookMeta({ authors: "Andy Weir", publisher: null, publishedDate: "2015-10" })).toBe("Andy Weir · 2015");
    expect(catalogBookMeta({ authors: null, publisher: null, publishedDate: null })).toBe("");
  });
});
