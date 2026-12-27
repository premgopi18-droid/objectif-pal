import { describe, expect, it } from "vitest";
import { CATALOG_QUERY_LENGTH, normalizeCatalogQuery } from "./query";

describe("normalizeCatalogQuery (#383)", () => {
  it("espaces réduits, contrôles retirés, casse et accents conservés", () => {
    expect(normalizeCatalogQuery("  Seul \t sur\n\nMars  ")).toBe("Seul sur Mars");
    expect(normalizeCatalogQuery("Astérix\u0000\u0007 le Gaulois")).toBe("Astérix le Gaulois");
  });

  it("NFC : un accent décomposé (clavier iOS, copier-coller) devient la forme composée", () => {
    expect(normalizeCatalogQuery("Aste\u0301rix")).toBe("Astérix");
  });

  it("hors bornes, rien ne part : sous 3 ou au-delà de 100 caractères, après nettoyage", () => {
    expect(normalizeCatalogQuery("ab")).toBeNull();
    expect(normalizeCatalogQuery("  a b c  ")).toBe("a b c");
    expect(normalizeCatalogQuery(" \u0000ab\u0000 ")).toBeNull();
    expect(normalizeCatalogQuery("x".repeat(CATALOG_QUERY_LENGTH.maximum))).toHaveLength(100);
    expect(normalizeCatalogQuery("x".repeat(CATALOG_QUERY_LENGTH.maximum + 1))).toBeNull();
  });

  it("les bornes comptent des caractères, pas des unités UTF-16 (emoji)", () => {
    expect(normalizeCatalogQuery("📚 one piece 📚")).toBe("📚 one piece 📚");
    expect(normalizeCatalogQuery("📚".repeat(CATALOG_QUERY_LENGTH.maximum - 3) + "abc")).not.toBeNull();
  });

  it("sans trois lettres ou chiffres, rien ne part : ponctuation et emoji ne cherchent rien (review #391)", () => {
    expect(normalizeCatalogQuery("...")).toBeNull();
    expect(normalizeCatalogQuery("📚📚📚")).toBeNull();
    expect(normalizeCatalogQuery("a.b")).toBeNull();
    expect(normalizeCatalogQuery("a.b.c")).toBe("a.b.c");
    expect(normalizeCatalogQuery("ワンピース")).toBe("ワンピース");
  });

  it("autre chose qu'une chaîne : rien", () => {
    expect(normalizeCatalogQuery(null)).toBeNull();
    expect(normalizeCatalogQuery(["seul sur mars"])).toBeNull();
  });
});
