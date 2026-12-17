/**
 * Readers for sources that general extraction handles badly but that are
 * common on Hacker News. Pure functions: URL matching (used by the app) and
 * HTML -> article (run by the reader engine, lib/engine). The HTML parser is
 * passed in: the phone's hidden WebView uses DOMParser, tests use linkedom.
 */
import type { ABlock, ArticleResult } from './articleTypes.ts';
import { buildArticle, countWords } from './blocks.ts';

/** HTML text -> a Document. */
export type ParseHtml = (html: string) => Document;

// ---------- GitHub ----------

/** github.com paths that are not repositories. */
const NOT_OWNERS = new Set([
  'about', 'apps', 'collections', 'customer-stories', 'enterprise', 'events', 'explore', 'features', 'login', 'marketplace',
  'new', 'notifications', 'orgs', 'organizations', 'pricing', 'readme', 'search', 'security', 'settings', 'site', 'sponsors',
  'team', 'topics', 'trending', 'users',
]);

export type GithubTarget = {
  owner: string;
  repo: string;
  /** API URL that returns the rendered Markdown */
  api: string;
  /** Base for relative links and for relative images */
  linkBase: string;
  rawBase: string;
};

/**
 * A repository home page (its README), a /tree/<ref> page (that folder's
 * README), or a /blob/<ref>/<file>.md page. Anything else (issues, code,
 * pull requests) is left to general extraction.
 */
export function githubTarget(url: string): GithubTarget | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== 'github.com' && u.hostname !== 'www.github.com') return null;
  const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length < 2) return null;
  const [owner, rawRepo, kind, ref, ...rest] = parts;
  const repo = rawRepo.replace(/\.git$/, '');
  if (NOT_OWNERS.has(owner.toLowerCase()) || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const enc = (p: string[]) => p.map(encodeURIComponent).join('/');
  if (!kind) {
    return { owner, repo, api: `${api}/readme`, linkBase: `https://github.com/${owner}/${repo}/blob/HEAD/`, rawBase: `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/` };
  }
  if (kind === 'tree' && ref) {
    const dir = rest.length ? `${enc(rest)}/` : '';
    return {
      owner,
      repo,
      api: `${api}/readme/${enc(rest)}?ref=${encodeURIComponent(ref)}`,
      linkBase: `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(ref)}/${dir}`,
      rawBase: `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${dir}`,
    };
  }
  if (kind === 'blob' && ref && rest.length && /\.(md|markdown|mdx|rst|org|adoc|txt)$|^readme$/i.test(rest[rest.length - 1])) {
    const dir = rest.length > 1 ? `${enc(rest.slice(0, -1))}/` : '';
    return {
      owner,
      repo,
      api: `${api}/contents/${enc(rest)}?ref=${encodeURIComponent(ref)}`,
      linkBase: `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(ref)}/${dir}`,
      rawBase: `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${dir}`,
    };
  }
  return null;
}

/** Status badges (build, coverage, version) say nothing in a reader. */
const BADGE = /shields\.io|badgen\.net|badge\.fury|\/badge(s)?[/.?]|badge\.svg|travis-ci\.(com|org)|circleci\.com|codecov\.io|coveralls\.io|readthedocs\.org\/projects\/.*\/badge|img\.shields|pepy\.tech|deepwiki\.com\/badge/i;

