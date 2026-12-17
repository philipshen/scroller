/**
 * HTML -> reader blocks, using only standard DOM calls. The same code runs on
 * the server (with linkedom) and inside the phone's hidden WebView (with the
 * page's real DOM, see scripts/build-reader-script.mjs).
 */
import type { ABlock, ArticleResult, ASpan } from './articleTypes.ts';

const MAX_BLOCKS = 800;
const WORDS_PER_MIN = 230;
/** Fewer words than this is not an article (a teaser, an app shell, an error page). */
export const MIN_WORDS = 60;
/** Readability found less than this: also try the page's own article element. */
const GOOD_WORDS = 120;


type El = Element;
const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'iframe', 'button', 'form', 'input', 'nav', 'template', 'select', 'textarea', 'canvas', 'video', 'audio', 'object']);
const INLINE = new Set(['math', 'a', 'b', 'strong', 'i', 'em', 'code', 'kbd', 'samp', 'span', 'small', 'sup', 'sub', 'mark', 'u', 's', 'del', 'ins', 'abbr', 'time', 'q', 'cite', 'var', 'font', 'label', 'br', 'wbr']);

function abs(src: string, base: string): string | null {
  try {
    const u = new URL(src, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function sameStyle(a: ASpan, b: ASpan) {
  return a.b === b.b && a.i === b.i && a.code === b.code && a.href === b.href;
}

export function cleanSpans(spans: ASpan[]): ASpan[] {
  const out: ASpan[] = [];
  for (const s of spans) {
    if (!s.text) continue;
    const last = out[out.length - 1];
    if (last && sameStyle(last, s)) last.text += s.text;
    else out.push({ ...s });
  }
  for (const s of out) s.text = s.text.replace(/ *\n */g, '\n');
  if (out.length) {
    out[0].text = out[0].text.replace(/^\s+/, '');
    const l = out[out.length - 1];
    l.text = l.text.replace(/\s+$/, '');
  }
  const res = out.filter((s) => s.text);
  return res.some((s) => s.text.trim()) ? res : [];
}

function plain(spans: ASpan[]) {
  return spans.map((s) => s.text).join('');
}

class Builder {
  blocks: ABlock[] = [];
  private buf: ASpan[] = [];
  private pendingImages: ABlock[] = [];

  private base: string;
  private title: string;

  constructor(base: string, title: string) {
    this.base = base;
    this.title = title;
  }

  private push(b: ABlock) {
    if (this.blocks.length < MAX_BLOCKS) this.blocks.push(b);
  }

  private flush(quote = false) {
    const spans = cleanSpans(this.buf);
    this.buf = [];
    if (spans.length) this.push({ t: quote ? 'quote' : 'p', spans });
    for (const img of this.pendingImages) this.push(img);
    this.pendingImages = [];
  }

  private image(el: El): ABlock | null {
    const img = el.tagName.toLowerCase() === 'img' ? el : el.querySelector('img');
    if (!img) return null;
    const srcset = img.getAttribute('srcset') ?? img.getAttribute('data-srcset');
    const raw =
      img.getAttribute('data-src') ??
      img.getAttribute('data-lazy-src') ??
      img.getAttribute('src') ??
      srcset?.split(',').pop()?.trim().split(/\s+/)[0] ??
      null;
    if (!raw || raw.startsWith('data:')) return null;
    const src = abs(raw, this.base);
    if (!src) return null;
    // The app cannot draw SVG; on article pages they are logos and icons anyway.
    if (SVG.test(src)) return null;
    // Avatars, logos, icons, share buttons: not part of the article.
    if (NOT_CONTENT.test(`${src} ${img.getAttribute('class') ?? ''} ${img.getAttribute('alt') ?? ''}`)) return null;
    const w = Number(img.getAttribute('width'));
    const h = Number(img.getAttribute('height'));
    if ((w && w < 100) || (h && h < 60)) return null; // icons, avatars, tracking pixels
    return { t: 'img', src, alt: img.getAttribute('alt') ?? '', ...(w && h ? { ratio: w / h } : {}) };
  }

  /** Collect inline text of `node`'s children into `out`. */
  private inline(node: Node, style: Omit<ASpan, 'text'>, out: ASpan[]) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        out.push({ ...style, text: (child.textContent ?? '').replace(/\s+/g, ' ') });
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as El;
      const tag = el.tagName.toLowerCase();
      if (SKIP.has(tag) || tag === 'ul' || tag === 'ol') continue;
      if (tag === 'br') {
        out.push({ ...style, text: '\n' });
        continue;
      }
      if (tag === 'img' || tag === 'picture') {
        const img = this.image(el);
        if (img) this.pendingImages.push(img);
        continue;
      }
      if (tag === 'math') {
        // MathML (arXiv): show its TeX source, which reads better than the flattened symbols.
        const tex =
          el.getAttribute('alttext') ??
          el.querySelector('annotation[encoding="application/x-tex"]')?.textContent ??
          Array.from(el.querySelectorAll('annotation, annotation-xml')).reduce((t, a) => t.replace(a.textContent ?? '', ''), el.textContent ?? '');
        if (tex.trim()) out.push({ ...style, code: true, text: tex.replace(/\s+/g, ' ').trim() });
        continue;
      }
      const s: Omit<ASpan, 'text'> = { ...style };
      if (tag === 'b' || tag === 'strong') s.b = true;
      else if (tag === 'i' || tag === 'em' || tag === 'cite') s.i = true;
      else if (tag === 'code' || tag === 'kbd' || tag === 'samp') s.code = true;
      else if (tag === 'a') {
        const href = el.getAttribute('href');
        const h = href ? abs(href, this.base) : null;
        if (h) s.href = h;
      }
      const blockish = !INLINE.has(tag);
      if (blockish) out.push({ ...style, text: ' ' });
      this.inline(el, s, out);
      if (blockish) out.push({ ...style, text: ' ' });
    }
  }

  private list(el: El, depth: number) {
    const ordered = el.tagName.toLowerCase() === 'ol';
    let n = Number(el.getAttribute('start')) || 1;
    for (const li of Array.from(el.children)) {
      if (li.tagName.toLowerCase() !== 'li') continue;
      const spans: ASpan[] = [];
      this.inline(li, {}, spans);
      const clean = cleanSpans(spans);
      if (clean.length) this.push({ t: 'li', ordered, n: n++, depth, spans: clean });
      for (const img of this.pendingImages) this.push(img);
      this.pendingImages = [];
      for (const sub of Array.from(li.children)) if (/^(ul|ol)$/i.test(sub.tagName)) this.list(sub, depth + 1);
    }
  }

  walk(node: Node, quote = false) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        this.buf.push({ text: (child.textContent ?? '').replace(/\s+/g, ' ') });
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as El;
      const tag = el.tagName.toLowerCase();
      if (SKIP.has(tag)) continue;
      if (INLINE.has(tag)) {
        this.inline({ childNodes: [el] } as unknown as Node, {}, this.buf);
        continue;
      }
      this.flush(quote);
      if (/^h[1-6]$/.test(tag)) {
        const spans: ASpan[] = [];
        this.inline(el, {}, spans);
        const clean = cleanSpans(spans);
        const text = plain(clean).trim().toLowerCase();
        // The reader shows the title itself; drop a heading that repeats it.
        if (clean.length && !(this.blocks.length < 3 && text === this.title.trim().toLowerCase()))
          this.push({ t: 'h', level: Number(tag[1]), spans: clean });
      } else if (tag === 'p') {
        this.inline(el, {}, this.buf);
        this.flush(quote);
      } else if (tag === 'blockquote') {
        this.walk(el, true);
        this.flush(true);
      } else if (tag === 'ul' || tag === 'ol') {
        this.list(el, 0);
      } else if (tag === 'pre') {
        const text = (el.textContent ?? '').replace(/\n+$/, '');
        if (text.trim()) this.push({ t: 'pre', text });
      } else if (tag === 'img' || tag === 'picture') {
        const img = this.image(el);
        if (img) this.push(img);
      } else if (tag === 'figure' && el.querySelector('img')) {
        const img = this.image(el);
        const cap = el.querySelector('figcaption')?.textContent?.replace(/\s+/g, ' ').trim();
        if (img && img.t === 'img') this.push(cap ? { ...img, caption: cap } : img);
      } else if (tag === 'hr') {
        this.push({ t: 'hr' });
      } else if (tag === 'table') {
        for (const tr of Array.from(el.querySelectorAll('tr'))) {
          const cells = Array.from(tr.children)
            .map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          if (cells.length) this.push({ t: 'p', spans: [{ text: cells.join('  |  ') }] });
        }
      } else {
        this.walk(el, quote);
      }
      this.flush(quote);
    }
  }
}

