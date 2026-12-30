import { normalizeForSearch } from "@/lib/search/entry-search";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { normalizeSeriesName } from "@/lib/series/normalize";

/**
 * Le rapprochement au scan d'une fiche SANS code : une envie (#393, specs
 * §4.22) ou un emprunt (#426, §4.13). On a noté « Blacksad 7 » à la main (ou
 * depuis le catalogue, sans ISBN ; ou l'étiquette de la médiathèque cache le
 * code), et on scanne le livre — en librairie, ou pour l'acheter après l'avoir
 * lu. Sans rapprochement, le geste créerait une seconde fiche, et l'envie ou
 * l'emprunt resterait ouvert à côté.
 *
 * La décision est PURE et prudente : elle PROPOSE, la feuille demande « c'est
 * elle ? » / « c'est lui ? » en montrant la série et le tome, jamais de fusion
 * silencieuse. Les mêmes seuils pour les deux natures : une fiche sans code est
 * une fiche sans code.
 *
 * D'abord un VETO (review #396, I1) : deux tomes lisibles qui diffèrent, ou deux
 * séries connues qui diffèrent, ne sont jamais le même livre — quelle que soit
 * la clé. La BnF donne souvent un titre égal au nom de la série (« Fables »,
 * tome 7) : sans veto, l'envie du tome 3 serait proposée au scan du tome 7.
 *
 * Puis deux clés, chacune exigeant ses deux moitiés des DEUX côtés — un champ
 * absent ne matche jamais :
 *
 *  - la série et le tome : même nom normalisé (la clé du référentiel,
 *    `normalizeSeriesName`) ET même tome canonique (`parseVolumeNumber` :
 *    « T07 », « Tome 7 » et « 7 » sont le même) ;
 *  - le titre et les auteurs : les mots du titre (ponctuation et apostrophes
 *    ignorées), en entier ou avant le sous-titre (« Joyland : roman » est
 *    « Joyland »), ET les auteurs de l'envie tous présents parmi ceux du scan
 *    (l'ordre, la ponctuation et un coauteur de plus ne comptent pas).
 *
 * Plusieurs candidates possibles (deux fiches pour le même tome, une envie ET
 * un emprunt) : UNE seule proposition part. L'EMPRUNT d'abord
 * (`CODELESS_KIND_PRIORITY`, review #432 S1 — décidé ici, pas par l'ordre du
 * chargeur) : le livre qu'on tient est plus sûrement celui qu'on a emprunté
 * que celui qu'on convoitait. Dans une même nature, la PREMIÈRE dans l'ordre
 * donné — le chargeur les trie de la plus ancienne à la plus récente.
 */

/** La nature d'une candidate — elle choisit la question posée et la porte qui donne le code. */
export type CodelessKind = "wish" | "loan";

/** L'ordre de préférence quand plusieurs natures ressemblent (#426). */
export const CODELESS_KIND_PRIORITY: readonly CodelessKind[] = ["loan", "wish"];

/** Une envie ou un emprunt ouvert dont le livre n'a ni code-barres ni ISBN — les seules candidates. */
export type CodelessCandidate = {
  kind: CodelessKind;
  /** L'identifiant de l'envie ou de l'emprunt — ce que la feuille renvoie au « oui ». */
  id: string;
  bookId: string;
  title: string;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
};

/** Ce que le scan sait du livre — les champs qui servent au rapprochement. */
export type ScannedBookIdentity = {
  title: string | null;
  seriesName: string | null;
  issueNumber: string | null;
  authors: string | null;
};

/** La proposition rendue au client : de quoi montrer la fiche (titre, série, tome), et la désigner. */
export type CodelessMatch = Pick<CodelessCandidate, "kind" | "id" | "bookId" | "title" | "seriesName" | "issueNumber">;

/** Les mots d'un texte, normalisés : casse, accents, ligatures et ponctuation ne comptent pas. */
const wordsOf = (text: string | null): string[] =>
  text === null ? [] : normalizeForSearch(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const seriesKey = (name: string | null): string | null => {
  if (name === null) return null;
  const key = normalizeSeriesName(name);
  return key === "" ? null : key;
};

/** Les clés d'un titre : le titre entier, et sa partie avant le sous-titre (« : »). */
const titleKeys = (title: string | null): string[] => {
  if (title === null) return [];
  const keys = [wordsOf(title).join(" "), wordsOf(title.split(":")[0]).join(" ")];
  return [...new Set(keys.filter(Boolean))];
};

const bothEqual = (left: string | null, right: string | null): boolean => left !== null && left === right;

/** Deux valeurs CONNUES et différentes : le veto. Une valeur absente ne contredit rien. */
const contradicts = (left: string | null, right: string | null): boolean => left !== null && right !== null && left !== right;

const isVetoed = (scanned: ScannedBookIdentity, candidate: CodelessCandidate): boolean =>
  contradicts(parseVolumeNumber(scanned.issueNumber), parseVolumeNumber(candidate.issueNumber)) ||
  contradicts(seriesKey(scanned.seriesName), seriesKey(candidate.seriesName));

const isSameSeriesVolume = (scanned: ScannedBookIdentity, candidate: CodelessCandidate): boolean =>
  bothEqual(seriesKey(scanned.seriesName), seriesKey(candidate.seriesName)) &&
  bothEqual(parseVolumeNumber(scanned.issueNumber), parseVolumeNumber(candidate.issueNumber));

const isSameTitle = (scanned: ScannedBookIdentity, candidate: CodelessCandidate): boolean => {
  const candidateKeys = titleKeys(candidate.title);
  return titleKeys(scanned.title).some((key) => candidateKeys.includes(key));
};

/** Les auteurs de la candidate, TOUS parmi ceux du scan — une note à la main en porte souvent un seul. */
const hasCandidateAuthors = (scanned: ScannedBookIdentity, candidate: CodelessCandidate): boolean => {
  const candidateWords = wordsOf(candidate.authors);
  const scannedWords = new Set(wordsOf(scanned.authors));
  return candidateWords.length > 0 && candidateWords.every((word) => scannedWords.has(word));
};

export function matchCodelessBook(
  scanned: ScannedBookIdentity,
  candidates: readonly CodelessCandidate[],
): CodelessMatch | null {
  const isMatch = (candidate: CodelessCandidate): boolean =>
    !isVetoed(scanned, candidate) &&
    (isSameSeriesVolume(scanned, candidate) || (isSameTitle(scanned, candidate) && hasCandidateAuthors(scanned, candidate)));
  const match = CODELESS_KIND_PRIORITY.map((kind) =>
    candidates.find((candidate) => candidate.kind === kind && isMatch(candidate)),
  ).find((candidate) => candidate !== undefined);
  if (!match) return null;
  const { kind, id, bookId, title, seriesName, issueNumber } = match;
  return { kind, id, bookId, title, seriesName, issueNumber };
}
