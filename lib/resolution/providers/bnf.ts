/**
 * Le provider BnF — API SRU du catalogue général, gratuite, sans clé.
 * C'est le dépôt légal : tout ce qui est publié en France y est, par
 * obligation légale (95 % mesuré sur des ISBN réels — specs §5.2).
 * La BnF identifie mais n'illustre pas : jamais de couverture ici.
 *
 * Depuis le lot 0 de l'epic séries (#290, specs §4.17), on lit la notice
 * UNIMARC (`recordSchema=unimarcXchange`) et plus le Dublin Core : le titre
 * DC était le titre d'ÉPISODE (« Ace entre en scène ») et la série se
 * perdait. Mesuré sur 80 ISBN BnF de la base : 7 séries captées en DC, 40 par
 * la seule zone 461. Les zones lues :
 *   - 461 `$t` titre d'ensemble (la série), `$v` numéro de tome, `$0` numéro
 *     de la notice de série — l'identifiant stable qui reliera les comptes ;
 *   - 200 `$a` titre propre, `$e` complément, `$h` numéro de partie, `$i`
 *     titre de partie ;
 *   - 700/701 auteurs (`$a` nom, `$b` prénom), repli 200 `$f` ;
 *   - 214 puis 210 `$c` éditeur ; 215 `$a` pagination ;
 *   - 100 `$a` (données codées) la date de publication, repli 214/210 `$d`
 *     (« DL 2023 ») — l'ANNÉE, rarement mieux (#357).
 * Le 225 (collection) est volontairement IGNORÉ : son `$v` est un numéro de
 * collection pour les romans (« Le livre de poche 34028 »), pas un tome.
 */

import { normalizePartialDate } from "@/lib/books/published-date";
import { normalizeIsbn } from "@/lib/resolution/barcode-router";
import { OUTBOUND_USER_AGENT, PROVIDER_REQUEST_TIMEOUT_MILLISECONDS, HTTP_TOO_MANY_REQUESTS, formatAuthorList, unavailableFromResponse } from "@/lib/resolution/types";
import { parseVolumeNumber } from "@/lib/resolution/volume-number";

const BNF_SRU_ENDPOINT = "https://catalogue.bnf.fr/api/SRU";

export type BnfRecord = {
  title: string | null;
  seriesName: string | null;
  issueNumber: string | null;
  /** Le `$0` de la zone 461 : la notice de série, stable d'un tome à l'autre. */
  bnfSeriesId: string | null;
  authors: string | null;
  publisher: string | null;
  pageCount: number | null;
  /** La date de publication (#357), en ISO partiel — presque toujours l'année seule. */
  publishedDate: string | null;
};

/** Le type de date `j` du 100 $a : « date détaillée », la date 2 porte alors MMJJ. */
const UNIMARC_DETAILED_DATE_TYPE = "j";
/** Les types où la date 1 n'est PAS celle de cette publication (a/b/c/g : périodiques, f/u : incertaine ou inconnue). */
const UNIMARC_UNUSABLE_DATE_TYPES = new Set(["a", "b", "c", "f", "g", "u"]);

/** Les types PÉRIODIQUES (a/b/c/g) : leur 214/210 `$d` porte l'année de DÉBUT de la publication, pas celle du tome. */
const UNIMARC_PERIODICAL_DATE_TYPES = new Set(["a", "b", "c", "g"]);

/**
 * La notice est-elle un périodique ? Alors le repli 214/210 `$d` n'est PAS
 * tenté (review #358) : il réintroduirait l'année de début que le type de
 * date venait d'écarter. Les types f/u (date incertaine ou inconnue) gardent
 * leur repli — mesuré au dry-run du 06/12/2026 : 39 notices de type `u` sur
 * 158 sans date portaient un « DL 2026 » bien réel en 214 `$d`.
 */
const isPeriodicalDateType = (codedData: string | null): boolean =>
  codedData !== null && codedData.length > 8 && UNIMARC_PERIODICAL_DATE_TYPES.has(codedData[8]);

