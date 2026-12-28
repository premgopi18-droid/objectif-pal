import { describe, expect, it } from "vitest";
import { canonicalBarcode, classifyScannedCode, isBareUpc, isbn13ToIsbn10, normalizeIsbn, normalizeUpcForMetron } from "./barcode-router";

describe("le routage du code scanné (specs §5.1)", () => {
  it("un EAN-13 978… est un ISBN", () => {
    const code = classifyScannedCode("9782344036952");
    expect(code).toMatchObject({ type: "isbn", ean13: "9782344036952" });
  });

  it("un EAN-13 979… est un ISBN (sans équivalent ISBN-10)", () => {
    const code = classifyScannedCode("9791032700327");
    expect(code).toMatchObject({ type: "isbn", isbnCandidates: ["9791032700327"] });
  });

  it("le supplément d'un ISBN est le PRIX : on le jette", () => {
    // Le cas réel des specs §5.1 : 978067172440551095 → 51095 = 10,95 $.
    const code = classifyScannedCode("978067172440551095");
    expect(code).toMatchObject({ type: "isbn", ean13: "9780671724405" });
  });

  it("un ISBN-13 978… produit aussi son équivalent ISBN-10 (GCD stocke les deux)", () => {
    const code = classifyScannedCode("9780671724405");
    expect(code.type).toBe("isbn");
    if (code.type === "isbn") expect(code.isbnCandidates).toEqual(["9780671724405", "0671724401"]);
  });

  it("un ISBN-10 en X produit les deux casses (la casse du dump GCD n'est pas garantie)", () => {
    const code = classifyScannedCode("9780439420891");
    expect(code.type).toBe("isbn");
    if (code.type === "isbn") {
      expect(code.isbnCandidates).toEqual(["9780439420891", "043942089X", "043942089x"]);
    }
  });

  it("un UPC-A 12 chiffres est un fascicule, sans supplément", () => {
    expect(classifyScannedCode("761941341743")).toEqual({
      type: "upc",
      raw: "761941341743",
      base: "761941341743",
      supplement: null,
    });
  });

  it("le supplément d'un UPC est le numéro d'issue : on le GARDE", () => {
    expect(classifyScannedCode("76194134174312321")).toEqual({
      type: "upc",
      raw: "76194134174312321",
      base: "761941341743",
      supplement: "12321",
    });
  });

  it("le zéro de tête EAN-13 d'un UPC-A est retiré (la forme que rend zxing-cpp)", () => {
    // zxing-wasm rend « 0761941341743 » pour un UPC-A : le préfixe GCD attend
    // les 12 chiffres imprimés, pas la forme EAN-13.
    expect(classifyScannedCode("0761941341743")).toEqual({
      type: "upc",
      raw: "761941341743",
      base: "761941341743",
      supplement: null,
    });
    expect(classifyScannedCode("076194134174312321")).toEqual({
      type: "upc",
      raw: "76194134174312321",
      base: "761941341743",
      supplement: "12321",
    });
  });

  it("les séparateurs et espaces du scan sont nettoyés", () => {
    expect(classifyScannedCode("978-2-344-03695-2")).toMatchObject({ type: "isbn", ean13: "9782344036952" });
  });

  it("un code trop court est invalide (jamais d'exception)", () => {
    expect(classifyScannedCode("1234")).toEqual({ type: "invalid", raw: "1234" });
  });
});

describe("canonicalBarcode — la forme stockée d'un code (#397)", () => {
  it("retire le zéro de tête de zxing sur un UPC-A, avec ou sans supplément", () => {
    expect(canonicalBarcode("0761941341743")).toBe("761941341743");
    expect(canonicalBarcode("076194134174312321")).toBe("76194134174312321");
  });

  it("laisse la forme imprimée telle quelle — l'opération est idempotente", () => {
    expect(canonicalBarcode("761941341743")).toBe("761941341743");
    expect(canonicalBarcode(canonicalBarcode("0761941341743"))).toBe("761941341743");
  });

  it("un UPC-A imprimé qui commence lui-même par 0 n'est jamais tronqué au second passage (review #398, I1)", () => {
    // Titan, Zenescope, Topps… : 4 728 fascicules à 17 chiffres en 0 dans GCD.
    expect(canonicalBarcode("007447016502600111")).toBe("07447016502600111");
    expect(canonicalBarcode("07447016502600111")).toBe("07447016502600111");
    expect(canonicalBarcode("0074470165026")).toBe("074470165026");
    expect(canonicalBarcode("074470165026")).toBe("074470165026");
    // Supplément de 2 chiffres : zxing rend 15 chiffres, la forme imprimée en a 14.
    expect(canonicalBarcode("007447016502612")).toBe("07447016502612");
    expect(canonicalBarcode("07447016502612")).toBe("07447016502612");
  });

  it("ne touche ni à un ISBN (supplément prix compris) ni à un EAN qui ne commence pas par 0", () => {
    expect(canonicalBarcode("978043942089151095")).toBe("978043942089151095");
    expect(canonicalBarcode("9782205050172")).toBe("9782205050172");
    expect(canonicalBarcode("3770017095013")).toBe("3770017095013");
  });
});