/** Image files the app cannot draw. */
const SVG = /\.svgz?($|[?#])/i;
/** Images that belong to the page around the article (in the src, class, or alt). */
const NOT_CONTENT = /avatar|gravatar|\blogo\b|[-_/]logo[-_.]|\bicon\b|[-_/]icons?[-_./]|emoji|author-?(photo|image|pic)|profile-?(photo|pic|image)|share-?(button|icon)|social-?icon|spinner|pixel\.gif|spacer/i;

/** Share and follow lines that sharing widgets leave in the text. */
const SHARE = /^(share( this)?( post| article| story| page)?( on| via)?|tweet( this)?|follow us( on)?|share on (x|twitter|facebook|linkedin)|copy link)\s*[:!.]?\s*$/i;

/** Leading crumbs like "Back", a date, or "5 min" that Readability keeps. */
const CRUMB = /^(back|share|menu|home|min|\d+\s*min(ute)?s?( read)?|updated.*|[a-z]+ \d{1,2}, \d{4}.*|\d{1,2} [a-z]+ \d{4}.*)$/i;

function dropLeadingCrumbs(blocks: ABlock[]): ABlock[] {
  let run = 0;
  while (run < Math.min(blocks.length - 1, 5)) {
    const b = blocks[run];
    if (b.t !== 'p' || plain(b.spans).trim().length >= 30) break;
    run++;
  }
  if (run >= 2) return blocks.slice(run);
  const first = blocks[0];
  if (run === 1 && first.t === 'p' && CRUMB.test(plain(first.spans).trim())) return blocks.slice(1);
  return blocks;
}

/** Walk a DOM subtree (Readability's output) into blocks. */
export function blocksFromRoot(root: Node, base: string, title = ''): ABlock[] {
  const b = new Builder(base, title);
  b.walk(root);
  return dropLeadingCrumbs(b.blocks.filter((x) => !(x.t === 'p' && SHARE.test(plain(x.spans).trim()))));
}

export function meta(doc: Document, ...names: string[]): string | null {
  for (const n of names) {
    const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
    const v = el?.getAttribute('content')?.trim();
    if (v) return v;
  }
  return null;
}

export type PageMeta = { leadImage: string | null; description: string | null; siteName: string | null };

export function pageMeta(doc: Document, url: string): PageMeta {
  const og = meta(doc, 'og:image', 'twitter:image', 'twitter:image:src');
  const lead = og ? abs(og, url) : null;
  return {
    leadImage: lead && !SVG.test(lead) ? lead : null,
    description: meta(doc, 'og:description', 'description', 'twitter:description'),
    siteName: meta(doc, 'og:site_name', 'application-name'),
  };
}

export type Parsed = {
  title?: string | null;
  byline?: string | null;
  siteName?: string | null;
  textContent?: string | null;
  /** Readability's article HTML, already parsed into a DOM subtree */
  root: Node | null;
};

/** Readability output + page meta -> the app's article, or a "page" fallback. */
export function buildArticle(parsed: Parsed | null, m: PageMeta, url: string, canFrame: boolean): ArticleResult {
  const text = parsed?.textContent?.trim() ?? '';
  const words = text ? text.split(/\s+/).length : 0;
  if (!parsed?.root || words < MIN_WORDS) {
    return { kind: 'page', url, frameable: canFrame, reason: 'too-short', leadImage: m.leadImage, excerpt: m.description };
  }
  const title = parsed.title ?? '';
  const blocks = blocksFromRoot(parsed.root, url, title);
  const excerpt = blocks
    .filter((b): b is Extract<ABlock, { t: 'p' }> => b.t === 'p')
    .slice(0, 3)
    .map((b) => plain(b.spans))
    .join('\n\n')
    .slice(0, 700);
  const firstImg = blocks.find((b): b is Extract<ABlock, { t: 'img' }> => b.t === 'img');
  return {
    kind: 'article',
    url,
    title,
    byline: parsed.byline?.trim() || null,
    siteName: parsed.siteName?.trim() || m.siteName,
    leadImage: m.leadImage ?? firstImg?.src ?? null,
    excerpt: excerpt || m.description || '',
    words,
    minutes: Math.max(1, Math.round(words / WORDS_PER_MIN)),
    blocks,
  };
}

export function countWords(text: string | null | undefined): number {
  const t = text?.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** The page's own main-content element, if it holds much more text than `found` words. */
export function contentRoot(doc: Document, found: number): Element | null {
  const need = Math.max(GOOD_WORDS, found * 2);
  // Tightest first: an article body beats the whole <main>, which has more chrome.
  for (const sel of ['[itemprop="articleBody"]', 'article', '[role="main"]', 'main']) {
    let best: Element | null = null;
    let bestN = 0;
    for (const el of Array.from(doc.querySelectorAll(sel))) {
      const n = countWords(el.textContent);
      if (n > bestN) [best, bestN] = [el, n];
    }
    if (best && bestN >= need) return best;
  }
  return null;
}

/** What Readability (or anything like it) returns. */
export type ReadResult = { title?: string | null; byline?: string | null; siteName?: string | null; textContent?: string | null; content?: string | null } | null;

/**
 * A whole page -> the app's article. `read` runs Readability on a document
 * (it may change it); `parse` builds a document from HTML without running it.
 * The same code runs on the server (linkedom) and in the phone's WebView.
 *
 * When Readability keeps only a fragment (it happens on pages with many
 * small sections, like press releases), the page's own <article>/<main>
 * gets a second try, and is used as-is if that fails too.
 */
export function readPage(doc: Document, url: string, canFrame: boolean, read: (d: Document) => ReadResult, parse: (html: string) => Document): ArticleResult {
  const m = pageMeta(doc, url);
  const run = (d: Document): ReadResult => {
    try {
      return read(d);
    } catch {
      return null;
    }
  };
  const rootOf = (r: ReadResult) => (r?.content ? parse(`<!doctype html><html><body>${r.content}</body></html>`).body : null);

  const first = run(doc.cloneNode(true) as Document);
  let parsed: Parsed | null = first ? { ...first, root: rootOf(first) } : null;
  const found = countWords(first?.textContent);
  if (found < GOOD_WORDS) {
    const cand = contentRoot(doc, found);
    if (cand) {
      const title = (first?.title || doc.title || '').replace(/[<&]/g, ' ');
      const second = run(parse(`<!doctype html><html><head><title>${title}</title></head><body>${cand.outerHTML}</body></html>`));
      const keep = { title: first?.title || doc.title, byline: first?.byline ?? second?.byline, siteName: first?.siteName ?? second?.siteName };
      parsed =
        second && countWords(second.textContent) >= GOOD_WORDS
          ? { ...second, ...keep, root: rootOf(second) }
          : { ...keep, textContent: cand.textContent, root: cand };
    }
  }
  return buildArticle(parsed, m, url, canFrame);
}
