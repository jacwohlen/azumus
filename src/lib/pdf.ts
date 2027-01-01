/**
 * A small PDF writer for table reports, without a library: A4 portrait,
 * Liberation Sans regular and bold (metric-compatible with Helvetica),
 * embedded as subsets with only the glyphs a document uses, so every
 * character the font has prints, beyond Latin-1 too (ş, ć, ő, ł);
 * characters the font lacks become "?". Tables with a heading row repeated
 * on every page, wrapped cells and page numbers. Text is only ever drawn as
 * text, never interpreted.
 */

import { TrueTypeFont } from './pdfFont.ts';

export { TrueTypeFont };

/** The two fonts of a document, see `loadPdfFonts()` in `pdfFonts.ts` */
export interface PdfFonts {
  regular: TrueTypeFont;
  bold: TrueTypeFont;
}

export interface PdfColumn {
  label: string;
  /** Width in points; the columns of a table add up to at most 515 */
  width: number;
  align?: 'left' | 'right';
}

export interface PdfTable {
  heading: string;
  /** A line of explanation under the heading */
  note?: string;
  columns: PdfColumn[];
  rows: string[][];
  /** A bold last row (totals) */
  footer?: string[];
}

export interface PdfDocument {
  title: string;
  subtitle?: string;
  /** Small text at the bottom left of every page */
  footer?: string;
  /** "Seite 1 von 3", at the bottom right */
  pageLabel?: (page: number, pages: number) => string;
  tables: PdfTable[];
}

export const PDF_MIME = 'application/pdf';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const FONT = 9;
const LINE = 11;
const PAD = 3;

/** The glyphs of a text; characters the font lacks as "?" */
export function glyphs(text: string, font: TrueTypeFont): number[] {
  const out: number[] = [];
  const fallback = font.glyph(63);
  for (const ch of text.normalize('NFC').replace(/[\r\n\t]+/g, ' ')) {
    out.push(font.glyph(ch.codePointAt(0)!) || fallback);
  }
  return out;
}

/** Width of a text in points */
export function textWidth(text: string, size: number, font: TrueTypeFont): number {
  let w = 0;
  for (const g of glyphs(text, font)) w += font.advance(g);
  return (w * size) / 1000;
}

/** A PDF hex string of glyph ids (Identity-H: two bytes per glyph) */
export function pdfGlyphString(ids: number[]): string {
  return '<' + ids.map((g) => g.toString(16).padStart(4, '0').toUpperCase()).join('') + '>';
}

/** Lines of at most `width` points; a word too long on its own is cut */
export function wrapText(text: string, width: number, size: number, font: TrueTypeFont): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, font) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    let rest = [...word];
    while (textWidth(rest.join(''), size, font) > width && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && textWidth(rest.slice(0, cut).join(''), size, font) > width) cut--;
      lines.push(rest.slice(0, cut).join(''));
      rest = rest.slice(cut);
    }
    line = rest.join('');
  }
  if (line || lines.length === 0) lines.push(line);
  return lines;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();

class PageWriter {
  pages: string[][] = [];
  y = 0;
  /** Glyphs used per font, for the subsets */
  used = { regular: new Set<number>(), bold: new Set<number>() };

  constructor(readonly fonts: PdfFonts) {}

  font(bold: boolean): TrueTypeFont {
    return bold ? this.fonts.bold : this.fonts.regular;
  }

  width(text: string, size: number, bold = false): number {
    return textWidth(text, size, this.font(bold));
  }

  wrap(text: string, width: number, size: number, bold = false): string[] {
    return wrapText(text, width, size, this.font(bold));
  }

  /** The page drawn on */
  page = -1;

  get ops() {
    return this.pages[this.page];
  }

  newPage() {
    this.page = this.pages.push([]) - 1;
    this.y = PAGE_H - MARGIN;
  }

