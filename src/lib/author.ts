/**
 * Who wrote a story (the article, not the HN post): from the article's page
 * and the author's own page (lib/authorLookup), or the public profile on the
 * network it was posted on. Never from a search for a name.
 */
import { useEffect, useState } from 'react';
import type { Story } from '../reco/types';
import { BIO_RULES, bioPrompt, MIN_BIO_CHARS } from './aiText';
import { fetchPage, isTemporary } from './article';
import type { ArticleResult } from './articleTypes';
import { lookUpAuthor, type AuthorProfile } from './authorLookup';
import { cleanName, type AuthorHint, type AuthorPage } from './authorPage';
import { runEngine } from './engine';
import { htmlToPlain } from './html';
import { askModel } from './localModel';
import { canFetch, getJson } from './net';
import { githubTarget } from './sites';
import { readJson, writeJson } from './storage';

export type { AuthorProfile };

const VERSION = 1;
const DAYS = 7;
/** Look for a photo only once a story has been on screen this long. */
const DWELL_MS = 800;

type Post = Extract<ArticleResult, { kind: 'post' }>;

const profile = (name: string, rest: Partial<AuthorProfile> = {}): AuthorProfile => ({
  name,
  org: false,
  photo: null,
  role: null,
  bio: null,
  others: [],
  links: [],
  sources: [],
  ...rest,
});

/** A page about a person, fetched by the app and read by the reader engine. */
async function readPage(url: string, name: string | null): Promise<AuthorPage | null> {
  const f = await fetchPage(url, { pdf: false });
  return f.kind === 'html' ? runEngine({ kind: 'author', html: f.page.html, url: f.page.finalUrl, name }) : null;
}

/** Ask HN and other text posts: the HN user did write it. */
async function fromHn(user: string): Promise<AuthorProfile> {
  const u = await getJson<{ about?: string; karma?: number; created?: number } | null>(`https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(user)}.json`);
  const since = u?.created ? new Date(u.created * 1000).getFullYear() : null;
  return profile(user, {
    role: ['Hacker News', u?.karma != null ? `${u.karma.toLocaleString('en-US')} karma` : null, since ? `since ${since}` : null].filter(Boolean).join(' · '),
    bio: u?.about ? htmlToPlain(u.about).trim() || null : null,
    sources: [`https://news.ycombinator.com/user?id=${encodeURIComponent(user)}`],
  });
}

async function fromGithub(owner: string): Promise<AuthorProfile> {
  const u = await getJson<{ name?: string; bio?: string; type?: string; blog?: string; company?: string; location?: string; avatar_url?: string }>(
    `https://api.github.com/users/${encodeURIComponent(owner)}`,
    { accept: 'application/vnd.github+json' },
  );
  const page = `https://github.com/${owner}`;
  const blog = u?.blog ? (/^https?:\/\//i.test(u.blog) ? u.blog : `https://${u.blog}`) : null;
  return profile(u?.name || owner, {
    org: u?.type === 'Organization',
    // Works without the API too (it allows 60 calls an hour).
    photo: u?.avatar_url ?? `https://github.com/${owner}.png?size=200`,
    role: [u?.company?.replace(/^@/, ''), u?.location].filter(Boolean).join(' · ') || `@${owner}`,
    bio: u?.bio ?? null,
    links: blog ? [{ label: 'Website', url: blog }] : [],
    sources: [page],
  });
}

async function fromPost(p: Post): Promise<AuthorProfile> {
  const handle = p.handle.replace(/^@/, '');
  const base = { photo: p.avatar, role: p.handle };
  if (p.network === 'bluesky') {
    const u = await getJson<{ description?: string }>(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(handle)}`);
    return profile(p.author, { ...base, bio: u?.description ?? null, sources: [`https://bsky.app/profile/${handle}`] });
  }
  if (p.network === 'mastodon') {
    // Ask the server the post is on, never one named in its answer: that could be any address.
    if (!canFetch(p.url)) return profile(p.author, base);
    const { host } = new URL(p.url);
    const acct = handle.endsWith(`@${host}`) ? handle.slice(0, -host.length - 1) : handle;
    const u = await getJson<{ note?: string }>(`https://${host}/api/v1/accounts/lookup?acct=${encodeURIComponent(acct)}`);
    return profile(p.author, { ...base, bio: u?.note ? htmlToPlain(u.note).trim() || null : null, sources: [`https://${host}/@${acct}`] });
  }
  // X shows no bio without a login.
  return profile(p.author, { ...base, sources: [`https://x.com/${handle}`] });
}

async function fromVideo(url: string): Promise<AuthorProfile | null> {
  const api = /vimeo/i.test(url) ? 'https://vimeo.com/api/oembed.json?url=' : 'https://www.youtube.com/oembed?format=json&url=';
  const v = await getJson<{ author_name?: string; author_url?: string }>(api + encodeURIComponent(url));
  return v?.author_name ? profile(v.author_name, { role: 'Made this video', sources: v.author_url ? [v.author_url] : [] }) : null;
}

async function find(story: Story, article: ArticleResult | null): Promise<AuthorProfile | null> {
  if (!story.url) return fromHn(story.author);
  if (article?.kind === 'post') return fromPost(article);
  if (article?.kind === 'video') return fromVideo(article.url);
  // A page the reader could not show (a paywall, say) can still name its author.
  if (article?.kind === 'page' && article.author) return lookUpAuthor({ url: article.url, author: article.author }, readPage);
  if (article?.kind !== 'article') return null;
  const gh = githubTarget(article.url);
  if (gh) return fromGithub(gh.owner);
  // arXiv and PDFs have a byline, but no page data.
  return lookUpAuthor({ url: article.url, author: article.author ?? hintFrom(article) }, readPage);
}

/** arXiv and PDFs: "A, B, C, and 12 others". Anything else that is not a name is left out. */
const hintFrom = (a: Extract<ArticleResult, { kind: 'article' }>): AuthorHint | undefined => {
  const parts = (a.byline ?? '').split(/,\s*(?:and\s+)?/).map((n) => n.trim());
  const [name, ...others] = parts.map((n) => (/^\d+ others$/.test(n) ? n : cleanName(n)));
  if (!name || /^\d/.test(name)) return undefined;
  const rest = others.filter((n): n is string => !!n);
  return { name, ...(rest.length ? { others: rest } : {}) };
};

const cache = new Map<string, Promise<AuthorProfile | null>>();
const done = new Map<string, AuthorProfile | null>();

/** The author of a story's article (`key`: articleKey in lib/article), kept for a week. Null: nobody is named. */
function fetchAuthor(story: Story, key: string, article: ArticleResult | null): Promise<AuthorProfile | null> {
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async () => {
    const kept = isTemporary(key) ? null : await readJson<{ v: number; at: number; author: AuthorProfile }>('authors', key);
    if (kept?.v === VERSION && Date.now() - kept.at < DAYS * 86_400_000) return kept.author;
    const author = await find(story, article);
    // The same rule as for the article itself (fetchArticle): nothing from paywalled pages or other sources on disk.
    const paywalled = (article?.kind === 'article' || article?.kind === 'page') && !!article.paywall;
    if (author && !isTemporary(key) && !paywalled) void writeJson('authors', key, { v: VERSION, at: Date.now(), author });
    return author;
  })();
  cache.set(key, p);
  p.then((a) => done.set(key, a)).catch(() => cache.delete(key));
  return p;
}

