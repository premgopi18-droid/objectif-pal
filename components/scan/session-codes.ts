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
 * appel ; « Retirer » une ligne le libère (le rescanner crée une ligne neuve).
 * Les lignes photo (#108) n'ont pas de code : jamais des doublons.
 */
export type SessionCodes = {
  /** Vrai si le code est neuf dans la session — il est alors réservé. Faux : c'est un doublon. */
  claim: (code: string) => boolean;
  /** La ligne de ce code est retirée : le code redevient neuf. */
  release: (code: string | null) => void;
};

export function createSessionCodes(initialCodes: readonly (string | null)[]): SessionCodes {
  const codes = new Set(initialCodes.filter((code): code is string => code !== null));
  return {
    claim: (code) => {
      if (codes.has(code)) return false;
      codes.add(code);
      return true;
    },
    release: (code) => {
      if (code !== null) codes.delete(code);
    },
  };
}
