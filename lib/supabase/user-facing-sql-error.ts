import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";

/**
 * Le préfixe qui marque un `raise exception` SQL **destiné à l'écran**.
 *
 * Sans convention explicite, tout `raise exception` finirait affiché à
 * l'utilisateur — y compris celui qu'un futur contributeur ajouterait pour une
 * raison technique. On ne remonte donc QUE les messages qui se présentent, et
 * on retire le préfixe avant l'affichage. Partagé par toutes les RPC métier
 * (fusion de livres #100, référentiel de séries #291).
 */
export const SQL_USER_MESSAGE_PREFIX = "UX: ";
/** Le code PostgreSQL d'un `raise exception` sans `errcode` explicite. */
export const POSTGRES_RAISE_EXCEPTION = "P0001";

/**
 * Le catalogue des refus SQL (specs §4.18, décision 6 — lot 0 #329, PR 3) : une
 * RPC lève `raise exception 'UX: series_name_invalid'`, une CLÉ stable, et la
 * phrase vit ici, côté TypeScript — là où une deuxième langue pourra la
 * traduire, sans migration SQL.
 *
 * Vide à l'ouverture, volontairement : aucune RPC ne lève encore de clé, et une
 * entrée qu'aucune RPC ne lève serait du texte mort. La première migration qui
 * en lève une ajoute sa phrase ici, dans le même commit. Les 15 phrases
 * d'avant le lot 0 continuent de s'afficher telles quelles (on ne les migre
 * pas en passant).
 */
export const SQL_USER_MESSAGES: Readonly<Record<string, string>> = {};

/**
 * La forme d'une clé du catalogue : minuscules, chiffres, soulignés. Le test
 * de contrat l'impose à chaque clé livrée et à chaque refus des migrations.
 */
export const SQL_MESSAGE_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

/**
 * Une phrase contient une espace ; un texte d'un seul tenant est une clé, même
 * mal formée (`seriesNameInvalid`, `2fa_required`) — elle passe donc par le
 * catalogue et n'est jamais affichée brute.
 */
const isSentence = (text: string): boolean => /\s/.test(text);

/**
 * Un échec de RPC → le message à montrer. Tout ce qui n'est pas un refus
 * métier explicitement marqué part sur le message générique : une panne ne
 * doit jamais exposer d'interne (§8).
 *
 * Après le préfixe : une CLÉ est traduite par le catalogue ; une clé ABSENTE
 * du catalogue est un oubli de développeur — journalisée, jamais affichée
 * brute (« series_name_invalid » à l'écran) : le message générique la
 * remplace. Une phrase (l'existant) s'affiche telle quelle.
 */
export function userFacingSqlError(
  code: string | undefined,
  message: string,
  catalogue: Readonly<Record<string, string>> = SQL_USER_MESSAGES,
): string {
  if (code !== POSTGRES_RAISE_EXCEPTION || !message.includes(SQL_USER_MESSAGE_PREFIX)) {
    return GENERIC_ERROR_MESSAGE;
  }
  // PostgREST peut préfixer le message ; on repart du marqueur, pas du début.
  const text = message.slice(message.indexOf(SQL_USER_MESSAGE_PREFIX) + SQL_USER_MESSAGE_PREFIX.length).trim();
  if (isSentence(text)) return text;
  // `Object.hasOwn` : une clé « constructor » ne doit pas lire le prototype.
  if (Object.hasOwn(catalogue, text)) return catalogue[text];
  console.error(`[sql] refus « ${text} » absent du catalogue SQL_USER_MESSAGES`);
  return GENERIC_ERROR_MESSAGE;
}
