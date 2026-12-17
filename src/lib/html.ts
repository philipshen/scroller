/**
 * Tiny parser for the HTML subset HN uses in comments and Ask HN posts:
 * <p>, <i>, <b>, <a href>, <pre><code>, and entities.
 */

export type Span = { text: string; italic?: boolean; bold?: boolean; code?: boolean; href?: string };
export type Block = { kind: 'p'; spans: Span[] } | { kind: 'pre'; text: string } | { kind: 'quote'; spans: Span[] };

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

function parseInline(html: string): Span[] {
  const spans: Span[] = [];
  const re = /<(\/?)(i|em|b|strong|code|a)\b([^>]*)>/gi;
  let italic = false, bold = false, code = false;
  let href: string | undefined;
  let last = 0;
  const push = (raw: string) => {
    const text = decodeEntities(raw.replace(/<[^>]+>/g, ''));
    if (!text) return;
    const span: Span = { text };
    if (italic) span.italic = true;
    if (bold) span.bold = true;
    if (code) span.code = true;
    if (href) span.href = href;
    spans.push(span);
  };
  for (let m = re.exec(html); m; m = re.exec(html)) {
    push(html.slice(last, m.index));
    last = re.lastIndex;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (tag === 'i' || tag === 'em') italic = !closing;
    else if (tag === 'b' || tag === 'strong') bold = !closing;
    else if (tag === 'code') code = !closing;
    else if (tag === 'a') {
      const h = m[3].match(/href\s*=\s*"([^"]*)"/i);
      href = closing ? undefined : h ? decodeEntities(h[1]) : undefined;
    }
  }
  push(html.slice(last));
  return spans;
}

export function parseHnHtml(html: string): Block[] {
  const blocks: Block[] = [];
  const parts = html.split(/(<pre>[\s\S]*?<\/pre>)/i);
  for (const part of parts) {
    if (/^<pre>/i.test(part)) {
      const text = decodeEntities(part.replace(/<\/?(pre|code)>/gi, '')).replace(/\n+$/, '');
      blocks.push({ kind: 'pre', text });
      continue;
    }
    for (const para of part.split(/<p>/i)) {
      const spans = parseInline(para.replace(/<\/p>/gi, ''));
      if (!spans.some((s) => s.text.trim())) continue;
      // HN users quote with a leading ">".
      const quote = spans[0].text.trimStart().startsWith('>');
      if (quote) spans[0] = { ...spans[0], text: spans[0].text.trimStart().replace(/^>\s?/, '') };
      blocks.push({ kind: quote ? 'quote' : 'p', spans });
    }
  }
  return blocks;
}

export function htmlToPlain(html: string): string {
  return parseHnHtml(html)
    .map((b) => (b.kind === 'pre' ? b.text : b.spans.map((s) => s.text).join('')))
    .join('\n\n');
}
