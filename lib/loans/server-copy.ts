import "server-only";

/**
 * Les messages des emprunts que SEUL le serveur formule (#164, #426, #439) :
 * refus des gestes, échec de chargement. Ils voyagent dans la réponse de
 * l'action quand il le faut, jamais dans le JS du client — `LOAN_COPY`, lui,
 * part dans le premier chargement de la Biblio (budget de bundle, review #440).
 * Le garde `server-only` rend la frontière structurelle.
 */
export const LOAN_SERVER_COPY = {
  alreadyOwned: "Il est déjà à toi — pas besoin d'emprunt.",
  alreadyReading: "Tu es déjà en train de le lire.",
  loadError: "Impossible de charger tes emprunts — réessaie.",
  invalidLender: "Cette source d'emprunt n'est pas valide — 80 caractères au plus.",
  invalidDueDate: "Date de retour invalide.",
  extendWithoutDueDate: "Cet emprunt n'a pas de date de retour à prolonger.",
  extendConflict: "L'échéance a changé entre-temps — vérifie-la avant de prolonger encore.",
  matchUnavailable: "Cet emprunt a changé entre-temps — ce livre sera noté à part.",
  // « Une autre fiche » et pas « ta bibliothèque » (#160) : celle qui porte le code peut être une envie ou un emprunt (review #432).
  matchCodeTaken: "Ce livre a déjà une autre fiche chez toi — le geste ira sur elle, l'emprunt reste à part.",
} as const;
