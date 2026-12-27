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
 * elle ? », jamais de fusion silencieuse. Deux clés, chacune exigeant ses deux
 * moitiés des DEUX côtés — un champ absent ne matche jamais :
 *
 *  - la série et le tome : même nom normalisé (la clé du référentiel,
 *    `normalizeSeriesName`) ET même tome canonique (`parseVolumeNumber` :
 *    « T07 », « Tome 7 » et « 7 » sont le même) ;
 *  - le titre et les auteurs : même titre normalisé ET même ensemble de mots
 *    d'auteurs (« Goscinny, René » = « René Goscinny » — l'ordre et la
 *    ponctuation varient d'une source à l'autre, les noms non).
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

/** La proposition rendue au client : de quoi montrer l'envie, et la désigner. */
export type WishMatch = { wishId: string; bookId: string; title: string };

/** La clé d'un texte : la normalisation du référentiel de séries, appliquée aussi aux titres. */
const textKey = (text: string | null): string | null => {
  if (text === null) return null;
  const key = normalizeSeriesName(text);
  return key === "" ? null : key;
};

/** Les mots des auteurs, triés et sans doublon : ordre et ponctuation ne comptent pas. */
const authorsKey = (authors: string | null): string | null => {
  if (authors === null) return null;
  const words = normalizeForSearch(authors).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length === 0 ? null : [...new Set(words)].sort().join(" ");
};

const bothEqual = (left: string | null, right: string | null): boolean => left !== null && left === right;

const isSameSeriesVolume = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean =>
  bothEqual(textKey(scanned.seriesName), textKey(wish.seriesName)) &&
  bothEqual(parseVolumeNumber(scanned.issueNumber), parseVolumeNumber(wish.issueNumber));

const isSameTitleAndAuthors = (scanned: ScannedBookIdentity, wish: CodelessWish): boolean =>
  bothEqual(textKey(scanned.title), textKey(wish.title)) && bothEqual(authorsKey(scanned.authors), authorsKey(wish.authors));

export function matchCodelessWish(scanned: ScannedBookIdentity, wishes: readonly CodelessWish[]): WishMatch | null {
  const match = wishes.find((wish) => isSameSeriesVolume(scanned, wish) || isSameTitleAndAuthors(scanned, wish));
  return match ? { wishId: match.wishId, bookId: match.bookId, title: match.title } : null;
}
