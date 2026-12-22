import { domainOf } from '../reco/features.ts';
import type { Story, StoryKind } from '../reco/types.ts';
import { fetchWithin } from './net.ts';

const ALGOLIA = 'https://hn.algolia.com/api/v1';
const FIREBASE = 'https://hacker-news.firebaseio.com/v0';

type AlgoliaHit = {
  objectID: string;
  title: string | null;
  url: string | null;
  author: string;
  points: number | null;
  num_comments: number | null;
  created_at_i: number;
  story_text: string | null;
  _tags: string[];
};

function kindOf(hit: AlgoliaHit): StoryKind {
  if (hit._tags.includes('show_hn')) return 'show';
  if (hit._tags.includes('ask_hn')) return 'ask';
  if (/^launch hn/i.test(hit.title ?? '')) return 'launch';
  if (hit._tags.includes('job')) return 'job';
  return 'story';
}

function toStory(hit: AlgoliaHit): Story | null {
  if (!hit.title) return null;
  return {
    id: hit.objectID,
    title: hit.title,
    url: hit.url || null,
    domain: domainOf(hit.url),
    points: hit.points ?? 0,
    comments: hit.num_comments ?? 0,
    author: hit.author,
    time: hit.created_at_i,
    text: hit.story_text || null,
    kind: kindOf(hit),
  };
}

async function getJson<T>(url: string, signal?: AbortSignal, timeoutMs = 20_000): Promise<T> {
  // A time limit: a request that stalls (a weak connection, a slow API) fails
  // instead of leaving a spinner up for good.
  const res = await fetchWithin(url, { signal, timeoutMs });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json() as Promise<T>;
}

let lastPool: Story[] = [];

/**
 * Every story posted in the last `windowHours` with at least `minPoints`.
 * Algolia caps a page at 1000 hits, so we ask for 12-hour slices in parallel.
 */
export async function fetchPool(windowHours: number, minPoints: number, signal?: AbortSignal): Promise<Story[]> {
  const now = Math.floor(Date.now() / 1000);
  const slice = 12 * 3600;
  const slices = Math.ceil((windowHours * 3600) / slice);
  // A week of everything is a lot; raise the floor a little for long windows.
  const floor = Math.max(minPoints, windowHours > 72 ? 10 : 2);
  const requests = Array.from({ length: slices }, (_, k) => {
    const to = now - k * slice;
    const from = to - slice;
    const params = new URLSearchParams({
      tags: 'story',
      numericFilters: `created_at_i>${from},created_at_i<=${to},points>=${floor}`,
      hitsPerPage: '1000',
      attributesToRetrieve: 'title,url,author,points,num_comments,created_at_i,story_text,_tags',
      attributesToHighlight: '',
    });
    return getJson<{ hits: AlgoliaHit[] }>(`${ALGOLIA}/search_by_date?${params}`, signal);
  });
  const [pages, top] = await Promise.all([
    Promise.all(requests),
    getJson<number[]>(`${FIREBASE}/topstories.json`, signal).catch(() => [] as number[]),
  ]);
  const rank = new Map(top.map((id, i) => [String(id), i + 1]));
  const byId = new Map<string, Story>();
  for (const page of pages)
    for (const hit of page.hits) {
      const s = toStory(hit);
      if (!s) continue;
      const r = rank.get(s.id);
      byId.set(s.id, r ? { ...s, hnRank: r } : s);
    }
  lastPool = [...byId.values()];
  return lastPool;
}

// ---------- Search ----------

/**
 * Hacker News search (Algolia's HN Search API): stories matching `query`,
 * by relevance or newest first.
 */
export async function searchStories(query: string, sort: 'relevance' | 'new', signal?: AbortSignal): Promise<Story[]> {
  const params = new URLSearchParams({
    query,
    tags: 'story',
    hitsPerPage: '40',
    attributesToRetrieve: 'title,url,author,points,num_comments,created_at_i,story_text,_tags',
    attributesToHighlight: '',
  });
  const page = await getJson<{ hits: AlgoliaHit[] }>(`${ALGOLIA}/${sort === 'new' ? 'search_by_date' : 'search'}?${params}`, signal);
  return page.hits.map(toStory).filter((s): s is Story => s !== null);
}

// ---------- One story by id ----------

type FirebaseItem = {
  id: number;
  type?: 'story' | 'comment' | 'job' | 'poll' | 'pollopt';
  by?: string;
  time?: number;
  title?: string;
  url?: string;
  text?: string;
  score?: number;
  descendants?: number;
  parent?: number;
  dead?: boolean;
  deleted?: boolean;
};

