import { describe, expect, it } from 'vitest';
import { buildPdf, glyphs, pdfGlyphString, textWidth, wrapText } from './pdf';
import { TrueTypeFont } from './pdfFont';
import { testPdfFonts } from './test/pdfFonts.ts';

const decode = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const { regular, bold } = testPdfFonts;

describe('pdf', () => {
  it('maps text to glyphs, beyond Latin-1 too; unknown characters as ?', () => {
    const q = regular.glyph(63);
    for (const ch of 'äöüéàç€şćčđžőłŞĆ–„“') expect(glyphs(ch, regular)[0]).not.toBe(q);
    expect(glyphs('柔道', regular)).toEqual([q, q]);
    // Decomposed input (s + combining cedilla) is composed first
    expect(glyphs('s\u0327', regular)).toEqual(glyphs('ş', regular));
    expect(glyphs('a\tb', regular)).toEqual(glyphs('a b', regular));
    expect(pdfGlyphString([1, 0x2a, 0x1f4])).toBe('<0001002A01F4>');
  });

  it('measures and wraps text with Helvetica metrics', () => {
    expect(textWidth('0000', 10, regular)).toBeCloseTo(22.24, 1);
    expect(textWidth('ä', 10, regular)).toBeCloseTo(textWidth('a', 10, regular));
    expect(textWidth('Ayşe', 10, bold)).toBeGreaterThan(textWidth('Aye', 10, bold));
    expect(wrapText('Muster Anna, Beispiel Ben, Zeller Cleo', 60, 9, regular)).toEqual([
      'Muster Anna,',
      'Beispiel Ben,',
      'Zeller Cleo'
    ]);
    expect(wrapText('', 60, 9, regular)).toEqual(['']);
    expect(
      wrapText('x'.repeat(40), 30, 9, regular).every((l) => textWidth(l, 9, regular) <= 30)
    ).toBe(true);
  });

  it('embeds a font subset that keeps the glyph ids', () => {
    const ids = glyphs('Ayşe Petrović', regular);
    const subset = new TrueTypeFont(regular.subset(ids));
    expect(subset.numGlyphs).toBe(regular.numGlyphs);
    for (const g of ids) expect(subset.advance(g)).toBe(regular.advance(g));
    expect(subset.bytes.length).toBeLessThan(regular.bytes.length / 4);
  });

  it('writes names beyond Latin-1 as glyphs with a ToUnicode map', () => {
    const text = decode(
      buildPdf(
        {
          title: 'Einsätze',
          tables: [
            {
              heading: 'Personen',
              columns: [{ label: 'Name', width: 300 }],
              rows: [['Yılmaz Ayşe'], ['Petrović Đorđe']]
            }
          ]
        },
        testPdfFonts
      )
    );
    expect(text).toContain(pdfGlyphString(glyphs('Petrović Đorđe', regular)));
    expect(text).toContain('/Subtype /CIDFontType2');
    expect(text).toContain('/FontFile2');
    const sc = glyphs('ş', regular)[0].toString(16).padStart(4, '0').toUpperCase();
    expect(text).toContain(`<${sc}> <015F>`);
  });

  it('breaks long tables onto pages with a valid cross-reference table', () => {
    const rows = Array.from({ length: 150 }, (_, i) => [`Person ${i}`, String(i)]);
    const bytes = buildPdf(
      {
        title: 'Test',
        pageLabel: (p, n) => `Seite ${p} von ${n}`,
        tables: [
          {
            heading: 'Tabelle',
            columns: [
              { label: 'Name', width: 300 },
              { label: 'Zahl', width: 100, align: 'right' }
            ],
            rows
          }
        ]
      },
      testPdfFonts
    );
    const text = decode(bytes);
    const pages = Number(/\/Count (\d+)/.exec(text)![1]);
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain(pdfGlyphString(glyphs(`Seite ${pages} von ${pages}`, regular)));
    // Every xref entry points at its object
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    const count = Number(/\/Size (\d+)/.exec(text)![1]) - 1;
    expect(count).toBe(12 + 2 * pages);
    const entries = text
      .slice(xref)
      .split('\n')
      .slice(3, 3 + count);
    entries.forEach((e, i) => {
      const offset = Number(e.slice(0, 10));
      expect(text.slice(offset, offset + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`));
    });
    // Stream lengths are exact
    for (const m of text.matchAll(/<< \/Length (\d+)[^\n]*>>\nstream\n/g)) {
      const start = m.index! + m[0].length;
      expect(text.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe('\nendstream');
    }
  });
});
