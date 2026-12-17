/**
 * Plain-text links -> real links: "https://…", "www.…", and bare
 * "domain.tld/path" in text that has no link markup (titles, posts, comment
 * text, article text). Trailing punctuation stays text.
 */

const TLDS =
  'com|org|net|io|dev|ai|app|co|edu|gov|xyz|me|sh|so|gg|tv|fm|ly|info|blog|page|site|tech|news|wiki|uk|de|fr|nl|se|no|fi|dk|jp|cn|ca|au|us|eu|in|ru|br|es|it|ch|at|be|pl|cz';
const URL_RE = new RegExp(
  String.raw`\b(?:https?://|www\.)[^\s<>"'` + '`' + String.raw`]+|\b(?:[a-z0-9-]+\.)+(?:${TLDS})/[^\s<>"'` + '`' + String.raw`]*`,
  'gi',
);

/** Drop trailing punctuation, keeping a closing bracket that has its opening pair in the link. */
function trim(url: string): string {
  let u = url.replace(/[.,;:!?'"*_]+$/, '');
  for (const [open, close] of [
    ['(', ')'],
    ['[', ']'],
  ] as const) {
    while (u.endsWith(close) && u.split(open).length < u.split(close).length) u = u.slice(0, -1).replace(/[.,;:!?'"*_]+$/, '');
  }
  return u;
}

export type LinkPart = { text: string; href?: string };

/** Split text into plain parts and link parts. */
export function linkParts(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = trim(m[0]);
    if (!url.includes('.')) continue;
    const at = m.index!;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: url, href: /^https?:\/\//i.test(url) ? url : `https://${url}` });
    last = at + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

/** The same, over styled spans: spans that already link are left alone; the rest keep their style. */
export function linkifySpans<T extends { text: string; href?: string }>(spans: T[]): T[] {
  if (!spans.some((s) => !s.href && /https?:\/\/|www\.|\.[a-z]{2,}\//i.test(s.text))) return spans;
  return spans.flatMap((s) => (s.href ? [s] : linkParts(s.text).map((p) => ({ ...s, text: p.text, ...(p.href ? { href: p.href } : {}) }))));
}
