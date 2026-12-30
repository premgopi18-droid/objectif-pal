import { classifyScannedCode } from "@/lib/resolution/barcode-router";

/**
 * Les codes déjà scannés dans la session de rafale (#430). Le doublon d'une
 * ligne visible se décide ICI, de façon synchrone — plus dans l'updater de
 * `setItems`, que React n'exécute tout de suite que si aucune mise à jour
 * n'est en attente : en pleine rafale, les résolutions en écrivent en continu,
 * et le drapeau posé dans l'updater arrivait trop tard. Une résolution partait
 * alors pour une ligne qui n'existait pas — cascade refaite, geste rejoué,
 * signal en retard.
 *
 * Pur, sans React : `claim` dit si le code est neuf ET le réserve dans le même
 * appel ; « Retirer » une ligne le libère (le rescanner crée une ligne neuve),
 * et une ligne EN ERREUR aussi : la rescanner, c'est réessayer. Les lignes
 * photo (#108) n'ont pas de code : jamais des doublons.
 *
 * Invariant : le registre se lit et s'écrit HORS du rendu (scan, retrait,
 * résolution) — le lire dans le JSX donnerait des valeurs périmées, sans re-rendu.
 */
export type SessionCodes = {
  /** Vrai si le livre est neuf dans la session — il est alors réservé. Faux : c'est un doublon. */
  claim: (code: string) => boolean;
  /** La ligne de ce code est retirée, ou en erreur : le livre redevient neuf. */
  release: (code: string | null) => void;
};

/**
 * L'identité d'un livre scanné, celle du routeur (review #431, S1) : un ISBN
 * par son EAN-13 — zxing rend le même livre tantôt nu, tantôt avec son
 * supplément prix (`978220508724651095`), et deux lignes pour un livre
 * feraient deux écritures —, un UPC par ses chiffres tels qu'imprimés (sans le
 * zéro de tête de zxing, #397), supplément compris : il distingue deux numéros
 * d'une même série.
 */
export function sessionIdentityOf(code: string): string {
  const scanned = classifyScannedCode(code);
  return scanned.type === "isbn" ? scanned.ean13 : scanned.raw;
}

/** `initialLines` : la session restaurée (#131) — ses lignes en erreur restent réessayables. */
export function createSessionCodes(initialLines: readonly { code: string | null; status: string }[]): SessionCodes {
  const identities = new Set(
    initialLines.flatMap((line) => (line.code === null || line.status === "error" ? [] : [sessionIdentityOf(line.code)])),
  );
  return {
    claim: (code) => {
      const identity = sessionIdentityOf(code);
      if (identities.has(identity)) return false;
      identities.add(identity);
      return true;
    },
    release: (code) => {
      if (code !== null) identities.delete(sessionIdentityOf(code));
    },
  };
}

/** Deux codes désignent-ils le même livre de la session ? (Le message « Déjà scanné » va sur SA ligne.) */
export const isSameSessionBook = (left: string | null, right: string): boolean =>
  left !== null && sessionIdentityOf(left) === sessionIdentityOf(right);