/** GitHub's rendered README HTML -> an article. */
export function readmeToArticle(html: string, t: GithubTarget, url: string, parse: ParseHtml): ArticleResult {
  const document = parse(`<!doctype html><html><body>${html}</body></html>`);
  const body = document.body;
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const src = img.getAttribute('data-canonical-src') ?? img.getAttribute('src') ?? '';
    if (BADGE.test(src)) {
      // Drop the badge, and its link if the link held nothing else.
      const a = img.closest('a');
      img.remove();
      if (a && !a.textContent?.trim() && !a.querySelector('img')) a.remove();
      continue;
    }
    // Relative images live in the raw files, not on the HTML pages.
    if (src && !/^[a-z]+:|^\/\//i.test(src)) img.setAttribute('src', new URL(src, src.startsWith('/') ? 'https://github.com' : t.rawBase).href);
  }
  // Heading anchors ("#") are noise.
  for (const a of Array.from(body.querySelectorAll('a.anchor, a[aria-hidden="true"]'))) a.remove();
  // Relative links point at files in the repo.
  for (const a of Array.from(body.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    if (href && !/^[a-z]+:|^\/\/|^#/i.test(href)) a.setAttribute('href', new URL(href, href.startsWith('/') ? 'https://github.com' : t.linkBase).href);
  }
  const out = buildArticle(
    { title: `${t.owner}/${t.repo}`, byline: t.owner, siteName: 'GitHub', textContent: body.textContent, root: body as unknown as Node },
    { leadImage: null, description: null, siteName: 'GitHub' },
    url,
    false,
  );
  // A plain-text README comes back as one <pre>: make it paragraphs.
  if (out.kind === 'article' && out.blocks.length === 1 && out.blocks[0].t === 'pre') out.blocks = textToBlocks(out.blocks[0].text);
  return out;
}

/** Plain text -> paragraphs, with "Title\n=====" underlined headings and "* item" lists. */
export function textToBlocks(text: string): ABlock[] {
  const blocks: ABlock[] = [];
  for (const chunk of text.split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    if (lines.length >= 2 && /^(=+|-+)$/.test(lines[1].trim())) {
      blocks.push({ t: 'h', level: lines[1].trim()[0] === '=' ? 2 : 3, spans: [{ text: lines[0].trim() }] });
      lines.splice(0, 2);
      if (!lines.length) continue;
    }
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l) || /^\s{2,}\S/.test(l))) {
      let n = 1;
      let item = '';
      const push = () => {
        if (item) blocks.push({ t: 'li', ordered: false, n: n++, depth: 0, spans: [{ text: item }] });
        item = '';
      };
      for (const l of lines) {
        if (/^\s*[-*•]\s+/.test(l)) {
          push();
          item = l.replace(/^\s*[-*•]\s+/, '');
        } else item += ` ${l.trim()}`;
      }
      push();
    } else if (lines.some((l) => /^\s{4,}|\t/.test(l)) && lines.every((l) => /^\s{4,}|\t/.test(l))) {
      blocks.push({ t: 'pre', text: lines.join('\n') });
    } else blocks.push({ t: 'p', spans: [{ text: lines.map((l) => l.trim()).join(' ') }] });
  }
  return blocks;
}

// ---------- arXiv ----------

/** The paper id (with version, if any) of an arxiv.org abs / pdf / html link. */
export function arxivId(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^(www\.|export\.)?arxiv\.org$/.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:abs|pdf|html)\/((?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7})|(?:\d{4}\.\d{4,5}))(v\d+)?(?:\.pdf)?\/?$/i);
  return m ? m[1] + (m[2] ?? '') : null;
}

/**
 * arXiv's HTML papers open with authors, affiliations, and footnote marks.
 * Start at the abstract when there is one near the top.
 */
export function fromAbstract(blocks: ABlock[]): ABlock[] {
  const i = blocks.slice(0, 25).findIndex((b) => b.t === 'h' && /^abstract\.?$/i.test(b.spans.map((s) => s.text).join('').trim()));
  if (i < 0) return blocks;
  return [{ t: 'h', level: 2, spans: [{ text: 'Abstract' }] }, ...blocks.slice(i + 1)];
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The abstract page -> a short article: title, authors, abstract, and a link to the full paper. */
export function arxivAbsToArticle(html: string, id: string, url: string, parse: ParseHtml): Extract<ArticleResult, { kind: 'article' }> | null {
  const document = parse(html);
  const title = clean(document.querySelector('h1.title')?.textContent).replace(/^Title:\s*/i, '');
  const authors = Array.from(document.querySelectorAll('.authors a')).map((a) => clean(a.textContent));
  const absEl = document.querySelector('blockquote.abstract');
  if (!title || !absEl) return null;
  absEl.querySelector('.descriptor')?.remove();
  const paras = (absEl.textContent ?? '')
    .split(/\n\s*\n/)
    .map(clean)
    .filter(Boolean);
  if (!paras.length) return null;
  const pdf = `https://arxiv.org/pdf/${id}`;
  const blocks: ABlock[] = [
    { t: 'h', level: 2, spans: [{ text: 'Abstract' }] },
    ...paras.map((p): ABlock => ({ t: 'p', spans: [{ text: p }] })),
    { t: 'p', spans: [{ text: 'Read the full paper (PDF)', href: pdf }] },
  ];
  const words = paras.reduce((n, p) => n + countWords(p), 0);
  const byline = authors.length > 4 ? `${authors.slice(0, 3).join(', ')}, and ${authors.length - 3} others` : authors.join(', ');
  return {
    kind: 'article',
    url,
    title,
    byline: byline || null,
    siteName: 'arXiv',
    leadImage: null,
    excerpt: paras.join('\n\n').slice(0, 700),
    words,
    minutes: Math.max(1, Math.round(words / 230)),
    blocks,
  };
}

// ---------- Wayback Machine ----------

/**
 * A web.archive.org snapshot link → the raw snapshot (`<timestamp>id_`): the
 * page as it was archived, without the Wayback toolbar and its rewritten
 * links, in one request. Null for any other URL.
 */
export function waybackRaw(url: string): string | null {
  const m = /^https?:\/\/web\.archive\.org\/web\/(\d{1,14})(?:[a-z]{2}_)?\/(.+)$/i.exec(url);
  return m ? `https://web.archive.org/web/${m[1]}id_/${m[2]}` : null;
}
