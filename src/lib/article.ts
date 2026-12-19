import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ArticleResult } from './articleTypes';
import { readOnDevice } from './deviceReader';
import { runEngine } from './engine';
import { canFetch, fetchWithin, UA } from './net';
import { onSite, paywallFromDomain } from './paywall';
import { noteFailure } from './readerReport';
import { fromSocial, socialTarget } from './social';
import { arxivId, fromAbstract, githubTarget, waybackRaw, type GithubTarget } from './sites';
import { forgetArticle, loadArticle, loadRaw, saveArticle, type RawPage } from './storage';
import { videoEmbed } from './video';

/**
 * The reader view, made on the phone (there is no server). The app fetches
 * pages itself (no CORS on the phone) and the reader engine, a hidden WebView,
 * turns them into reader views (lib/engine). Finished views are kept on the
 * phone (lib/storage); lib/precache fetches top stories ahead of time.
 */

const cache = new Map<string, Promise<ArticleResult>>();
const done = new Map<string, ArticleResult>();
/** Story id → link, to forget a site's articles after signing in to it. */
const urls = new Map<string, string>();

/** Bumped when cached articles are forgotten, so screens load them again. */
let generation = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** After signing in to a site: load its stories again, now with the login. */
export function forgetArticlesOn(site: string) {
  for (const [id, url] of urls) {
    let host = '';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {}
    if (host && onSite(host, site)) {
      cache.delete(id);
      done.delete(id);
      forgetArticle(id);
    }
  }
  generation++;
  listeners.forEach((fn) => fn());
}

// ---------- Fetching ----------

const MAX_HTML_CHARS = 5_000_000;
const MAX_PDF_BYTES = 12 * 1024 * 1024;
const PAGE_MS = 12_000;

const page = (url: string, reason: string, frameable = true, extra: object = {}): ArticleResult => ({
  kind: 'page',
  url,
  frameable,
  reason,
  leadImage: null,
  excerpt: null,
  ...extra,
});

/** Can this page be shown inside the app (no X-Frame-Options / frame-ancestors refusal)? */
function frameable(res: Response): boolean {
  const xfo = res.headers.get('x-frame-options');
  if (xfo && /deny|sameorigin/i.test(xfo)) return false;
  const fa = (res.headers.get('content-security-policy') ?? '').match(/frame-ancestors([^;]*)/i)?.[1]?.trim();
  return !(fa && fa !== '*');
}

const isPdf = (contentType: string, url: string) => /application\/pdf/i.test(contentType) || /\.pdf($|\?)/i.test(url);

/** A blob's bytes as base64 (FileReader does the work natively). */
function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error('could not read the PDF'));
    r.readAsDataURL(blob);
  });
}

export type Fetched = { kind: 'html'; page: RawPage } | { kind: 'pdf'; url: string; base64: string | null } | { kind: 'fail'; result: ArticleResult };

/** Fetch a story's page: its HTML, or a PDF's bytes, or why not. Used by the reader and by precache. */
export async function fetchPage(url: string, opts: { pdf?: boolean } = {}): Promise<Fetched> {
  if (!canFetch(url)) return { kind: 'fail', result: page(url, 'unsafe-url', false) };
  // Archive links: read the raw snapshot, not the Wayback viewer around it.
  const raw = waybackRaw(url);
  const get = () =>
    fetchWithin(raw ?? url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5' },
      timeoutMs: PAGE_MS,
    });
  let res: Response;
  try {
    res = await get();
    // The Wayback Machine rate-limits bursts: wait a moment and try once more.
    if (raw && res.status === 429) {
      await new Promise((r) => setTimeout(r, 2000));
      res = await get();
    }
  } catch (e) {
    return { kind: 'fail', result: page(url, (e as Error).name === 'TimeoutError' ? 'timeout' : 'fetch-failed') };
  }
  const finalUrl = res.url || url;
  // A redirect into a local or private address: never read or keep what came back.
  if (!canFetch(finalUrl)) return { kind: 'fail', result: page(url, 'unsafe-url', false) };
  const contentType = res.headers.get('content-type') ?? '';
  if (isPdf(contentType, finalUrl)) {
    if (!res.ok || opts.pdf === false) return { kind: 'pdf', url: finalUrl, base64: null };
    try {
      const blob = await res.blob();
      return { kind: 'pdf', url: finalUrl, base64: blob.size <= MAX_PDF_BYTES ? await base64Of(blob) : null };
    } catch {
      return { kind: 'pdf', url: finalUrl, base64: null };
    }
  }
  const canFrame = frameable(res);
  if (!res.ok) {
    const paywall = paywallFromDomain(url) ?? undefined;
    return { kind: 'fail', result: page(url, `http-${res.status}`, canFrame, paywall ? { paywall } : {}) };
  }
  if (!/html|xml/i.test(contentType)) return { kind: 'fail', result: page(url, 'not-html', canFrame) };
  const html = (await res.text()).slice(0, MAX_HTML_CHARS);
  return { kind: 'html', page: { url, finalUrl, status: res.status, contentType, canFrame, html, at: Date.now() } };
}

