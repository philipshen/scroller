/** A PDF's text as a reader article (born-digital PDFs; scans have no text). */
import { definePDFJSModule, extractTextItems, getDocumentProxy, getMeta } from 'unpdf';
import * as PDFJS from 'unpdf/pdfjs';
import type { ABlock, ArticleResult } from '../lib/articleTypes.ts';
import { countWords, MIN_WORDS } from '../lib/blocks.ts';
import { pdfToBlocks } from '../lib/pdfLayout.ts';

// unpdf loads pdf.js lazily by default; the engine is one script, so bundle
// pdf.js into it instead.
definePDFJSModule(() => Promise.resolve(PDFJS));

export const MAX_PDF_BYTES = 12 * 1024 * 1024;
const MAX_PAGES = 60;

const plain = (b: ABlock) => (b.t === 'pre' || b.t === 'img' || b.t === 'hr' ? '' : b.spans.map((s) => s.text).join(''));

/** A PDF title is often a file name or "Microsoft Word - draft3.docx". */
function goodTitle(t: string | undefined): string | null {
  const s = t?.trim();
  // Long "titles" are notices (licenses, copyright), not titles.
  if (!s || s.length < 4 || s.length > 160 || /^untitled|\.(docx?|pdf|tex|indd)$|^microsoft word|^slide \d/i.test(s)) return null;
  return s;
}

export async function pdfToArticle(bytes: Uint8Array, url: string): Promise<ArticleResult | null> {
  const doc = await getDocumentProxy(bytes);
  try {
    const n = Math.min(doc.numPages, MAX_PAGES);
    const pages = Array.from({ length: n }, (_, i) => i + 1);
    const [{ items }, meta] = await Promise.all([extractTextItems(doc, { pages }), getMeta(doc).catch(() => null)]);
    const blocks = pdfToBlocks(items);
    if (doc.numPages > n)
      blocks.push({ t: 'p', spans: [{ text: `This reader shows the first ${n} of ${doc.numPages} pages. ` }, { text: 'Open the full PDF', href: url }] });
    const words = blocks.reduce((sum, b) => sum + countWords(plain(b)), 0);
    if (words < MIN_WORDS) return null; // a scan, or slides with little text
    const firstHeading = blocks.find((b) => b.t === 'h' && goodTitle(plain(b)) !== null);
    const title = goodTitle(meta?.info.Title) ?? (firstHeading ? plain(firstHeading) : '');
    // The reader shows the title itself.
    const same = (a: string, b: string) => a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');
    const dup = blocks.slice(0, 3).find((b) => b.t === 'h' && same(plain(b), title));
    const body = dup ? blocks.filter((b) => b !== dup) : blocks;
    const excerpt = body
      .filter((b) => b.t === 'p')
      .slice(0, 3)
      .map(plain)
      .join('\n\n')
      .slice(0, 700);
    return {
      kind: 'article',
      url,
      title,
      byline: meta?.info.Author?.trim() || null,
      siteName: 'PDF',
      leadImage: null,
      excerpt,
      words,
      minutes: Math.max(1, Math.round(words / 230)),
      blocks: body,
      pdfUrl: url,
    };
  } finally {
    // Free pdf.js memory (the typed proxy leaves destroy() out).
    Promise.resolve((doc as unknown as { destroy?: () => unknown }).destroy?.()).catch(() => {});
  }
}
