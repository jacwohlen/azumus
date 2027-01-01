/**
 * Just enough TrueType for the PDF writer (`pdf.ts`): a font's character map
 * and advance widths, and a subset that keeps only the glyphs a document
 * uses. Glyph ids stay the same (unused glyphs become empty), so the PDF can
 * address glyphs directly (CIDToGIDMap /Identity).
 */

interface TableRecord {
  offset: number;
  length: number;
}

/** Tables a TrueType font embedded in a PDF needs (ISO 32000-1, 9.9), and cmap and OS/2 for readers that rebuild the font */
const KEEP = [
  'cvt ',
  'fpgm',
  'glyf',
  'head',
  'hhea',
  'hmtx',
  'loca',
  'maxp',
  'prep',
  'cmap',
  'OS/2'
];

export class TrueTypeFont {
  readonly unitsPerEm: number;
  readonly numGlyphs: number;
  /** Font box, ascent and descent in 1/1000 em */
  readonly bbox: [number, number, number, number];
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  private readonly data: DataView;
  private readonly tables = new Map<string, TableRecord>();
  private readonly cmap = new Map<number, number>();
  private readonly advances: number[] = [];
  private readonly loca: number[] = [];

  constructor(readonly bytes: Uint8Array) {
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.data = d;
    const numTables = d.getUint16(4);
    for (let i = 0; i < numTables; i++) {
      const at = 12 + 16 * i;
      const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
      this.tables.set(tag, { offset: d.getUint32(at + 8), length: d.getUint32(at + 12) });
    }
    const head = this.table('head').offset;
    const hhea = this.table('hhea').offset;
    this.unitsPerEm = d.getUint16(head + 18);
    this.numGlyphs = d.getUint16(this.table('maxp').offset + 4);
    const em = (v: number) => Math.round((v * 1000) / this.unitsPerEm);
    this.bbox = [
      em(d.getInt16(head + 36)),
      em(d.getInt16(head + 38)),
      em(d.getInt16(head + 40)),
      em(d.getInt16(head + 42))
    ];
    this.ascent = em(d.getInt16(hhea + 4));
    this.descent = em(d.getInt16(hhea + 6));
    const os2 = this.tables.get('OS/2');
    this.capHeight =
      os2 && d.getUint16(os2.offset) >= 2 ? em(d.getInt16(os2.offset + 88)) : this.ascent;

    // Advance widths: the last one repeats for the remaining glyphs
    const hmtx = this.table('hmtx').offset;
    const metrics = d.getUint16(hhea + 34);
    for (let g = 0; g < this.numGlyphs; g++) {
      this.advances.push(d.getUint16(hmtx + 4 * Math.min(g, metrics - 1)));
    }

    const loca = this.table('loca').offset;
    const long = d.getInt16(head + 50) === 1;
    for (let g = 0; g <= this.numGlyphs; g++) {
      this.loca.push(long ? d.getUint32(loca + 4 * g) : 2 * d.getUint16(loca + 2 * g));
    }

    this.readCmap();
  }

  private table(tag: string): TableRecord {
    const t = this.tables.get(tag);
    if (!t) throw new Error(`TrueType font without a ${tag} table`);
    return t;
  }

  /** The Unicode subtable: format 12 (3,10) if there is one, else format 4 (3,1 or 0,x) */
  private readCmap() {
    const d = this.data;
    const cmap = this.table('cmap').offset;
    const count = d.getUint16(cmap + 2);
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < count; i++) {
      const platform = d.getUint16(cmap + 4 + 8 * i);
      const encoding = d.getUint16(cmap + 6 + 8 * i);
      const offset = cmap + d.getUint32(cmap + 8 + 8 * i);
      const format = d.getUint16(offset);
      const score =
        format === 12 && (platform === 3 || platform === 0)
          ? 3
          : format === 4 && ((platform === 3 && encoding === 1) || platform === 0)
            ? 2
            : 0;
      if (score > bestScore) {
        best = offset;
        bestScore = score;
      }
    }
    if (best < 0) throw new Error('TrueType font without a Unicode character map');

    if (d.getUint16(best) === 12) {
      const groups = d.getUint32(best + 12);
      for (let i = 0; i < groups; i++) {
        const at = best + 16 + 12 * i;
        const start = d.getUint32(at);
        const end = d.getUint32(at + 4);
        const glyph = d.getUint32(at + 8);
        for (let c = start; c <= end; c++) this.cmap.set(c, glyph + c - start);
      }
      return;
    }

