/**
 * Les textes de la feuille de partage (§4.15) — commune au bilan du mois et à
 * la rétrospective de l'année depuis #371 : le fichier de copy du domaine.
 */
export const SHARE_COPY = {
  close: "Fermer",
  textButton: "En texte — pour le conducteur",
  imageHeading: "Ou en image",
  copyBlocked: "La copie automatique a été bloquée — sélectionne le texte ci-dessous :",

  /**
   * La porte du nom (#403) : la carte image n'écrit qu'un pseudo CHOISI. Celui
   * d'un compte qui ne l'a jamais confirmé vient de Google ou de l'email.
   */
  nameGate: {
    title: "Le nom sur ta carte",
    explanation:
      "Ce nom a été posé à ton inscription, tu ne l'as pas encore choisi : confirme-le, ou choisis un pseudo. C'est lui qu'affichera ta carte — et l'app partout ailleurs.",
    inputLabel: "Pseudo pour la carte",
    placeholder: "Ton pseudo",
    confirm: "Confirmer ce nom",
    pending: "Enregistrement…",
  },
} as const;