// ---------- Reading ----------

/** A page or PDF -> a reader view (or the page fallback). */
async function fromFetched(f: Fetched, url: string): Promise<ArticleResult> {
  if (f.kind === 'fail') return f.result;
  if (f.kind === 'pdf') {
    const a = f.base64 ? await runEngine({ kind: 'pdf', base64: f.base64, url: f.url }, 30_000) : null;
    // Damaged, encrypted, a scan, or too big: the app shows the PDF itself.
    return a ?? { kind: 'pdf', url: f.url };
  }
  const p = f.page;
  return (await runEngine({ kind: 'page', html: p.html, url: p.finalUrl, canFrame: p.canFrame })) ?? page(url, 'engine-failed', p.canFrame);
}

/** A README through GitHub's API, rendered to HTML. null: read it as a page. */
async function fromGithub(t: GithubTarget, url: string): Promise<ArticleResult | null> {
  try {
    // Without a token GitHub allows 60 calls an hour, per phone.
    const res = await fetchWithin(t.api, {
      headers: { accept: 'application/vnd.github.html+json', 'user-agent': UA, 'x-github-api-version': '2022-11-28' },
      timeoutMs: PAGE_MS,
    });
    if (!res.ok) return null; // no README, rate limited, or private
    const a = await runEngine({ kind: 'readme', html: (await res.text()).slice(0, MAX_HTML_CHARS), target: t, url });
    return a?.kind === 'article' ? a : null;
  } catch {
    return null;
  }
}

/** arXiv: the paper's HTML version if it has one, else its abstract page. Both link the PDF. */
async function fromArxiv(id: string, url: string): Promise<ArticleResult | null> {
  const pdfUrl = `https://arxiv.org/pdf/${id}`;
  const absPage = async () => {
    const f = await fetchPage(`https://arxiv.org/abs/${id}`, { pdf: false });
    return f.kind === 'html' ? runEngine({ kind: 'arxivAbs', html: f.page.html, id, url }) : null;
  };
  // The abstract page has the clean title and author list; the HTML version has the paper.
  const [html, abs] = await Promise.all([fetchPage(`https://arxiv.org/html/${id}`, { pdf: false }).then((f) => fromFetched(f, url)), absPage()]);
  const meta = abs?.kind === 'article' ? abs : null;
  // Papers without an HTML version get a short "not available" page.
  if (html.kind === 'article' && html.words >= 400)
    return { ...html, url, siteName: 'arXiv', title: meta?.title ?? html.title, byline: meta?.byline ?? null, author: undefined, blocks: fromAbstract(html.blocks), pdfUrl };
  return meta ? { ...meta, pdfUrl } : null;
}

/** Every reader for one story link, in order. */
async function read(storyId: string, url: string): Promise<ArticleResult> {
  const video = videoEmbed(url);
  if (video) return { kind: 'video', url, ...video };
  const social = socialTarget(url);
  if (social) {
    const p = await fromSocial(social, url);
    if (p) return p;
  }
  const gh = githubTarget(url);
  if (gh) {
    const a = await fromGithub(gh, url);
    if (a) return a;
  }
  const paper = arxivId(url);
  if (paper) {
    const a = await fromArxiv(paper, url);
    if (a) return a;
  }
  // Fetched ahead of time (lib/precache)? Then only the parsing is left.
  const early = await loadRaw(storyId);
  return fromFetched(early && early.url === url ? { kind: 'html', page: early } : await fetchPage(url), url);
}