    const segments = d.getUint16(best + 6) / 2;
    const ends = best + 14;
    const starts = ends + 2 * segments + 2;
    const deltas = starts + 2 * segments;
    const ranges = deltas + 2 * segments;
    for (let i = 0; i < segments; i++) {
      const end = d.getUint16(ends + 2 * i);
      const start = d.getUint16(starts + 2 * i);
      const delta = d.getInt16(deltas + 2 * i);
      const rangeAt = ranges + 2 * i;
      const range = d.getUint16(rangeAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let glyph: number;
        if (range === 0) glyph = (c + delta) & 0xffff;
        else {
          glyph = d.getUint16(rangeAt + range + 2 * (c - start));
          if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
        }
        if (glyph !== 0) this.cmap.set(c, glyph);
      }
    }
  }

  /** The glyph of a code point, 0 (.notdef) when the font has none */
  glyph(codePoint: number): number {
    return this.cmap.get(codePoint) ?? 0;
  }

  /** Advance width of a glyph in 1/1000 em */
  advance(glyph: number): number {
    return (this.advances[glyph] * 1000) / this.unitsPerEm;
  }

  /** The glyphs a composite glyph is built from */
  private components(glyph: number): number[] {
    const start = this.loca[glyph];
    if (this.loca[glyph + 1] === start) return [];
    const d = this.data;
    let at = this.table('glyf').offset + start;
    if (d.getInt16(at) >= 0) return [];
    at += 10;
    const out: number[] = [];
    for (;;) {
      const flags = d.getUint16(at);
      out.push(d.getUint16(at + 2));
      at += 4 + (flags & 0x1 ? 4 : 2);
      if (flags & 0x8) at += 2;
      else if (flags & 0x40) at += 4;
      else if (flags & 0x80) at += 8;
      if (!(flags & 0x20)) return out;
    }
  }

  /** A font file with only these glyphs (and .notdef and their components) */
  subset(glyphs: Iterable<number>): Uint8Array {
    const keep = new Set<number>([0]);
    const todo = [...glyphs];
    while (todo.length) {
      const g = todo.pop()!;
      if (g >= this.numGlyphs || keep.has(g)) continue;
      keep.add(g);
      todo.push(...this.components(g));
    }

    const glyf = this.table('glyf').offset;
    const loca: number[] = [];
    const parts: Uint8Array[] = [];
    let size = 0;
    for (let g = 0; g < this.numGlyphs; g++) {
      loca.push(size);
      const len = this.loca[g + 1] - this.loca[g];
      if (!keep.has(g) || len === 0) continue;
      const padded = (len + 3) & ~3;
      const part = new Uint8Array(padded);
      part.set(this.bytes.subarray(glyf + this.loca[g], glyf + this.loca[g] + len));
      parts.push(part);
      size += padded;
    }
    loca.push(size);

    const newGlyf = concat(parts);
    const newLoca = new Uint8Array(4 * loca.length);
    const locaView = new DataView(newLoca.buffer);
    loca.forEach((v, i) => locaView.setUint32(4 * i, v));
    const head = this.copy('head');
    const headView = new DataView(head.buffer);
    headView.setUint32(8, 0); // checkSumAdjustment, not checked by PDF readers
    headView.setInt16(50, 1); // long loca offsets

    const out = new Map<string, Uint8Array>();
    for (const tag of KEEP) {
      if (tag === 'glyf') out.set(tag, newGlyf);
      else if (tag === 'loca') out.set(tag, newLoca);
      else if (tag === 'head') out.set(tag, head);
      else if (this.tables.has(tag)) out.set(tag, this.copy(tag));
    }
    return writeFont(out);
  }

  private copy(tag: string): Uint8Array {
    const t = this.table(tag);
    return this.bytes.slice(t.offset, t.offset + t.length);
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function checksum(bytes: Uint8Array): number {
  const padded = new Uint8Array((bytes.length + 3) & ~3);
  padded.set(bytes);
  const view = new DataView(padded.buffer);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}

/** A TrueType file from its tables (tags in ascending order, 4-byte aligned) */
function writeFont(tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  const entrySelector = Math.floor(Math.log2(n));
  const searchRange = 16 * 2 ** entrySelector;
  const header = new Uint8Array(12 + 16 * n);
  const h = new DataView(header.buffer);
  h.setUint32(0, 0x00010000);
  h.setUint16(4, n);
  h.setUint16(6, searchRange);
  h.setUint16(8, entrySelector);
  h.setUint16(10, 16 * n - searchRange);
  const parts: Uint8Array[] = [header];
  let offset = header.length;
  tags.forEach((tag, i) => {
    const data = tables.get(tag)!;
    const at = 12 + 16 * i;
    for (let j = 0; j < 4; j++) h.setUint8(at + j, tag.charCodeAt(j));
    h.setUint32(at + 4, checksum(data));
    h.setUint32(at + 8, offset);
    h.setUint32(at + 12, data.length);
    const padded = new Uint8Array((data.length + 3) & ~3);
    padded.set(data);
    parts.push(padded);
    offset += padded.length;
  });
  return concat(parts);
}