/**
 * The story behind an HN item id (a link like news.ycombinator.com/item?id=…).
 * A comment's id leads up to its story. null if there is none.
 */
export async function fetchStoryById(id: string): Promise<Story | null> {
  let item = await getJson<FirebaseItem | null>(`${FIREBASE}/item/${id}.json`);
  // A comment: climb to its story (threads are rarely deeper than this).
  for (let hops = 0; item && item.type === 'comment' && item.parent && hops < 40; hops++)
    item = await getJson<FirebaseItem | null>(`${FIREBASE}/item/${item.parent}.json`);
  if (!item || item.deleted || !item.title || (item.type !== 'story' && item.type !== 'job' && item.type !== 'poll')) return null;
  const title = item.title;
  const kind: StoryKind = item.type === 'job'
    ? 'job'
    : /^show hn/i.test(title)
      ? 'show'
      : /^ask hn/i.test(title)
        ? 'ask'
        : /^launch hn/i.test(title)
          ? 'launch'
          : 'story';
  return {
    id: String(item.id),
    title,
    url: item.url || null,
    domain: domainOf(item.url ?? null),
    points: item.score ?? 0,
    comments: item.descendants ?? 0,
    author: item.by ?? '',
    time: item.time ?? 0,
    text: item.text || null,
    kind,
  };
}

// ---------- Comments ----------

export type Comment = {
  id: string;
  author: string | null;
  time: number;
  /** Raw HN HTML; null when deleted */
  html: string | null;
  /** By a blocked user, or reported: shown empty, for its replies (see moderation) */
  hidden?: boolean;
  children: Comment[];
  /** Total replies below this comment */
  descendants: number;
};

export type Thread = { storyId: string; comments: Comment[]; total: number };

type AlgoliaItem = {
  id: number;
  author: string | null;
  text: string | null;
  created_at_i: number;
  children: AlgoliaItem[];
};

function buildComment(item: AlgoliaItem): Comment | null {
  const children = (item.children ?? [])
    .map(buildComment)
    .filter((c): c is Comment => c !== null)
    .sort((a, b) => a.time - b.time);
  if (!item.text && children.length === 0) return null;
  const descendants = children.reduce((n, c) => n + 1 + c.descendants, 0);
  return { id: String(item.id), author: item.author, time: item.created_at_i, html: item.text, children, descendants };
}

/** Threads already fetched (or on the way), with when they were fetched. */
const threadCache = new Map<string, { at: number; p: Promise<Thread> }>();
/** A thread is fetched again after this long, so new comments show up. */
const THREAD_TTL_MS = 3 * 60_000;

async function loadThread(storyId: string): Promise<Thread> {
  const [item, fb] = await Promise.all([
    // Algolia can be slow under load: one more try before giving up.
    getJson<AlgoliaItem>(`${ALGOLIA}/items/${storyId}`, undefined, 15_000).catch(() =>
      getJson<AlgoliaItem>(`${ALGOLIA}/items/${storyId}`, undefined, 20_000),
    ),
    getJson<{ kids?: number[] } | null>(`${FIREBASE}/item/${storyId}.json`, undefined, 10_000).catch(() => null),
  ]);
  const rank = new Map((fb?.kids ?? []).map((id, i) => [String(id), i]));
  const comments = (item.children ?? [])
    .map(buildComment)
    .filter((c): c is Comment => c !== null)
    .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.time - b.time);
  const total = comments.reduce((n, c) => n + 1 + c.descendants, 0);
  return { storyId, comments, total };
}

/**
 * Full comment tree in one Algolia call. Algolia does not keep HN's ranking,
 * so we also read the story's `kids` from Firebase, which is in HN rank order.
 */
export function fetchThread(storyId: string): Promise<Thread> {
  const hit = threadCache.get(storyId);
  if (hit && Date.now() - hit.at < THREAD_TTL_MS) return hit.p;
  const p = loadThread(storyId);
  const entry = { at: Date.now(), p };
  threadCache.set(storyId, entry);
  // A failure is not kept: "Try again" fetches anew.
  p.catch(() => {
    if (threadCache.get(storyId) === entry) threadCache.delete(storyId);
  });
  return p;
}

export function hnItemUrl(id: string) {
  return `https://news.ycombinator.com/item?id=${id}`;
}

/** Most recent feed snapshot. No extra network request for local source matching. */
export function currentPool() {
  return lastPool;
}