/** A known paid site gets a single, user-initiated visit with the phone's session.
 * Never compare extraction lengths to decide whether a user has access. */
export function fetchArticle(storyId: string, url: string): Promise<ArticleResult> {
  const hit = cache.get(storyId);
  if (hit) return hit;
  const p = (async (): Promise<ArticleResult> => {
    // Alternative URLs can contain sensitive query strings. Keep them in memory only.
    const temporary = isTemporary(storyId);
    const known = paywallFromDomain(url);
    const kept = temporary || known ? null : await loadArticle(storyId);
    if (kept && !(kept.kind === 'article' && kept.paywall)) return kept;
    let r = known ? (await readOnDevice(url) ?? page(url, 'publisher', true, { paywall: known })) : await read(storyId, url);
    if (!known && r.kind === 'page' && !r.paywall && r.reason !== 'unsafe-url') {
      const local = await readOnDevice(url);
      if (local) r = local;
      else if (!temporary) noteFailure({ id: storyId, url, reason: r.reason });
    }
    // Let the publisher present restricted material and handle subscriber access.
    if (r.kind === 'article' && (r.paywall === 'locked' || r.paywall === 'metered'))
      r = page(url, 'publisher', true, { paywall: r.paywall, author: r.author });
    if (!temporary && !known && !(r.kind === 'article' && r.paywall)) saveArticle(storyId, r);
    return r;
  })();
  cache.set(storyId, p);
  urls.set(storyId, url);
  p.then((r) => {
    if (cache.get(storyId) !== p) return;
    done.set(storyId, r);
    listeners.forEach((fn) => fn());
  }).catch(() => { if (cache.get(storyId) === p) cache.delete(storyId); });
  return p;
}

/** What an article is kept under: its story's id, or the link of another source for that story. */
export const articleKey = (storyId: string, source: string | null) => (source ? `source:${source}` : storyId);
/** An article from another source: kept in memory only (see fetchArticle). */
export const isTemporary = (key: string) => key.startsWith('source:');

/** Stories switched to another source, and its link. */
const switched = new Map<string, string>();

export function showSource(storyId: string, source: string | null) {
  if ((switched.get(storyId) ?? null) === source) return;
  if (source) switched.set(storyId, source);
  else switched.delete(storyId);
  listeners.forEach((fn) => fn());
}

/** The article a story shows now, if it is loaded. Never starts loading it. */
export function useShownArticle(storyId: string): { key: string; article: ArticleResult | null } {
  const readKey = () => articleKey(storyId, switched.get(storyId) ?? null);
  const key = useSyncExternalStore(subscribe, readKey, readKey);
  const read = () => done.get(key) ?? null;
  return { key, article: useSyncExternalStore(subscribe, read, read) };
}

type State = { id: string; gen: number; article?: ArticleResult; error?: string };

/** The reader view for a story. `enabled` = start loading now. */
export function useArticle(storyId: string, url: string | null, enabled: boolean) {
  const [state, setState] = useState<State | null>(null);
  const gen = useSyncExternalStore(subscribe, () => generation, () => generation);
  useEffect(() => {
    if (!url || !enabled || done.has(storyId)) return;
    let live = true;
    fetchArticle(storyId, url)
      .then((article) => live && setState({ id: storyId, gen, article }))
      .catch((e: Error) => live && setState({ id: storyId, gen, error: e.message }));
    return () => {
      live = false;
    };
  }, [storyId, url, enabled, gen]);

  const cached = done.get(storyId);
  const mine = state?.id === storyId && state.gen === gen ? state : null;
  return {
    article: cached ?? mine?.article ?? null,
    error: mine?.error ?? null,
    loading: !!url && enabled && !cached && !mine,
  };
}
