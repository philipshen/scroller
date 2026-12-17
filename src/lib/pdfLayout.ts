/**
 * Positioned PDF text -> reader blocks (paragraphs and headings).
 * Pure, so it is tested without a PDF. See engine/pdf.ts for the reading part.
 */
import type { ABlock } from './articleTypes.ts';

/** The fields of unpdf's StructuredTextItem that the layout needs. */
export type PdfItem = { str: string; x: number; y: number; width: number; fontSize: number; hasEOL: boolean };

type Line = { text: string; x: number; y: number; size: number; page: number };

function linesOf(items: PdfItem[], page: number): Line[] {
  const lines: Line[] = [];
  let cur: Line | null = null;
  let endX = 0;
  for (const it of items) {
    const size = Math.abs(it.fontSize) || 10;
    const newLine = !cur || Math.abs(it.y - cur.y) > size * 0.5;
    if (newLine) {
      if (cur && cur.text.trim()) lines.push(cur);
      cur = { text: it.str, x: it.x, y: it.y, size, page };
    } else if (cur) {
      // Items on one line: add a space where the PDF left a gap but no space character.
      const gap = it.x - endX;
      if (gap > size * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
      cur.text += it.str;
      cur.size = Math.max(cur.size, size);
    }
    endX = it.x + it.width;
    if (it.hasEOL && cur) {
      if (cur.text.trim()) lines.push(cur);
      cur = null;
    }
  }
  if (cur && cur.text.trim()) lines.push(cur);
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }));
}

/** The most common font size, weighted by characters: the body text. */
function bodySize(lines: Line[]): number {
  const w = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.size * 2) / 2;
    w.set(k, (w.get(k) ?? 0) + l.text.length);
  }
  let best = 10;
  let n = -1;
  for (const [k, v] of w) if (v > n) [best, n] = [k, v];
  return best;
}

const norm = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
const PAGE_NO = /^(page\s*)?[#\divxlc]+(\s*(of|\/)\s*\d+)?$/i;

/** Running headers and footers: lines at the top or bottom that repeat on many pages. */
function dropChrome(pages: Line[][]): Line[][] {
  if (pages.length < 3) return pages.map((p) => p.filter((l) => !PAGE_NO.test(l.text)));
  const count = new Map<string, number>();
  for (const p of pages) {
    const edge = new Set([...p.slice(0, 2), ...p.slice(-2)].map((l) => norm(l.text)));
    for (const k of edge) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const limit = Math.max(2, pages.length * 0.3);
  return pages.map((p) =>
    p.filter((l, i) => {
      if (PAGE_NO.test(l.text)) return false;
      const edge = i < 2 || i >= p.length - 2;
      return !(edge && (count.get(norm(l.text)) ?? 0) >= limit);
    }),
  );
}

const ENDS_SENTENCE = /[.!?:"”)\]]$/;

/** Lines of text per page (in reading order, as the PDF stores it) -> blocks. */
export function pdfToBlocks(pages: PdfItem[][]): ABlock[] {
  const all = dropChrome(pages.map((items, i) => linesOf(items, i)));
  const every = all.flat();
  if (!every.length) return [];
  const body = bodySize(every);
  // Footnotes, captions in small type, and copyright lines interrupt the text; leave them out.
  const lines = every.filter((l) => l.size >= body * 0.82);
  // Typical left edge of body text, for indent detection.
  const blocks: ABlock[] = [];
  let para: string[] = [];
  let heading: { level: number; text: string[]; size: number } | null = null;

  const join = (parts: string[]) =>
    parts.reduce((acc, line) => {
      if (!acc) return line;
      // "inter-\nnational" -> "international"; keep real hyphens before capitals.
      if (/[a-z]-$/.test(acc) && /^[a-z]/.test(line)) return acc.slice(0, -1) + line;
      return `${acc} ${line}`;
    }, '');
  const flushPara = () => {
    const text = join(para).trim();
    if (text) blocks.push({ t: 'p', spans: [{ text }] });
    para = [];
  };
  const flushHeading = () => {
    if (heading) {
      const text = join(heading.text).trim();
      if (text) blocks.push({ t: 'h', level: heading.level, spans: [{ text }] });
    }
    heading = null;
  };

  let prev: Line | null = null;
  for (const l of lines) {
    const isHeading = l.size >= body * 1.18 && l.text.length < 140;
    if (isHeading) {
      flushPara();
      const level = l.size >= body * 1.6 ? 2 : 3;
      const h = heading as { level: number; text: string[]; size: number } | null;
      if (h && Math.abs(h.size - l.size) < 0.6 && prev && prev.page === l.page) h.text.push(l.text);
      else {
        flushHeading();
        heading = { level, text: [l.text], size: l.size };
      }
      prev = l;
      continue;
    }
    flushHeading();
    if (prev && para.length) {
      const last = para[para.length - 1];
      const samePage = prev.page === l.page;
      const gap = prev.y - l.y; // PDF y grows upward
      const bigGap = samePage && gap > l.size * 1.9;
      // A new column or page: a paragraph only ends there if the sentence did.
      const jumped = !samePage || gap < -l.size;
      const indented = samePage && gap > 0 && l.x > prev.x + l.size * 0.8 && ENDS_SENTENCE.test(last);
      const sizeChange = Math.abs(prev.size - l.size) > 1.2;
      if (bigGap || indented || sizeChange || (jumped && ENDS_SENTENCE.test(last))) flushPara();
    }
    para.push(l.text);
    prev = l;
  }
  flushPara();
  flushHeading();
  return tidy(blocks);
}

/** "1. Introduction", "3.2 Results", "IV. Method": section titles set in body size. */
const NUMBERED = /^(\d+(\.\d+)*\.?|[IVX]{1,5}\.)\s+[A-Z][^.]{1,70}$/;

function tidy(blocks: ABlock[]): ABlock[] {
  const out: ABlock[] = [];
  for (const b of blocks) {
    if (b.t !== 'p') {
      out.push(b);
      continue;
    }
    const text = b.spans.map((s) => s.text).join('').trim();
    if (NUMBERED.test(text)) {
      out.push({ t: 'h', level: 3, spans: [{ text }] });
      continue;
    }
    // Labels from figures and diagrams ("Hash", "Item Item ...") are not prose.
    if (text.split(/\s+/).length <= 3 && (!/[.!?:]$/.test(text) || /(\.\.\.|…)$/.test(text))) continue;
    out.push(b);
  }
  return out;
}
