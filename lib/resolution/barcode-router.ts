/**
 * Le routage d'un code scanné — specs §5.1 : les premiers chiffres du code
 * disent eux-mêmes ce que c'est, il n'y a qu'un seul point d'entrée.
 *
 * Le piège du supplément de 5 chiffres (§5.1) :
 *   - sur un fascicule (UPC-A)   → numéro d'issue + couverture + tirage : ON LE GARDE ;
 *   - sur un livre (EAN-13 978…) → le prix : ON LE JETTE.
 */

/** EAN-13 d'un livre : préfixe « Bookland ». */
const BOOKLAND_PREFIXES = /^97[89]/;

/** Longueurs : UPC-A nu, et UPC-A + supplément de 5. */
const UPC_BASE_LENGTH = 12;
const UPC_WITH_SUPPLEMENT_LENGTH = 17;
export const EAN13_LENGTH = 13;
const MINIMUM_BARCODE_LENGTH = 8;
/**
 * Les longueurs du code que rend zxing-cpp pour un UPC-A : sa forme EAN-13, nue
 * ou suivie d'un supplément de 2 ou 5 chiffres. Elles SEULES portent le zéro de
 * tête ajouté (review #398, I1) : un UPC-A imprimé peut lui-même commencer par
 * 0 (« 07447016502600111 », 17 chiffres) — retirer le zéro de tout code de 13
 * chiffres ou plus tronquerait cette forme imprimée au second passage.
 */
const ZXING_UPC_AS_EAN13_LENGTHS: ReadonlySet<number> = new Set([EAN13_LENGTH, EAN13_LENGTH + 2, EAN13_LENGTH + 5]);

/** Vrai si le code désigne un LIVRE (préfixe Bookland → ISBN). Pure, client-safe. */
/**
 * La forme d'un code BRUT tel que le scan le produit : des chiffres, de 8 à 18
 * (EAN-13 + supplément prix = 18). Tout ce qui entre en base ou dans un chemin
 * Storage sous ce nom doit la respecter (audit #274).
 */
export const RAW_BARCODE_PATTERN = /^\d{8,18}$/;

export function isBooklandCode(code: string): boolean {
  return BOOKLAND_PREFIXES.test(code);
}

export type ScannedCode =
  | {
      type: "isbn";
      /** Les chiffres tels que scannés (supplément prix inclus s'il y était). */
      raw: string;
      /** L'EAN-13 seul — le prix est jeté. */
      ean13: string;
      /** Les formes sous lesquelles chercher : EAN-13, et ISBN-10 si convertible. */
      isbnCandidates: string[];
    }
  | {
      type: "upc";
      raw: string;
      /** Les 12 premiers chiffres — identifient le TITRE (la série). */
      base: string;
      /** Les 5 chiffres du supplément (numéro + couverture + tirage), si scannés. */
      supplement: string | null;
    }
  | { type: "invalid"; raw: string };

