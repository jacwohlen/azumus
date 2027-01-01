import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TrueTypeFont, type PdfFonts } from '../pdf.ts';

const read = (name: string) =>
  new TrueTypeFont(new Uint8Array(readFileSync(resolve('src/lib/fonts', name))));

/** The PDF fonts for unit tests, read from disk instead of fetched */
export const testPdfFonts: PdfFonts = {
  regular: read('LiberationSans-Regular.ttf'),
  bold: read('LiberationSans-Bold.ttf')
};
