import { brotliDecompressSync } from "node:zlib";

/**
 * Les caractères qu'une police WOFF2 sait dessiner — lecture de sa table
 * `cmap` (formats 4 et 12). Outil de TEST seulement (review #418) : il prouve
 * que les polices auto-hébergées des cartes (§4.15) couvrent tout ce que le
 * moteur leur envoie. Spécification : W3C WOFF2 §5 (répertoire des tables,
 * flux Brotli unique) et OpenType « cmap ».
 */

// Les tags connus de WOFF2 (§5.1), dans l'ordre de leur index sur 6 bits.
const KNOWN_TAGS = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"];
const ARBITRARY_TAG = 63;
const HEADER_SIZE = 48;

function readBase128(buffer: Buffer, cursor: { offset: number }): number {
  let value = 0;
  for (let index = 0; index < 5; index++) {
    const byte = buffer[cursor.offset++];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value >>> 0;
  }
  throw new Error("WOFF2 : entier UIntBase128 invalide");
}

function cmapTable(font: Buffer): Buffer {
  const tableCount = font.readUInt16BE(12);
  const compressedSize = font.readUInt32BE(20);
  const cursor = { offset: HEADER_SIZE };
  const tables: { tag: string; length: number }[] = [];
  for (let index = 0; index < tableCount; index++) {
    const flags = font[cursor.offset++];
    let tag = KNOWN_TAGS[flags & 0x3f];
    if ((flags & 0x3f) === ARBITRARY_TAG) {
      tag = font.toString("latin1", cursor.offset, cursor.offset + 4);
      cursor.offset += 4;
    }
    const transformVersion = (flags >> 6) & 3;
    let length = readBase128(font, cursor);
    // glyf/loca sont transformés sauf en version 3 ; les autres, sauf en version 0.
    const isTransformed = tag === "glyf" || tag === "loca" ? transformVersion !== 3 : transformVersion !== 0;
    if (isTransformed) length = readBase128(font, cursor);
    tables.push({ tag, length });
  }
  const data = brotliDecompressSync(font.subarray(cursor.offset, cursor.offset + compressedSize));
  let offset = 0;
  for (const table of tables) {
    if (table.tag === "cmap") return data.subarray(offset, offset + table.length);
    offset += table.length;
  }
  throw new Error("WOFF2 : pas de table cmap");
}

/** Les points de code de `wanted` que la police associe à un vrai glyphe (≠ 0). */
export function coveredCodePoints(font: Buffer, wanted: readonly number[]): Set<number> {
  const cmap = cmapTable(font);
  const found = new Set<number>();
  const subtableCount = cmap.readUInt16BE(2);
  for (let index = 0; index < subtableCount; index++) {
    const subtable = cmap.readUInt32BE(4 + index * 8 + 4);
    const format = cmap.readUInt16BE(subtable);
    if (format === 4) {
      const segmentsTimesTwo = cmap.readUInt16BE(subtable + 6);
      const ends = subtable + 14;
      const starts = ends + segmentsTimesTwo + 2;
      const deltas = starts + segmentsTimesTwo;
      const rangeOffsets = deltas + segmentsTimesTwo;
      for (let segment = 0; segment < segmentsTimesTwo / 2; segment++) {
        const end = cmap.readUInt16BE(ends + segment * 2);
        const start = cmap.readUInt16BE(starts + segment * 2);
        const delta = cmap.readInt16BE(deltas + segment * 2);
        const rangeOffset = cmap.readUInt16BE(rangeOffsets + segment * 2);
        for (const codePoint of wanted) {
          if (codePoint < start || codePoint > end) continue;
          let glyph = (codePoint + delta) & 0xffff;
          if (rangeOffset !== 0) {
            const stored = cmap.readUInt16BE(rangeOffsets + segment * 2 + rangeOffset + (codePoint - start) * 2);
            glyph = stored === 0 ? 0 : (stored + delta) & 0xffff;
          }
          if (glyph !== 0) found.add(codePoint);
        }
      }
    } else if (format === 12) {
      const groupCount = cmap.readUInt32BE(subtable + 12);
      for (let group = 0; group < groupCount; group++) {
        const base = subtable + 16 + group * 12;
        const start = cmap.readUInt32BE(base);
        const end = cmap.readUInt32BE(base + 4);
        const startGlyph = cmap.readUInt32BE(base + 8);
        for (const codePoint of wanted) {
          if (codePoint >= start && codePoint <= end && startGlyph + (codePoint - start) !== 0) found.add(codePoint);
        }
      }
    }
  }
  return found;
}