/** Classe un code scanné : ISBN (livre) ou UPC (fascicule VO). */
export function classifyScannedCode(input: string): ScannedCode {
  let digits = input.replace(/\D/g, "");

  // zxing-cpp rend l'UPC-A sous sa forme EAN-13 (un zéro de tête) : on le
  // retire pour retrouver le code tel qu'imprimé — et tel que GCD l'indexe.
  if (ZXING_UPC_AS_EAN13_LENGTHS.has(digits.length) && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (digits.length < MINIMUM_BARCODE_LENGTH) {
    return { type: "invalid", raw: digits };
  }

  if (BOOKLAND_PREFIXES.test(digits) && digits.length >= EAN13_LENGTH) {
    const ean13 = digits.slice(0, EAN13_LENGTH);
    const isbn10 = isbn13ToIsbn10(ean13);
    // GCD stocke indifféremment des ISBN-10 et des ISBN-13 — et la casse du X
    // final dépend du dump : on cherche toutes les formes (match exact en base).
    const isbnCandidates = [ean13];
    if (isbn10) {
      isbnCandidates.push(isbn10);
      if (isbn10.endsWith("X")) isbnCandidates.push(isbn10.slice(0, -1) + "x");
    }
    return { type: "isbn", raw: digits, ean13, isbnCandidates };
  }

  return {
    type: "upc",
    raw: digits,
    base: digits.slice(0, UPC_BASE_LENGTH),
    supplement: digits.length >= UPC_WITH_SUPPLEMENT_LENGTH ? digits.slice(UPC_BASE_LENGTH, UPC_WITH_SUPPLEMENT_LENGTH) : null,
  };
}

/**
 * LA forme stockée d'un code (#397) : celle du routeur — les chiffres, sans le
 * zéro de tête que zxing-cpp ajoute à un UPC-A (le code tel qu'imprimé). C'est
 * la forme que lisent la bibliothèque au scan (`findBookInLibrary`), le cache
 * de résolutions, GCD et le pool de couvertures : tout ce qui ÉCRIT un code
 * passe par ici, sinon le même livre vit sous deux codes. Un ISBN n'est pas
 * touché (son supplément prix reste, comme avant). IDEMPOTENTE : la forme
 * imprimée (12, 14 ou 17 chiffres) n'a jamais une longueur de zxing — le
 * serveur reçoit souvent un code déjà canonique (le code stocké d'un livre
 * rescanné, celui de GCD, de la boîte de finition).
 */
export const canonicalBarcode = (raw: string): string => classifyScannedCode(raw).raw;

/** Les 3 premiers chiffres du supplément d'un fascicule portent son numéro (§5.1) : « 00511 » → 5. */
const SUPPLEMENT_ISSUE_NUMBER_DIGITS = 3;
export const supplementIssueNumber = (supplement: string): number => Number(supplement.slice(0, SUPPLEMENT_ISSUE_NUMBER_DIGITS));

const BARE_UPC_LENGTHS: ReadonlySet<number> = new Set([UPC_BASE_LENGTH, UPC_BASE_LENGTH + 2]);

/**
 * Un UPC-A SANS son supplément de 5 chiffres (#399) : 12 chiffres, ou 14 avec
 * un supplément de 2 (celui des magazines). Ce code désigne souvent la SÉRIE
 * entière — c'est le supplément qui porte le numéro (§5.1) : 2 719 des
 * 10 262 UPC nus que GCD connaît pointent plusieurs fascicules (mesuré le
 * 28/12/2026). Il n'entre dans le partagé qu'à la condition d'être unique.
 */
export function isBareUpc(code: ScannedCode): boolean {
  return code.type === "upc" && code.supplement === null && BARE_UPC_LENGTHS.has(code.raw.length);
}

/** Le préfixe EAN des ISMN (partitions musicales) : 979-0, jamais un ISBN. */
const ISMN_PREFIX = "9790";

/** La clé d'un EAN-13 : pondération 1-3-1-3…, complément à 10. */
const ean13CheckDigit = (first12: string): string => {
  let sum = 0;
  for (let index = 0; index < 12; index += 1) sum += Number(first12[index]) * (index % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
};

/** La clé d'un ISBN-10 : pondération 10…2, modulo 11 (X = 10). */
const isbn10CheckDigit = (first9: string): string => {
  let sum = 0;
  for (let index = 0; index < 9; index += 1) sum += Number(first9[index]) * (10 - index);
  const remainder = (11 - (sum % 11)) % 11;
  return remainder === 10 ? "X" : String(remainder);
};

/**
 * ISBN-13 → ISBN-10. Seuls les `978…` ont un équivalent (les `979…` n'en ont
 * jamais eu) : on retire le préfixe et on recalcule la clé.
 */
export function isbn13ToIsbn10(ean13: string): string | null {
  if (!ean13.startsWith("978") || ean13.length !== EAN13_LENGTH) return null;
  const core = ean13.slice(3, 12);
  return core + isbn10CheckDigit(core);
}

/**
 * Un ISBN tel qu'une SOURCE l'écrit (« 978-2-35294-794-3 », « 2811215727 »,
 * « 043942089x ») → son EAN-13, ou `null` si ce n'est pas un ISBN valide.
 * La recherche catalogue (#383) en dépend : un résultat sans ISBN fiable ne
 * se tape pas (il n'aurait rien à rendre à la cascade du scan). La CLÉ est
 * vérifiée — les notices anciennes en portent de fausses. Les `9790…` sont des
 * ISMN (partitions musicales), pas des livres : écartés (review #391).
 */
export function normalizeIsbn(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const compact = raw.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(compact) && !compact.startsWith(ISMN_PREFIX)) {
    return ean13CheckDigit(compact.slice(0, 12)) === compact[12] ? compact : null;
  }
  if (/^\d{9}[\dX]$/.test(compact)) {
    if (isbn10CheckDigit(compact.slice(0, 9)) !== compact[9]) return null;
    const first12 = `978${compact.slice(0, 9)}`;
    return first12 + ean13CheckDigit(first12);
  }
  return null;
}

/**
 * Normalise un UPC complet pour Metron — découverte mesurée (specs §5.4) :
 * Metron ne référence que la couverture PRINCIPALE d'une issue. Le supplément
 * encode la couverture en 4ᵉ position (`…123`**`2`**`1` = cover B) : on la
 * remet à `1` pour retrouver l'issue, quelle que soit la variante scannée.
 */
export function normalizeUpcForMetron(code: string): string | null {
  if (code.length < UPC_WITH_SUPPLEMENT_LENGTH) return null;
  const base = code.slice(0, UPC_BASE_LENGTH);
  const supplement = code.slice(UPC_BASE_LENGTH, UPC_WITH_SUPPLEMENT_LENGTH);
  return base + supplement.slice(0, 3) + "1" + supplement.slice(4);
}