/** What is known without asking anyone: enough for an avatar with the right initial, at once. */
function quick(story: Story, article: ArticleResult | null): AuthorProfile | null {
  if (!story.url) return profile(story.author);
  if (article?.kind === 'post') return profile(article.author, { photo: article.avatar, role: article.handle });
  if (article?.kind !== 'article' && article?.kind !== 'page') return null;
  const gh = article.kind === 'article' ? githubTarget(article.url) : null;
  if (gh) return profile(gh.owner, { photo: `https://github.com/${gh.owner}.png?size=200` });
  const hint = article.author ?? (article.kind === 'article' ? hintFrom(article) : undefined);
  return hint ? profile(hint.name, { org: !!hint.org, photo: hint.image ?? null }) : null;
}

/**
 * The author of a story: what its page says at once, then what their own page
 * adds. `loaded`: the story's article is in (or it has none to load).
 */
export function useAuthor(story: Story, key: string, article: ArticleResult | null, dwell = DWELL_MS): { author: AuthorProfile | null; loading: boolean } {
  const [, redraw] = useState(0);
  const loaded = !story.url || !!article;
  useEffect(() => {
    if (!loaded || done.has(key)) return;
    let live = true;
    const t = setTimeout(() => {
      fetchAuthor(story, key, article)
        .catch(() => void done.set(key, null))
        .finally(() => live && redraw((n) => n + 1));
    }, dwell);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [story, key, article, loaded, dwell]);
  return { author: done.get(key) ?? quick(story, article), loading: !done.has(key) };
}

const intros = new Map<string, string | null>();

/**
 * A short introduction, written by the phone's model from the source's own
 * words; null when they are short enough to read as they are.
 */
export function useIntro(key: string, author: AuthorProfile | null, on: boolean): { text: string | null; pending: boolean } {
  const [, redraw] = useState(0);
  const bio = author && !author.org && author.bio && author.bio.length >= MIN_BIO_CHARS ? author.bio : null;
  const wanted = on && !!bio;
  const name = author?.name ?? '';
  const role = author?.role ?? null;
  useEffect(() => {
    if (!wanted || !bio || intros.has(key)) return;
    const ctrl = new AbortController();
    askModel({ rules: BIO_RULES, prompt: (max) => bioPrompt(name, role, bio.slice(0, max)) }, ctrl.signal)
      .then((text) => {
        intros.set(key, text);
        redraw((n) => n + 1);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [wanted, bio, key, name, role]);
  return { text: wanted ? (intros.get(key) ?? null) : null, pending: wanted && !intros.has(key) };
}
