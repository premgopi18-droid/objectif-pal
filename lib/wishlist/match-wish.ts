import { normalizeForSearch } from "@/lib/search/entry-search";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";
import { normalizeSeriesName } from "@/lib/series/normalize";

/**
 * Le rapprochement au scan d'une envie SANS code (#393, specs §4.22) : on a
 * noté « Blacksad 7 » à la main (ou depuis le catalogue, sans ISBN), et on
 * scanne le livre en librairie. Sans rapprochement, l'achat créerait une
 * seconde fiche et l'envie resterait ouverte à côté.
 *
 * La décision est PURE et prudente : elle PROPOSE, la feuille demande « c'est
 * elle ? » en montrant la série et le tome, jamais de fusion silencieuse.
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
 * Plusieurs envies possibles (deux fiches pour le même tome) : la PREMIÈRE
 * dans l'ordre donné l'emporte — le chargeur les trie de la plus ancienne à
 * la plus récente.
 */

/** Une envie ouverte dont le livre n'a ni code-barres ni ISBN — la seule candidate. */
export type CodelessWish = {
  wishId: string;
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

/** La proposition rendue au client : de quoi montrer l'envie (titre, série, tome), et la désigner. */
export type WishMatch = Pick<CodelessWish, "wishId" | "bookId" | "title" | "seriesName" | "issueNumber">;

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

const isVetoed = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean =>
  contradicts(parseVolumeNumber(scanned.issueNumber), parseVolumeNumber(wish.issueNumber)) ||
  contradicts(seriesKey(scanned.seriesName), seriesKey(wish.seriesName));

const isSameSeriesVolume = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean =>
  bothEqual(seriesKey(scanned.seriesName), seriesKey(wish.seriesName)) &&
  bothEqual(parseVolumeNumber(scanned.issueNumber), parseVolumeNumber(wish.issueNumber));

const isSameTitle = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean => {
  const wishKeys = titleKeys(wish.title);
  return titleKeys(scanned.title).some((key) => wishKeys.includes(key));
};

/** Les auteurs de l'envie, TOUS parmi ceux du scan — l'envie en note souvent un seul. */
const hasWishAuthors = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean => {
  const wishWords = wordsOf(wish.authors);
  const scannedWords = new Set(wordsOf(scanned.authors));
  return wishWords.length > 0 && wishWords.every((word) => scannedWords.has(word));
};

export function matchCodelessWish(scanned: ScannedBookIdentity, wishes: readonly CodelessWish[]): WishMatch | null {
  const match = wishes.find(
    (wish) =>
      !isVetoed(scanned, wish) &&
      (isSameSeriesVolume(scanned, wish) || (isSameTitle(scanned, wish) && hasWishAuthors(scanned, wish))),
  );
  return match
    ? { wishId: match.wishId, bookId: match.bookId, title: match.title, seriesName: match.seriesName, issueNumber: match.issueNumber }
    : null;
}