  text(x: number, y: number, text: string, size: number, bold = false, gray = false) {
    if (!text) return;
    const ids = glyphs(text, this.font(bold));
    const used = bold ? this.used.bold : this.used.regular;
    for (const g of ids) used.add(g);
    const color = gray ? '0.4 g ' : '0 g ';
    this.ops.push(
      `BT ${color}/${bold ? 'F2' : 'F1'} ${size} Tf ${num(x)} ${num(y)} Td ${pdfGlyphString(ids)} Tj ET`
    );
  }

  rule(y: number, width = CONTENT_W, gray = 0.75) {
    this.ops.push(
      `${gray} G 0.5 w ${num(MARGIN)} ${num(y)} m ${num(MARGIN + width)} ${num(y)} l S`
    );
  }

  fill(y: number, height: number, width = CONTENT_W) {
    this.ops.push(`0.93 g ${num(MARGIN)} ${num(y)} ${num(width)} ${num(height)} re f 0 g`);
  }
}

const BOTTOM = MARGIN + 24;

function cellLines(w: PageWriter, table: PdfTable, row: string[], bold: boolean): string[][] {
  return table.columns.map((c, i) => w.wrap(row[i] ?? '', c.width - 2 * PAD, FONT, bold));
}

function drawRow(w: PageWriter, table: PdfTable, lines: string[][], bold: boolean, shaded = false) {
  const height = Math.max(...lines.map((l) => l.length)) * LINE + 2 * PAD;
  const width = table.columns.reduce((n, c) => n + c.width, 0);
  if (shaded) w.fill(w.y - height, height, width);
  let x = MARGIN;
  table.columns.forEach((c, i) => {
    lines[i].forEach((line, j) => {
      const baseline = w.y - PAD - (j + 1) * LINE + 2.5;
      const tx = c.align === 'right' ? x + c.width - PAD - w.width(line, FONT, bold) : x + PAD;
      w.text(tx, baseline, line, FONT, bold);
    });
    x += c.width;
  });
  w.y -= height;
  w.rule(w.y, width);
}

function rowHeight(lines: string[][]): number {
  return Math.max(...lines.map((l) => l.length)) * LINE + 2 * PAD;
}

function drawTable(w: PageWriter, table: PdfTable) {
  const header = cellLines(
    w,
    table,
    table.columns.map((c) => c.label),
    true
  );
  const headerH = rowHeight(header);
  const noteLines = table.note ? w.wrap(table.note, CONTENT_W, FONT) : [];
  const firstRow = table.rows[0] ? rowHeight(cellLines(w, table, table.rows[0], false)) : 0;

  // Heading, note, header and the first row stay together
  if (w.y - (22 + noteLines.length * LINE + headerH + firstRow) < BOTTOM) w.newPage();
  w.y -= 14;
  w.text(MARGIN, w.y, table.heading, 12, true);
  w.y -= 8;
  for (const line of noteLines) {
    w.y -= LINE;
    w.text(MARGIN, w.y + 2, line, FONT, false, true);
  }
  if (noteLines.length) w.y -= 4;
  drawRow(w, table, header, true, true);

  const rows: [string[], boolean][] = table.rows.map((r) => [r, false]);
  if (table.footer) rows.push([table.footer, true]);
  for (const [row, bold] of rows) {
    const lines = cellLines(w, table, row, bold);
    if (w.y - rowHeight(lines) < BOTTOM) {
      w.newPage();
      drawRow(w, table, header, true, true);
    }
    drawRow(w, table, lines, bold);
  }
  w.y -= 10;
}

