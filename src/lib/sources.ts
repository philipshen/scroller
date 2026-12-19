import type { Story } from '../reco/types.ts';
import type { Comment } from './hn.ts';
import { onSite, paywallFromDomain, siteOf } from './paywall.ts';
import { checkUrl } from './urlSafety.ts';

export type Source = {
  url: string;
  title: string;
  label: string;
  score: number;
  commentId?: string;
  gift?: boolean;
};

const stop = new Set(
  'the and but for from how are this that what with why into has have can its new about after over more than will you your who now using out their when was our not first'.split(
    ' ',
  ),
);
function tokens(s: string) {
  return [...new Set((s.toLowerCase().match(/[a-z0-9À-žА-я一-龥]+/g) ?? []).filter((w) => w.length >= 3 && !stop.has(w)))];
}

export function sourceQuery(title: string) {
  return tokens(title)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3)
    .join(' ');
}

export function paperId(url: string) {
  return (
    url.match(/\b10\.\d{4,9}\/[\w.()-]+/i)?.[0] ??
    (onSite(siteOf(url) ?? '', 'nature.com') && url.match(/\/articles\/([\w.-]+)/)?.[1]
      ? '10.1038/' + url.split('/articles/')[1].split(/[?#/]/)[0]
      : null)
  );
}

export function relatedStories(story: Story, pool: Iterable<Story>): Source[] {
  const words = tokens(story.title);
  if (words.length < 2) return [];
  const results: Source[] = [];
  for (const other of pool) {
    if (!other.url || story.id === other.id || Math.abs(story.time - other.time) > 30 * 86400) continue;
    const terms = tokens(other.title);
    const shared = words.filter((w) => terms.includes(w)).length;
    const overlap = (2 * shared) / (terms.length + words.length);
    if (shared < Math.min(3, words.length) || overlap < 0.45) continue;
    results.push({ url: other.url, title: other.title, score: 40 + Math.round(overlap * 40), label: 'Related HN submission' });
  }
  return results;
}

const mirrors = [
  'archive.is',
  'archive.today',
  'archive.ph',
  'archive.md',
  'archive.vn',
  'archive.fo',
  'archive.org',
  '12ft.io',
  'removepaywall.com',
  'news.ycombinator.com',
];
function sourceKey(url: string) {
  const [path, params] = url.split('#')[0].split('?');
  const query = params
    ?.split('&')
    .filter((part) => !/^(utm_|fbclid=|gclid=)/i.test(part))
    .join('&');
  return path.replace(/\/$/, '').replace('://www.', '://') + (query ? '?' + query : '');
}

export function rankSources(story: Story, candidates: Source[]) {
  const original = siteOf(story.url ?? '');
  const unique = new Map<string, Source>();
  for (const source of candidates) {
    let u: URL;
    try {
      u = checkUrl(source.url);
    } catch {
      continue;
    }
    const host = siteOf(u.href)!.replace(/\.$/, '');
    if (u.protocol !== 'https:') continue;
    if (
      !source.commentId &&
      (mirrors.some((m) => onSite(host, m)) ||
        ((host === original || paywallFromDomain(u.href)) && !(host === original && source.gift)))
    )
      continue;
    const key = sourceKey(u.href);
    if (story.url && sourceKey(story.url) === key) continue;
    const old = unique.get(key);
    const best = old && old.score >= source.score ? old : source;
    unique.set(key, { ...best, score: Math.min(110, best.score + (old ? 2 : 0)) });
  }
  return [...unique.values()].sort((a, b) => b.score - a.score).slice(0, 6);
}

function decode(s: string) {
  return s
    .replace(/&#x2f;|&#47;/gi, '/')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

export function commentSources(story: Story, comments: Comment[]) {
  const results: Source[] = [];
  const words = tokens(story.title);
  const queue = [...comments];
  for (let i = 0; i < queue.length && i < 1200; i++) {
    const c = queue[i];
    queue.push(...c.children);
    if (!c.html) continue;
    const html = c.html.slice(0, 40000);
    const plain = decode(html.replace(/<[^>]+>/g, ' '));
    const count = plain.trim().split(/\s+/).length;
    if (
      count >= 180 &&
      (/\b(full (article|text|post)|article (text|below)|copied (from|below)|pasted (here|below))\b/i.test(plain.slice(0, 300)) ||
        (count >= 400 && plain.toLowerCase().includes(story.title.toLowerCase())))
    ) {
      results.push({
        url: 'https://news.ycombinator.com/item?id=' + c.id,
        commentId: c.id,
        title: 'Comment by ' + (c.author ?? 'HN user'),
        label: 'Possible article text · Unverified',
        score: 58,
      });
    }
    for (const m of html.matchAll(/<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi)) {
      const url = decode(m[1]);
      const before = decode(
        html
          .slice(Math.max(0, m.index! - 120), m.index)
          .split(/<\/a>|<p>/i)
          .pop() ?? '',
      );
      const anchor = decode(m[2].replace(/<[^>]+>/g, '')).trim();
      const context = before + ' ' + anchor;
      const paper = /\b(paper|preprint|research study)\b/i.test(context) || onSite(siteOf(url) ?? '', 'arxiv.org');
      const gift = /\b(gift (link|article)|gifted link)\b/i.test(context) && siteOf(url) === siteOf(story.url ?? '');
      const primary =
        /\b(original (source|post|article|announcement)|press release|author['’]s (blog|post)|official announcement|primary source)\b/i.test(
          context,
        );
      const match = words.filter((w) => (url + ' ' + context).toLowerCase().includes(w)).length;
      if (
        !gift &&
        !paper &&
        !primary &&
        match < 2 &&
        !/\b(free (version|link)|also covered|other coverage|alternative source)\b/i.test(context)
      )
        continue;
      const label = gift
        ? 'Possible gift link'
        : paper
          ? 'Research linked on HN'
          : primary
            ? 'Suggested primary source'
            : 'Linked in comments';
      const title = anchor.length > 10 && !/^https?:/i.test(anchor) ? anchor.slice(0, 130) : label;
      results.push({
        url,
        title,
        label,
        gift,
        score: (gift ? 94 : primary ? 84 : paper ? 75 : 49) + Math.min(10, match * 3) + (c.author === story.author ? 4 : 0),
      });
    }
  }
  return results;
}
