import { describe, expect, it } from "vitest";
import { createSessionCodes, isSameSessionBook, sessionIdentityOf } from "./session-codes";

const line = (code: string | null, status = "added") => ({ code, status });

describe("createSessionCodes — le doublon de session, décidé sur-le-champ (#430)", () => {
  it("un code neuf est réservé dans le même appel : le second scan, même immédiat, est un doublon", () => {
    const codes = createSessionCodes([]);
    // Deux scans du même livre avant tout rendu : aucune mise à jour React n'est
    // consultée — c'est ce qui manquait quand le drapeau vivait dans l'updater.
    expect(codes.claim("9782205087246")).toBe(true);
    expect(codes.claim("9782205087246")).toBe(false);
    expect(codes.claim("9782205087253")).toBe(true);
  });

  it("le même ISBN, nu ou avec son supplément prix, est UN livre (review #431, S1)", () => {
    const codes = createSessionCodes([]);
    expect(codes.claim("9782205087246")).toBe(true);
    expect(codes.claim("978220508724651095")).toBe(false);
  });

  it("deux numéros d'une série VO (même UPC, suppléments différents) restent deux livres", () => {
    const codes = createSessionCodes([]);
    expect(codes.claim("76194134174300111")).toBe(true);
    expect(codes.claim("76194134174300211")).toBe(true);
    // Le zéro de tête de zxing (#397) ne fait pas un autre livre.
    expect(codes.claim("076194134174300111")).toBe(false);
  });

  it("une session restaurée connaît ses codes (#131) — sauf ses lignes en erreur, qu'on rescanne pour réessayer", () => {
    const codes = createSessionCodes([line("9782205087246"), line(null), line("9782205087253", "error")]);
    expect(codes.claim("9782205087246")).toBe(false);
    expect(codes.claim("9782205087253")).toBe(true);
  });

  it("« Retirer » (ou l'erreur) libère le livre : le rescanner crée une ligne neuve", () => {
    const codes = createSessionCodes([line("9782205087246")]);
    codes.release("978220508724651095");
    expect(codes.claim("9782205087246")).toBe(true);
    // Une ligne photo retirée ne libère rien (et ne casse rien).
    expect(() => codes.release(null)).not.toThrow();
  });
});

describe("sessionIdentityOf / isSameSessionBook", () => {
  it("un ISBN par son EAN-13, un UPC par ses chiffres imprimés", () => {
    expect(sessionIdentityOf("978220508724651095")).toBe("9782205087246");
    expect(sessionIdentityOf("076194134174300111")).toBe("76194134174300111");
  });

  it("le message « Déjà scanné » trouve la ligne du même livre, jamais une ligne photo", () => {
    expect(isSameSessionBook("9782205087246", "978220508724651095")).toBe(true);
    expect(isSameSessionBook(null, "9782205087246")).toBe(false);
    expect(isSameSessionBook("9782205087253", "9782205087246")).toBe(false);
  });
});