/**
 * La date de publication codée du 100 $a (UNIMARC) : position 8 le type de
 * date, 9-12 la date 1 (l'année), 13-16 la date 2 — un MMJJ pour le type `j`.
 * Mesuré sur les fixtures : `20230302d2023    m  y0frey50      ba` → `2023`.
 */
export function publicationDateFromCodedData(codedData: string | null): string | null {
  if (!codedData || codedData.length < 13) return null;
  const dateType = codedData[8];
  if (UNIMARC_UNUSABLE_DATE_TYPES.has(dateType)) return null;
  const year = codedData.slice(9, 13);
  if (dateType === UNIMARC_DETAILED_DATE_TYPE) {
    const monthDay = codedData.slice(13, 17);
    if (/^\d{4}$/.test(monthDay)) return normalizePartialDate(`${year}-${monthDay.slice(0, 2)}-${monthDay.slice(2)}`);
  }
  return normalizePartialDate(year);
}

const decodeXmlEntities = (text: string): string =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

/** Une zone UNIMARC : ses sous-zones dans l'ordre de la notice (une lettre peut se répéter). */
type DataField = { code: string; value: string }[];

const DATAFIELD_PATTERN = /<(?:mxc:)?datafield tag="(\d{3})"[^>]*>([^]*?)<\/(?:mxc:)?datafield>/g;
const SUBFIELD_PATTERN = /<(?:mxc:)?subfield code="(\w)">([^<]*)<\/(?:mxc:)?subfield>/g;

/** Toutes les zones d'un fragment, groupées par étiquette — à n'appeler que sur UNE notice. */
function readDataFields(xml: string): Map<string, DataField[]> {
  const fields = new Map<string, DataField[]>();
  for (const [, tag, body] of xml.matchAll(DATAFIELD_PATTERN)) {
    const subfields: DataField = [];
    for (const [, code, value] of body.matchAll(SUBFIELD_PATTERN)) {
      const text = decodeXmlEntities(value).trim();
      if (text) subfields.push({ code, value: text });
    }
    fields.set(tag, [...(fields.get(tag) ?? []), subfields]);
  }
  return fields;
}

const subfield = (field: DataField | undefined, code: string): string | null =>
  field?.find((entry) => entry.code === code)?.value ?? null;

/**
 * Le titre d'ensemble tel qu'on l'affiche : coupé au premier « / » (la BnF y
 * colle parfois la mention de responsabilité — « Fables / scénario, Bill
 * Willingham »), espaces réduits. La casse BnF est conservée : le nom
 * canonique est l'affaire du référentiel de séries (lot A).
 */
const cleanSeriesName = (raw: string | null): string | null => {
  if (!raw) return null;
  const cleaned = raw.split(" / ")[0].replace(/\s+/g, " ").trim();
  return cleaned || null;
};

/**
 * Dernier repli quand la notice n'a ni 461 ni 200 `$h` : le titre lui-même
 * porte le tome (« Abaddon T02 », « Père & fils. 4 », « Radiant Tome 3 »).
 * Deux formes seulement, pour ne jamais lire « Fahrenheit 451 » comme le
 * tome 451 de « Fahrenheit ».
 */
const TITLE_WITH_VOLUME_PATTERN = /^(.+?)(?:\.\s*(?:tome\s+)?|\s+(?:tome|t\.?|vol\.?|volume)\s*)0*(\d+)$/i;

const splitTitleAndVolume = (title: string): { seriesName: string; issueNumber: string } | null => {
  const match = TITLE_WITH_VOLUME_PATTERN.exec(title);
  if (!match) return null;
  const seriesName = match[1].trim();
  if (!seriesName || /^\d+$/.test(seriesName)) return null;
  return { seriesName, issueNumber: String(Number(match[2])) };
};

/** « Nom, Prénom » chez la BnF → « Prénom Nom » pour l'affichage. */
const personName = (field: DataField): string | null => {
  const lastName = subfield(field, "a");
  const firstName = subfield(field, "b");
  if (!lastName) return null;
  return firstName ? `${firstName} ${lastName}` : lastName;
};

/** Les notices d'une réponse SRU, une par fragment (le scan en demande une, la recherche vingt). */
const splitRecords = (xml: string): string[] => xml.split(/<(?:mxc:)?record\b/).slice(1);

