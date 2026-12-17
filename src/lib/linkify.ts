/**
 * Plain-text links -> real links: "https://…", "www.…", "magnet:?…", and
 * bare "domain.tld/path" in text that has no link markup (titles, posts,
 * comment text, article text). Trailing punctuation stays text.
 */

const TLDS =
  'com|org|net|io|dev|ai|app|co|edu|gov|xyz|me|sh|so|gg|tv|fm|ly|info|blog|page|site|tech|news|wiki|uk|de|fr|nl|se|no|fi|dk|jp|cn|ca|au|us|eu|in|ru|br|es|it|ch|at|be|pl|cz';
/** A link is a whole word: it starts the word (after an opening bracket or quote at most). */
const LINK = new RegExp(String.raw`^(?:https?://\S+|www\.\S+|magnet:\?\S+|(?:[a-z0-9-]+\.)+(?:${TLDS})/\S*)$`, 'i');
const OPENERS = /^[(\[{"'<“‘]+/;

/** Drop trailing punctuation, keeping a closing bracket that has its opening pair in the link. */
function trim(url: string): string {
  let u = url.replace(/[.,;:!?'"*_”’>]+$/, '');
  for (const [open, close] of [
    ['(', ')'],
    ['[', ']'],
  ] as const) {
    while (u.endsWith(close) && u.split(open).length < u.split(close).length) u = u.slice(0, -1).replace(/[.,;:!?'"*_”’>]+$/, '');
  }
  return u;
}

export type LinkPart = { text: string; href?: string };

/**
 * Split text into plain parts and link parts. Only whole words become links,
 * so a web address inside something longer (a magnet link's tracker list,
 * an encoded URL) never turns half a word into a link.
 */
export function linkParts(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let plain = '';
  for (const piece of text.split(/(\s+)/)) {
    const lead = piece.match(OPENERS)?.[0] ?? '';
    const word = piece.slice(lead.length);
    const url = trim(word);
    if (!/\s/.test(piece) && url.includes('.') !== false && LINK.test(url) && (url.includes('.') || url.startsWith('magnet:'))) {
      plain += lead;
      if (plain) out.push({ text: plain });
      plain = '';
      out.push({ text: url, href: /^(https?:\/\/|magnet:)/i.test(url) ? url : `https://${url}` });
      plain = word.slice(url.length);
    } else plain += piece;
  }
  if (plain) out.push({ text: plain });
  return out.length ? out : [{ text }];
}

/** The same, over styled spans: spans that already link are left alone; the rest keep their style. */
export function linkifySpans<T extends { text: string; href?: string }>(spans: T[]): T[] {
  if (!spans.some((s) => !s.href && /https?:\/\/|www\.|magnet:|\.[a-z]{2,}\//i.test(s.text))) return spans;
  return spans.flatMap((s) => (s.href ? [s] : linkParts(s.text).map((p) => ({ ...s, text: p.text, ...(p.href ? { href: p.href } : {}) }))));
}
