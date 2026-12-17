import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { contentRoot, readPage } from '../lib/blocks.ts';
import { pdfToArticle } from '../engine/pdf.ts';
import { pdfToBlocks, type PdfItem } from './pdfLayout.ts';
import { arxivAbsToArticle as arxivAbs, arxivId, fromAbstract, githubTarget, readmeToArticle as readme, textToBlocks, waybackRaw, type GithubTarget } from './sites.ts';

const parse = (html: string) => parseHTML(html).document as unknown as Document;
const readmeToArticle = (html: string, t: GithubTarget, url: string) => readme(html, t, url, parse);
const arxivAbsToArticle = (html: string, id: string, url: string) => arxivAbs(html, id, url, parse);

const words = (n: number, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');
const text = (b: { spans?: { text: string }[] }) => (b.spans ?? []).map((s) => s.text).join('');

// ---------- Short pages: the page's own <article> ----------

test('readPage falls back to <article> when Readability keeps a fragment', () => {
  const html = `<html><head><title>Press release</title></head><body><nav>${words(30, 'nav')}</nav>
    <article><h1>Press release</h1><p>${words(90, 'a')}</p><p>${words(90, 'b')}</p></article></body></html>`;
  const { document } = parseHTML(html);
  const doc = document as unknown as Document;
  const parse = (h: string) => parseHTML(h).document as unknown as Document;
  // A Readability that only ever finds one short paragraph.
  const fragment = () => ({ title: 'Press release', textContent: 'opens in new window', content: '<p>opens in new window</p>' });
  assert.equal(contentRoot(doc, 3)?.tagName.toLowerCase(), 'article');
  const r = readPage(doc, 'https://example.com/pr', false, fragment, parse);
  assert.equal(r.kind, 'article');
  if (r.kind !== 'article') return;
  assert.ok(r.words >= 180, `words: ${r.words}`);
  assert.equal(r.title, 'Press release');
  assert.ok(!JSON.stringify(r.blocks).includes('nav0'), 'nav text left out');
});

test('readPage accepts 60-119 word articles but not less', () => {
  const parse = (h: string) => parseHTML(h).document as unknown as Document;
  const page = (n: number) => parseHTML(`<html><body><p>${words(n)}</p></body></html>`).document as unknown as Document;
  const read = (n: number) => () => ({ title: 'T', textContent: words(n), content: `<p>${words(n)}</p>` });
  assert.equal(readPage(page(70), 'https://e.com/', false, read(70), parse).kind, 'article');
  assert.equal(readPage(page(40), 'https://e.com/', false, read(40), parse).kind, 'page');
});

// ---------- GitHub ----------

test('githubTarget matches repos, tree folders, and Markdown files only', () => {
  const t = githubTarget('https://github.com/astral-sh/uv');
  assert.equal(t?.api, 'https://api.github.com/repos/astral-sh/uv/readme');
  assert.equal(t?.rawBase, 'https://raw.githubusercontent.com/astral-sh/uv/HEAD/');
  assert.equal(githubTarget('https://github.com/o/r/tree/main/docs')?.api, 'https://api.github.com/repos/o/r/readme/docs?ref=main');
  assert.equal(githubTarget('https://github.com/o/r/blob/main/docs/GUIDE.md')?.api, 'https://api.github.com/repos/o/r/contents/docs/GUIDE.md?ref=main');
  assert.equal(githubTarget('https://github.com/o/r/blob/main/README')?.rawBase, 'https://raw.githubusercontent.com/o/r/main/');
  assert.equal(githubTarget('https://github.com/o/r/issues/12'), null);
  assert.equal(githubTarget('https://github.com/o/r/blob/main/src/main.rs'), null);
  assert.equal(githubTarget('https://github.com/topics/rust'), null);
  assert.equal(githubTarget('https://github.com/o'), null);
  assert.equal(githubTarget('https://gitlab.com/o/r'), null);
});

test('readmeToArticle drops badges and anchors, and resolves relative images and links', () => {
  const t = githubTarget('https://github.com/o/r')!;
  const html = `<div class="markdown-body">
    <h1><a class="anchor" aria-hidden="true" href="#tool">#</a>tool</h1>
    <p><a href="https://ci.example"><img src="https://img.shields.io/badge/build-passing-green.svg"></a></p>
    <p><img src="docs/shot.png" alt="Screenshot"></p>
    <p>${words(80)} See <a href="docs/guide.md">the guide</a>.</p></div>`;
  const r = readmeToArticle(html, t, 'https://github.com/o/r');
  assert.equal(r.kind, 'article');
  if (r.kind !== 'article') return;
  assert.equal(r.siteName, 'GitHub');
  assert.equal(r.byline, 'o');
  const json = JSON.stringify(r.blocks);
  assert.ok(!json.includes('shields.io'), 'badge removed');
  assert.ok(!json.includes('"#"'), 'anchor removed');
  assert.ok(json.includes('https://raw.githubusercontent.com/o/r/HEAD/docs/shot.png'), 'relative image resolved to raw');
  assert.ok(json.includes('https://github.com/o/r/blob/HEAD/docs/guide.md'), 'relative link resolved');
});

test('textToBlocks turns a plain-text README into headings, paragraphs, and lists', () => {
  const b = textToBlocks('Linux kernel\n============\n\nThe kernel is the core\nof the system.\n\n* Build it\n* Run it\n  on hardware');
  assert.deepEqual(
    b.map((x) => [x.t, text(x as { spans?: { text: string }[] })]),
    [
      ['h', 'Linux kernel'],
      ['p', 'The kernel is the core of the system.'],
      ['li', 'Build it'],
      ['li', 'Run it on hardware'],
    ],
  );
});

// ---------- arXiv ----------

test('arxivId reads abs, pdf, and html links, old and new ids', () => {
  assert.equal(arxivId('https://arxiv.org/abs/1706.03762'), '1706.03762');
  assert.equal(arxivId('https://arxiv.org/pdf/2312.00752v2'), '2312.00752v2');
  assert.equal(arxivId('https://arxiv.org/pdf/2312.00752.pdf'), '2312.00752');
  assert.equal(arxivId('https://arxiv.org/html/2501.00001v1'), '2501.00001v1');
  assert.equal(arxivId('https://arxiv.org/abs/hep-th/9711200'), 'hep-th/9711200');
  assert.equal(arxivId('https://arxiv.org/list/cs.AI/recent'), null);
  assert.equal(arxivId('https://example.com/abs/1706.03762'), null);
});

test('arxivAbsToArticle builds title, authors, abstract, and a PDF link', () => {
  const html = `<html><body><h1 class="title mathjax"><span class="descriptor">Title:</span>Attention Is All You Need</h1>
    <div class="authors"><span class="descriptor">Authors:</span><a href="#">Ashish Vaswani</a>, <a href="#">Noam Shazeer</a></div>
    <blockquote class="abstract mathjax"><span class="descriptor">Abstract:</span>The dominant models are recurrent.

    We propose the Transformer.</blockquote></body></html>`;
  const r = arxivAbsToArticle(html, '1706.03762', 'https://arxiv.org/abs/1706.03762');
  assert.ok(r);
  assert.equal(r.title, 'Attention Is All You Need');
  assert.equal(r.byline, 'Ashish Vaswani, Noam Shazeer');
  assert.deepEqual(
    r.blocks.map((b) => text(b as { spans?: { text: string }[] })),
    ['Abstract', 'The dominant models are recurrent.', 'We propose the Transformer.', 'Read the full paper (PDF)'],
  );
  assert.equal(arxivAbsToArticle('<html><body>nothing</body></html>', 'x', 'u'), null);
});

test('fromAbstract skips the author block before the abstract', () => {
  const b = fromAbstract([
    { t: 'p', spans: [{ text: 'Ashish Vaswani ††thanks: Equal contribution' }] },
    { t: 'h', level: 6, spans: [{ text: 'Abstract' }] },
    { t: 'p', spans: [{ text: 'The dominant models...' }] },
  ]);
  assert.deepEqual(
    b.map((x) => (x.t === 'h' ? `h${x.level}` : x.t)),
    ['h2', 'p'],
  );
});

// ---------- PDF ----------

const item = (str: string, y: number, o: Partial<PdfItem> = {}): PdfItem => ({ str, x: 72, y, width: str.length * 5, fontSize: 10, hasEOL: true, ...o });

test('pdfToBlocks: headings by size, paragraphs by gaps, hyphens joined, page furniture dropped', () => {
  const page = (n: number, body: PdfItem[]) => [item('Journal of Tests', 760), ...body, item(String(n), 40)];
  const pages = [
    page(1, [
      item('A Big Title', 700, { fontSize: 18 }),
      item('First paragraph starts here and is long enough to be a', 660),
      item('real para- ', 648),
      item('graph of text.', 636),
      item('Second paragraph after a gap.', 600),
      item('1 A footnote in small type.', 100, { fontSize: 7 }),
    ]),
    page(2, [item('1. Introduction', 700), item('Body of the introduction goes here.', 680)]),
    page(3, [item('Hash', 700), item('Closing words of the paper.', 680)]),
  ];
  const b = pdfToBlocks(pages);
  assert.deepEqual(
    b.map((x) => [x.t === 'h' ? `h${x.level}` : x.t, text(x as { spans?: { text: string }[] })]),
    [
      ['h2', 'A Big Title'],
      ['p', 'First paragraph starts here and is long enough to be a real paragraph of text.'],
      ['p', 'Second paragraph after a gap.'],
      ['h3', '1. Introduction'],
      ['p', 'Body of the introduction goes here.'],
      ['p', 'Closing words of the paper.'],
    ],
  );
});

/** A one-page PDF with real offsets: a title and nine lines of body text. */
function tinyPdf(): Uint8Array {
  const line = 'The quick brown fox jumps over the lazy dog while the reader keeps every word in order.';
  const ops = ['BT /F1 20 Tf 72 720 Td (A Tiny Test Paper) Tj ET'];
  for (let i = 0; i < 9; i++) ops.push(`BT /F1 11 Tf 72 ${680 - i * 14} Td (${line}) Tj ET`);
  const stream = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

test('pdfToArticle reads a real PDF into an article', async () => {
  const r = await pdfToArticle(tinyPdf(), 'https://example.com/paper.pdf');
  assert.ok(r && r.kind === 'article');
  assert.equal(r.title, 'A Tiny Test Paper');
  assert.equal(r.siteName, 'PDF');
  assert.ok(r.words >= 140, `words: ${r.words}`);
  assert.ok(!r.blocks.some((b) => b.t === 'h' && text(b) === 'A Tiny Test Paper'), 'title not repeated in the text');
});

test('pdfToArticle returns null for a PDF with no text (a scan)', async () => {
  const empty = new TextDecoder().decode(tinyPdf()).replace(/BT [^\n]*ET/g, '');
  // Offsets are now wrong; pdf.js rebuilds the table, as it does for many real files.
  assert.equal(await pdfToArticle(new TextEncoder().encode(empty), 'https://example.com/scan.pdf'), null);
});

test('waybackRaw asks for the raw snapshot', () => {
  assert.equal(
    waybackRaw('https://web.archive.org/web/20191230131656/http://www.paulgraham.com/avg.html'),
    'https://web.archive.org/web/20191230131656id_/http://www.paulgraham.com/avg.html',
  );
  assert.equal(waybackRaw('http://web.archive.org/web/2019/https://example.com/a?b=1'), 'https://web.archive.org/web/2019id_/https://example.com/a?b=1');
  assert.equal(waybackRaw('https://web.archive.org/web/2019id_/https://example.com/'), 'https://web.archive.org/web/2019id_/https://example.com/');
  assert.equal(waybackRaw('https://example.com/web/2019/x'), null);
  assert.equal(waybackRaw('https://web.archive.org/details/foo'), null);
});
