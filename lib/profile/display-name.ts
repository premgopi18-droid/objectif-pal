/**
 * La normalisation du pseudo (issue #224) — logique PURE, testée : le pseudo
 * est destiné à être MONTRÉ (page Profil aujourd'hui, cercle d'amis §4.14
 * demain), il doit rester propre quel que soit ce qui est tapé.
 */

/** Les bornes du pseudo — assez pour « Jean-Michel Dupont-Lajoie », pas pour un roman. */
export const DISPLAY_NAME_MAX_LENGTH = 40;

/** Le pseudo est unique depuis §4.14 (index insensible à la casse) — le même message partout. */
export const PSEUDO_TAKEN_MESSAGE = "Ce pseudo est déjà pris — choisis-en un autre.";

export type DisplayNameResult = { ok: true; value: string } | { ok: false; error: string };

/**
 * Trim + espaces internes réduits à un seul (un copier-coller enthousiaste ne
 * fabrique pas « Léna     du   plateau »), puis bornes. Vide = refusé : un
 * pseudo blanc rendrait le profil et le futur cercle illisibles.
 */
export function normalizeDisplayName(raw: string): DisplayNameResult {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length === 0) return { ok: false, error: "Le pseudo ne peut pas être vide." };
  if (value.length > DISPLAY_NAME_MAX_LENGTH) {
    return { ok: false, error: `Le pseudo est limité à ${DISPLAY_NAME_MAX_LENGTH} caractères.` };
  }
  return { ok: true, value };
}

/** Le nom montré quand le profil n'a pas pu être lu : neutre, jamais une donnée personnelle. */
export const ANONYMOUS_DISPLAY_NAME = "Paliste";

/**
 * Le nom qu'une carte image peut écrire (#403) : un pseudo CHOISI, jamais le
 * nom par défaut (nom Google, début d'email) d'un compte qui ne l'a pas
 * confirmé — `suggestion` le propose alors à la confirmation. Profil
 * illisible : le nom neutre, confirmé d'office (rien de personnel à publier,
 * et surtout rien à écraser par erreur).
 */
export type CardName = { confirmed: true; name: string } | { confirmed: false; suggestion: string };

export function cardNameOf(
  profile: { display_name: string; display_name_confirmed_at: string | null } | null,
): CardName {
  if (profile === null) return { confirmed: true, name: ANONYMOUS_DISPLAY_NAME };
  return profile.display_name_confirmed_at === null
    ? { confirmed: false, suggestion: profile.display_name }
    : { confirmed: true, name: profile.display_name };
}
