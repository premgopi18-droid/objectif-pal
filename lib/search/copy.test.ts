import { describe, expect, it } from "vitest";
import { backLinkLabel, OWN_BOOKS_LIST_COPY, parseSearchOrigin, SEARCH_ORIGINS } from "@/lib/search/copy";

describe("parseSearchOrigin", () => {
  it("reconnaît chaque porte de la loupe, Scanner compris (#383)", () => {
    expect(parseSearchOrigin("journal")).toBe("journal");
    expect(parseSearchOrigin("scanner")).toBe("scanner");
    expect(SEARCH_ORIGINS.scanner.href).toBe("/");
    expect(backLinkLabel("scanner")).toBe("Retour : Scanner");
  });

  it("toute autre valeur retombe sur la Biblio — même une clé héritée d'Object", () => {
    expect(parseSearchOrigin(undefined)).toBe("bibliotheque");
    expect(parseSearchOrigin("toString")).toBe("bibliotheque");
    expect(parseSearchOrigin(["journal"])).toBe("bibliotheque");
  });
});

describe("OWN_BOOKS_LIST_COPY (#333, item 5)", () => {
  it("le bouton et l'annonce, pluriels et nombres par lib/locale", () => {
    expect(OWN_BOOKS_LIST_COPY.showMore(1)).toBe("Voir plus (1 livre restant)");
    expect(OWN_BOOKS_LIST_COPY.showMore(359)).toBe("Voir plus (359 livres restants)");
    expect(OWN_BOOKS_LIST_COPY.shown(100, 409)).toBe("100 livres affichés sur 409");
    // Au-delà de mille, l'espace fine insécable de la locale.
    expect(OWN_BOOKS_LIST_COPY.shown(1000, 1200).replace(/\u202f/g, " ")).toBe("1 000 livres affichés sur 1 200");
  });
});
