/**
 * The fonts of the PDF downloads, fetched on the first download only (about
 * 400 KB each, cached by the browser; a PDF embeds just the glyphs it uses).
 * Liberation Sans, SIL Open Font License 1.1 (`fonts/LICENSE-OFL.txt`).
 */

import regularUrl from './fonts/LiberationSans-Regular.ttf?url';
import boldUrl from './fonts/LiberationSans-Bold.ttf?url';
import { TrueTypeFont, type PdfFonts } from './pdf.ts';

let loading: Promise<PdfFonts> | undefined;

async function load(url: string): Promise<TrueTypeFont> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`PDF font ${url}: HTTP ${res.status}`);
  return new TrueTypeFont(new Uint8Array(await res.arrayBuffer()));
}

export function loadPdfFonts(): Promise<PdfFonts> {
  loading ??= Promise.all([load(regularUrl), load(boldUrl)]).then(([regular, bold]) => ({
    regular,
    bold
  }));
  // A failed load is tried again on the next download
  loading.catch(() => (loading = undefined));
  return loading;
}