/**
 * Parse une réponse SRU en UNIMARC (marcxchange) : la PREMIÈRE notice.
 * Exporté pour être testé sur des fixtures réelles sans réseau.
 */
export function parseBnfResponse(xml: string): BnfRecord | null {
  const recordCount = xml.match(/<srw:numberOfRecords>(\d+)</)?.[1];
  if (!recordCount || recordCount === "0") return null;
  const [first] = splitRecords(xml);
  return first === undefined ? null : recordFromFields(readDataFields(first));
}

/** Une notice lue — partagée par le scan (une notice) et la recherche catalogue (#383, plusieurs). */
function recordFromFields(fields: Map<string, DataField[]>): BnfRecord | null {
  const titleField = fields.get("200")?.[0];
  const seriesField = fields.get("461")?.[0];

  const mainTitle = subfield(titleField, "a");
  // Une notice comptée mais sans titre propre n'identifie rien : on descend
  // d'un cran (Google Books) plutôt que de rendre un livre au titre vide
  // (review #294).
  if (!mainTitle) return null;
  const subtitle = subfield(titleField, "e");
  const partNumber = subfield(titleField, "h");
  const partTitle = subfield(titleField, "i");
  const baseTitle = subtitle ? `${mainTitle} : ${subtitle}` : mainTitle;
  const title = partTitle ? `${baseTitle}. ${partTitle}` : baseTitle;

  // La série, du plus sûr au moins sûr : 461 → 200 $h (la série est alors le
  // titre propre) → le titre qui porte lui-même son tome.
  let seriesName = cleanSeriesName(subfield(seriesField, "t"));
  let issueNumber = parseVolumeNumber(subfield(seriesField, "v")) ?? parseVolumeNumber(partNumber);
  if (!seriesName && partNumber && issueNumber) seriesName = cleanSeriesName(mainTitle);
  if (!seriesName) {
    const split = splitTitleAndVolume(mainTitle);
    if (split) ({ seriesName, issueNumber } = split);
  }

  const authorFields = [...(fields.get("700") ?? []), ...(fields.get("701") ?? [])];
  const authorNames = authorFields.map(personName).filter((name): name is string => name !== null);
  const authors = authorNames.length > 0 ? formatAuthorList(authorNames) : subfield(titleField, "f");

  const publisher = subfield(fields.get("214")?.[0], "c") ?? subfield(fields.get("210")?.[0], "c");
  const pageMatch = subfield(fields.get("215")?.[0], "a")?.match(/(\d+)\]?\s*p\./) ?? null;
  const codedData = subfield(fields.get("100")?.[0], "a");
  const publishedDate = isPeriodicalDateType(codedData)
    ? null
    : (publicationDateFromCodedData(codedData) ??
      normalizePartialDate(subfield(fields.get("214")?.[0], "d") ?? subfield(fields.get("210")?.[0], "d")));

  return {
    title,
    seriesName,
    issueNumber: seriesName ? issueNumber : null,
    bnfSeriesId: seriesName ? subfield(seriesField, "0") : null,
    authors,
    publisher,
    pageCount: pageMatch ? Number(pageMatch[1]) : null,
    publishedDate,
  };
}

/** Une notice trouvée par la recherche catalogue (#383) : ce qu'en lit le scan, plus son ISBN. */
export type BnfSearchBook = BnfRecord & { isbn: string };

/**
 * L'ISBN d'une notice : 010 `$a` (« 978-2-35294-794-3 », parfois répété —
 * broché, relié), repli sur l'EAN du 073 `$a`. Le premier VALIDE l'emporte ;
 * une notice sans ISBN fiable n'existe pas pour la recherche (elle n'aurait
 * rien à rendre à la cascade du scan).
 */
function isbnFromFields(fields: Map<string, DataField[]>): string | null {
  for (const tag of ["010", "073"]) {
    for (const field of fields.get(tag) ?? []) {
      const isbn = normalizeIsbn(subfield(field, "a"));
      if (isbn) return isbn;
    }
  }
  return null;
}

