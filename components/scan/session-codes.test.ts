import { describe, expect, it } from "vitest";
import { createSessionCodes } from "./session-codes";

describe("createSessionCodes — le doublon de session, décidé sur-le-champ (#430)", () => {
  it("un code neuf est réservé dans le même appel : le second scan, même immédiat, est un doublon", () => {
    const codes = createSessionCodes([]);
    // Deux scans du même livre avant tout rendu : aucune mise à jour React n'est
    // consultée — c'est ce qui manquait quand le drapeau vivait dans l'updater.
    expect(codes.claim("9782205087246")).toBe(true);
    expect(codes.claim("9782205087246")).toBe(false);
    expect(codes.claim("9782205087247")).toBe(true);
  });

  it("une session restaurée connaît ses codes (#131) — les lignes photo n'en ont pas", () => {
    const codes = createSessionCodes(["9782205087246", null]);
    expect(codes.claim("9782205087246")).toBe(false);
  });

  it("« Retirer » libère le code : le rescanner crée une ligne neuve", () => {
    const codes = createSessionCodes(["9782205087246"]);
    codes.release("9782205087246");
    expect(codes.claim("9782205087246")).toBe(true);
    // Une ligne photo retirée ne libère rien (et ne casse rien).
    expect(() => codes.release(null)).not.toThrow();
  });
});
