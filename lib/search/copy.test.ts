import { describe, expect, it } from "vitest";
import { backLinkLabel, parseSearchOrigin, SEARCH_ORIGINS } from "@/lib/search/copy";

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