/**
 * Parse une page de la recherche par titre (#383) : les notices dans l'ordre
 * de la BnF — qui n'est PAS un ordre de pertinence (mesuré : ordre de
 * catalogage) ; le classement est l'affaire de la recherche catalogue. Sans
 * ISBN valide, une notice est écartée (les imprimés anciens, l'essentiel du
 * bruit mesuré sur « seul sur mars »).
 */
export function parseBnfBookSearch(xml: string): BnfSearchBook[] {
  const books: BnfSearchBook[] = [];
  for (const record of splitRecords(xml)) {
    const fields = readDataFields(record);
    const isbn = isbnFromFields(fields);
    const book = isbn ? recordFromFields(fields) : null;
    if (isbn && book) books.push({ ...book, isbn });
  }
  return books;
}

/** Une notice de tome dans une page de recherche, rattachée à sa notice de série (461 $0). */
export type BnfSearchVolume = { seriesId: string; volumeNumber: string | null; publisher: string | null };

export type BnfSearchPage = { numberOfRecords: number; volumes: BnfSearchVolume[] };

/** Le plancher d'une édition : le plus grand tome déposé, l'éditeur de sa notice, le nombre de notices vues. */
export type BnfSeriesFloor = { knownMax: number; label: string | null; noticeCount: number };

/** La taille de page maximale du SRU BnF. */
export const BNF_SEARCH_PAGE_SIZE = 100;

/**
 * Parse UNE page de recherche (plusieurs notices) : ne garde que les tomes qui
 * pointent une notice de série. Exporté pour être testé sur une page réelle.
 */
export function parseBnfSearchPage(xml: string): BnfSearchPage {
  const numberOfRecords = Number(xml.match(/<srw:numberOfRecords>(\d+)</)?.[1] ?? 0);
  const volumes: BnfSearchVolume[] = [];
  for (const record of splitRecords(xml)) {
    const fields = readDataFields(record);
    const seriesField = fields.get("461")?.[0];
    const seriesId = subfield(seriesField, "0");
    if (!seriesId) continue;
    volumes.push({
      seriesId,
      volumeNumber: parseVolumeNumber(subfield(seriesField, "v")) ?? parseVolumeNumber(subfield(fields.get("200")?.[0], "h")),
      publisher: subfield(fields.get("214")?.[0], "c") ?? subfield(fields.get("210")?.[0], "c"),
    });
  }
  return { numberOfRecords, volumes };
}

/** Le plancher par édition à partir des tomes collectés — pur : le plus grand numéro, pas le compte (bruité par les rééditions). */
export function floorsBySeriesId(volumes: readonly BnfSearchVolume[], seriesIds: readonly string[]): Map<string, BnfSeriesFloor> {
  const wanted = new Set(seriesIds);
  const floors = new Map<string, BnfSeriesFloor>();
  for (const volume of volumes) {
    if (!wanted.has(volume.seriesId)) continue;
    const current = floors.get(volume.seriesId) ?? { knownMax: 0, label: null, noticeCount: 0 };
    const number = volume.volumeNumber === null ? 0 : Number(volume.volumeNumber);
    floors.set(volume.seriesId, {
      knownMax: Math.max(current.knownMax, number),
      label: current.label ?? volume.publisher,
      noticeCount: current.noticeCount + 1,
    });
  }
  for (const [seriesId, floor] of floors) if (floor.knownMax < 1) floors.delete(seriesId);
  return floors;
}

/**
 * Un terme CQL entre guillemets : `"` le fermerait, `\` y échappe, `*`, `?`
 * et `^` y sont des jokers et des ancres (CQL 1.2). Ils tombent tous —
 * depuis la recherche catalogue (#383), le terme vient d'une frappe.
 */