/** The PDF objects of an embedded font subset: Type0 font, CIDFont, descriptor, file, ToUnicode */
function fontObjects(font: TrueTypeFont, used: Set<number>, name: string, first: number): string[] {
  const ids = [...used].sort((a, b) => a - b);
  const widths = ids.map((g) => `${g} [${Math.round(font.advance(g))}]`).join(' ');
  const file = font.subset(ids);
  // One character per byte, see the end of buildPdf()
  let binary = '';
  for (let i = 0; i < file.length; i += 8192) {
    binary += String.fromCharCode(...file.subarray(i, i + 8192));
  }

  // Which text each glyph stands for, so the PDF can be searched and copied
  const unicode = new Map<number, string>();
  for (let cp = 32; cp < 0x2500; cp++) {
    const g = font.glyph(cp);
    if (used.has(g) && !unicode.has(g)) unicode.set(g, String.fromCodePoint(cp));
  }
  const utf16 = (text: string) =>
    [...text]
      .flatMap((c) => {
        const cp = c.codePointAt(0)!;
        if (cp < 0x10000) return [cp];
        const v = cp - 0x10000;
        return [0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)];
      })
      .map((u) => u.toString(16).padStart(4, '0').toUpperCase())
      .join('');
  const pairs = [...unicode].map(([g, text]) => `${pdfGlyphString([g])} <${utf16(text)}>`);
  const blocks: string[] = [];
  for (let i = 0; i < pairs.length; i += 100) {
    const chunk = pairs.slice(i, i + 100);
    blocks.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`);
  }
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMapResource defineresource pop',
    'end',
    'end'
  ].join('\n');

  const [cid, descriptor, fontFile, toUnicode] = [first + 1, first + 2, first + 3, first + 4];
  return [
    `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
      `/DescendantFonts [${cid} 0 R] /ToUnicode ${toUnicode} 0 R >>`,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ' +
      `/FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity ` +
      `/DW ${Math.round(font.advance(0))} /W [${widths}] >>`,
    `<< /Type /FontDescriptor /FontName /${name} /Flags 32 ` +
      `/FontBBox [${font.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${font.ascent} ` +
      `/Descent ${font.descent} /CapHeight ${font.capHeight} /StemV 80 /FontFile2 ${fontFile} 0 R >>`,
    `<< /Length ${file.length} /Length1 ${file.length} >>\nstream\n${binary}\nendstream`,
    `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`
  ];
}

/** The finished PDF file */
export function buildPdf(doc: PdfDocument, fonts: PdfFonts): Uint8Array<ArrayBuffer> {
  const w = new PageWriter(fonts);
  w.newPage();
  w.y -= 14;
  w.text(MARGIN, w.y, doc.title, 16, true);
  if (doc.subtitle) {
    w.y -= 16;
    w.text(MARGIN, w.y, doc.subtitle, 10);
  }
  w.y -= 6;
  for (const table of doc.tables) drawTable(w, table);

  const pages = w.pages.length;
  // Footer and page numbers, once the number of pages is known
  for (let i = 0; i < pages; i++) {
    w.page = i;
    const y = MARGIN - 4;
    if (doc.footer) w.text(MARGIN, y, doc.footer, 8, false, true);
    if (doc.pageLabel) {
      const label = doc.pageLabel(i + 1, pages);
      w.text(PAGE_W - MARGIN - w.width(label, 8), y, label, 8, false, true);
    }
  }

  // Objects: 1 catalog, 2 pages, 3-7 regular font, 8-12 bold font, then page and content pairs
  const FIRST_PAGE = 13;
  const objects: string[] = [];
  const kids = w.pages.map((_, i) => `${FIRST_PAGE + 2 * i} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  objects.push(...fontObjects(fonts.regular, w.used.regular, 'AZUMAA+LiberationSans', 3));
  objects.push(...fontObjects(fonts.bold, w.used.bold, 'AZUMAB+LiberationSans-Bold', 8));
  w.pages.forEach((ops, i) => {
    const content = ops.join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 8 0 R >> >> /Contents ${FIRST_PAGE + 1 + 2 * i} 0 R >>`
    );
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  // Every character is one byte (ASCII, the font files as characters 0-255),
  // so string offsets are byte offsets
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
  return bytes;
}