describe("isBareUpc — un UPC sans supplément de 5, code de série possible (#399)", () => {
  it("12 chiffres, ou 14 (supplément de 2), et la forme zxing qui s'y ramène", () => {
    expect(isBareUpc(classifyScannedCode("761941341743"))).toBe(true);
    expect(isBareUpc(classifyScannedCode("76194134174312"))).toBe(true);
    expect(isBareUpc(classifyScannedCode("0761941341743"))).toBe(true);
  });

  it("un UPC complet, un ISBN, un EAN de produit ou un code invalide n'en sont pas", () => {
    expect(isBareUpc(classifyScannedCode("76194134174312311"))).toBe(false);
    expect(isBareUpc(classifyScannedCode("9782070342266"))).toBe(false);
    expect(isBareUpc(classifyScannedCode("3770001234567"))).toBe(false);
    expect(isBareUpc(classifyScannedCode("1234"))).toBe(false);
  });
});

describe("isbn13ToIsbn10", () => {
  it("convertit un 978 en recalculant la clé", () => {
    // Vérifié contre la ligne réelle du dump GCD : 9780671724405 ↔ 0671724401.
    expect(isbn13ToIsbn10("9780671724405")).toBe("0671724401");
  });

  it("sait produire la clé X", () => {
    // Couple réel : 978-0-439-42089-1 ↔ 0-439-42089-X.
    expect(isbn13ToIsbn10("9780439420891")).toBe("043942089X");
  });

  it("refuse un 979", () => {
    expect(isbn13ToIsbn10("9791032700327")).toBeNull();
  });
});

describe("normalizeIsbn (l'ISBN tel qu'une source l'écrit, #383)", () => {
  it("les tirets et espaces des notices BnF tombent", () => {
    expect(normalizeIsbn("978-2-35294-794-3")).toBe("9782352947943");
    expect(normalizeIsbn("979-10-281 0402-3")).toBe("9791028104023");
  });

  it("un ISBN-10 devient son EAN-13, X final compris, en minuscule aussi", () => {
    expect(normalizeIsbn("2811215727")).toBe("9782811215729");
    expect(normalizeIsbn("043942089x")).toBe("9780439420891");
  });

  it("une clé fausse, une longueur fausse ou un EAN hors Bookland ne sont pas des ISBN", () => {
    expect(normalizeIsbn("9782352947944")).toBeNull();
    expect(normalizeIsbn("2811215728")).toBeNull();
    expect(normalizeIsbn("3760156480012")).toBeNull();
    expect(normalizeIsbn("9790060115615")).toBeNull(); // un ISMN : une partition, pas un livre
    expect(normalizeIsbn("97823529479")).toBeNull();
    expect(normalizeIsbn("")).toBeNull();
    expect(normalizeIsbn(null)).toBeNull();
  });
});

describe("normalizeUpcForMetron (la variante → couverture principale)", () => {
  it("remet le chiffre de couverture à 1", () => {
    // Cas réels mesurés (specs §5.4) : GCD indexe la variante, Metron la principale.
    expect(normalizeUpcForMetron("76194134174312321")).toBe("76194134174312311");
    expect(normalizeUpcForMetron("75960620928601421")).toBe("75960620928601411");
  });

  it("laisse une couverture principale inchangée", () => {
    expect(normalizeUpcForMetron("76194134174312311")).toBe("76194134174312311");
  });

  it("rend null sans supplément (rien à normaliser)", () => {
    expect(normalizeUpcForMetron("761941341743")).toBeNull();
  });
});