const cqlTerm = (text: string): string => text.replace(/["\\*?^]/g, " ").replace(/\s+/g, " ").trim();

/** Les notices demandées par recherche catalogue : mesuré 1,2-2,6 s pour 10-20 (#383). */
export const BNF_CATALOG_SEARCH_RECORDS = 20;

export type BnfProvider = ReturnType<typeof createBnfProvider>;

export function createBnfProvider(fetchImplementation: typeof fetch = fetch) {
  return {
    /**
     * La recherche catalogue par TITRE (#383) : tous les mots dans le titre,
     * imprimés seulement (`bib.doctype any "a"`). L'auteur n'est pas tenté —
     * mesuré : la recherche par auteur de la BnF ne rend rien d'utile ;
     * OpenLibrary couvre ce côté-là. `[]` = rien (terme vidé compris).
     */
    async searchBooksByTitle(title: string): Promise<BnfSearchBook[]> {
      const term = cqlTerm(title);
      if (!term) return [];
      const query = encodeURIComponent(`bib.title all "${term}" and bib.doctype any "a"`);
      const url = `${BNF_SRU_ENDPOINT}?version=1.2&operation=searchRetrieve&query=${query}&recordSchema=unimarcXchange&maximumRecords=${BNF_CATALOG_SEARCH_RECORDS}`;
      const response = await fetchImplementation(url, {
        headers: { "User-Agent": OUTBOUND_USER_AGENT },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) throw unavailableFromResponse("BnF", response);
      if (!response.ok) throw new Error(`BnF SRU (catalogue) : HTTP ${response.status}`);
      return parseBnfBookSearch(await response.text());
    },

    /** Identifie un ISBN au dépôt légal. `null` = introuvable (on descend d'un cran). */
    async resolveIsbn(isbn: string): Promise<BnfRecord | null> {
      const query = encodeURIComponent(`bib.isbn any "${isbn}"`);
      const url = `${BNF_SRU_ENDPOINT}?version=1.2&operation=searchRetrieve&query=${query}&recordSchema=unimarcXchange&maximumRecords=1`;
      const response = await fetchImplementation(url, {
        headers: { "User-Agent": OUTBOUND_USER_AGENT },
        signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MILLISECONDS),
      });
      // Panne ≠ absence (#175) ; un 429 typé se rattrape en attendant dans un script (#361).
      if (response.status === HTTP_TOO_MANY_REQUESTS || response.status >= 500) throw unavailableFromResponse("BnF", response);
      if (!response.ok) throw new Error(`BnF SRU : HTTP ${response.status}`);
      return parseBnfResponse(await response.text());
    },

    /**
     * Le plancher VF par édition (#299) : une recherche titre (+ auteur),
     * paginée, regroupée par notice de série — seules les éditions demandées
     * (`seriesIds`) comptent. Lent (One Piece : 3 pages, ~20 s) : réservé au
     * job de nuit, jamais au scan ni à la fiche. `maxPages` borne la collecte,
     * `timeoutMs` chaque page.
     */
    async searchSeriesFloors(params: {
      title: string;
      author: string | null;
      seriesIds: readonly string[];
      maxPages: number;
      timeoutMs: number;
    }): Promise<Map<string, BnfSeriesFloor>> {
      const clauses = [`bib.title all "${cqlTerm(params.title)}"`];
      if (params.author) clauses.push(`bib.author all "${cqlTerm(params.author)}"`);
      const query = encodeURIComponent(clauses.join(" and "));
      const volumes: BnfSearchVolume[] = [];
      for (let page = 0; page < params.maxPages; page += 1) {
        const startRecord = page * BNF_SEARCH_PAGE_SIZE + 1;
        const url = `${BNF_SRU_ENDPOINT}?version=1.2&operation=searchRetrieve&query=${query}&recordSchema=unimarcXchange&maximumRecords=${BNF_SEARCH_PAGE_SIZE}&startRecord=${startRecord}`;
        const response = await fetchImplementation(url, {
          headers: { "User-Agent": OUTBOUND_USER_AGENT },
          signal: AbortSignal.timeout(params.timeoutMs),
        });
        if (!response.ok) throw new Error(`BnF SRU (recherche) : HTTP ${response.status}`);
        const parsed = parseBnfSearchPage(await response.text());
        volumes.push(...parsed.volumes);
        if (startRecord + BNF_SEARCH_PAGE_SIZE > parsed.numberOfRecords) break;
      }
      return floorsBySeriesId(volumes, params.seriesIds);
    },
  };
}
