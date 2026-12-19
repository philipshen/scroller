/**
 * Results from the hidden browser visit (DeviceReaderHost) come from a script
 * running inside a third-party page, which could post a message of its own. So
 * they are rebuilt from scratch here: only the fields the page reader sets,
 * only plain strings, and only web (or magnet) links and images.
 */
import type { ABlock, ArticleResult, ASpan } from './articleTypes';
import type { AuthorHint } from './authorPage';
import type { Paywall } from './paywall';

const MAX_BLOCKS = 4000;
const str = (v: unknown, max = 100_000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const web = (v: unknown): string | null => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v) ? v.slice(0, 4000) : null);
const link = (v: unknown): string | null => web(v) ?? (typeof v === 'string' && /^magnet:\?\S+$/i.test(v) ? v.slice(0, 8000) : null);
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const PAYWALLS: Paywall[] = ['locked', 'metered', 'likely'];

function spans(v: unknown): ASpan[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 2000).map((x: Record<string, unknown>) => {
    const s: ASpan = { text: str(x?.text, 20_000) };
    if (x?.b === true) s.b = true;
    if (x?.i === true) s.i = true;
    if (x?.code === true) s.code = true;
    const href = link(x?.href);
    if (href) s.href = href;
    return s;
  });
}

function block(x: Record<string, unknown>): ABlock | null {
  switch (x?.t) {
    case 'h':
      return { t: 'h', level: Math.min(6, Math.max(1, num(x.level, 2))), spans: spans(x.spans) };
    case 'p':
      return { t: 'p', spans: spans(x.spans) };
    case 'quote':
      return { t: 'quote', spans: spans(x.spans) };
    case 'li':
      return { t: 'li', ordered: x.ordered === true, n: num(x.n, 1), depth: Math.min(8, Math.max(0, num(x.depth))), spans: spans(x.spans) };
    case 'pre':
      return { t: 'pre', text: str(x.text) };
    case 'img': {
      const src = web(x.src);
      if (!src) return null;
      const ratio = num(x.ratio);
      return { t: 'img', src, alt: str(x.alt, 500), ...(x.caption ? { caption: str(x.caption, 2000) } : {}), ...(ratio > 0 ? { ratio } : {}) };
    }
    case 'hr':
      return { t: 'hr' };
    default:
      return null;
  }
}

/** The author the page names: plain strings, web links only. */
function author(v: unknown): AuthorHint | null {
  const a = v as Record<string, unknown> | null | undefined;
  const name = str(a?.name, 60).trim();
  if (!a || !name) return null;
  const out: AuthorHint = { name };
  if (a.org === true) out.org = true;
  const url = web(a.url);
  if (url) out.url = url;
  const image = web(a.image);
  if (image?.startsWith('https:')) out.image = image;
  if (a.role) out.role = str(a.role, 80);
  if (a.bio) out.bio = str(a.bio, 1500);
  if (Array.isArray(a.others)) out.others = a.others.slice(0, 20).map((x) => str(x, 60)).filter(Boolean);
  if (Array.isArray(a.links))
    out.links = a.links.slice(0, 5).flatMap((l: Record<string, unknown>) => {
      const href = web(l?.url);
      return href ? [{ label: str(l?.label, 30), url: href }] : [];
    });
  return out;
}

/** A page reader result, rebuilt; null if it is not a usable article. */
export function cleanArticle(raw: unknown): ArticleResult | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || r.kind !== 'article') return null;
  const url = web(r.url);
  if (!url || !Array.isArray(r.blocks)) return null;
  const blocks = r.blocks
    .slice(0, MAX_BLOCKS)
    .map((b) => block(b as Record<string, unknown>))
    .filter((b): b is ABlock => b !== null);
  const paywall = PAYWALLS.find((p) => p === r.paywall);
  const by = author(r.author);
  return {
    kind: 'article',
    url,
    title: str(r.title, 1000),
    byline: r.byline ? str(r.byline, 500) : null,
    siteName: r.siteName ? str(r.siteName, 200) : null,
    leadImage: web(r.leadImage),
    excerpt: str(r.excerpt, 2000),
    words: Math.max(0, Math.round(num(r.words))),
    minutes: Math.max(1, Math.round(num(r.minutes, 1))),
    blocks,
    ...(by ? { author: by } : {}),
    ...(paywall ? { paywall } : {}),
  };
}
