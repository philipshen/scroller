/**
 * Social posts (X, Bluesky, Mastodon) as reader views. A post has no headline:
 * the app shows its author and text instead (ArticleResult kind 'post').
 * Each uses the network's public, key-free JSON; null means "read it as a page".
 */
import type { ArticleResult } from './articleTypes.ts';
import { htmlToPlain } from './html.ts';
import { canFetch, getJson as fetchJson } from './net.ts';

type Post = Extract<ArticleResult, { kind: 'post' }>;
const TIMEOUT_MS = 8000;

export type SocialTarget =
  | { network: 'x'; id: string }
  | { network: 'bluesky'; handle: string; rkey: string }
  | { network: 'mastodon'; host: string; id: string };

/** Which post a URL points at, if it is one we can read. */
export function socialTarget(url: string): SocialTarget | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www\.|mobile\.)/, '');
  if (host === 'x.com' || host === 'twitter.com') {
    const m = /^\/[^/]+\/status(?:es)?\/(\d{5,25})/.exec(u.pathname);
    return m ? { network: 'x', id: m[1] } : null;
  }
  if (host === 'bsky.app') {
    const m = /^\/profile\/([^/]+)\/post\/([a-z0-9]+)/i.exec(u.pathname);
    return m ? { network: 'bluesky', handle: m[1], rkey: m[2] } : null;
  }
  // Mastodon (and compatible servers): https://host/@user/123456789012345678
  const m = /^\/@[\w.-]+(?:@[\w.-]+)?\/(\d{15,20})\/?$/.exec(u.pathname);
  // Any host can run Mastodon: only ones the app may fetch (no local or private addresses).
  if (m && u.protocol === 'https:' && canFetch(url)) return { network: 'mastodon', host: u.host, id: m[1] };
  return null;
}

const paragraphs = (text: string) =>
  text
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');

const getJson = <T,>(url: string, headers: Record<string, string> = {}) => fetchJson<T>(url, headers, TIMEOUT_MS);

// ---------- X ----------

type Tweet = {
  text: string;
  created_at?: string;
  display_text_range?: [number, number];
  favorite_count?: number;
  conversation_count?: number;
  user: { name: string; screen_name: string; profile_image_url_https?: string };
  entities?: { urls?: { url: string; expanded_url: string }[]; media?: { url: string }[] };
  mediaDetails?: { type: string; media_url_https: string; original_info?: { width: number; height: number } }[];
  quoted_tweet?: Tweet;
};

/** Tweet text with t.co links expanded and media links dropped. */
export function tweetText(t: Pick<Tweet, 'text' | 'entities' | 'display_text_range'>): string {
  const [from, to] = t.display_text_range ?? [0, t.text.length];
  let text = Array.from(t.text).slice(from, to).join('');
  for (const u of t.entities?.urls ?? []) text = text.split(u.url).join(u.expanded_url);
  for (const m of t.entities?.media ?? []) text = text.split(m.url).join('');
  return paragraphs(text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

async function fromX(id: string, url: string): Promise<Post | null> {
  // The public embed endpoint (what embedded tweets use). The token is derived from the id.
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const t = await getJson<Tweet>(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${token}`, {
    origin: 'https://platform.twitter.com',
    referer: 'https://platform.twitter.com/',
  });
  if (!t?.user || typeof t.text !== 'string') return null;
  const text = tweetText(t);
  // A tweet that is only a link (an X Article, say) has nothing to show here: read the page instead.
  if (!text.replace(/https?:\/\/\S+/g, '').trim() && !t.mediaDetails?.length) return null;
  return {
    kind: 'post',
    url,
    network: 'x',
    author: t.user.name,
    handle: `@${t.user.screen_name}`,
    avatar: t.user.profile_image_url_https?.replace('_normal.', '_bigger.') ?? null,
    text,
    time: t.created_at ? Math.round(Date.parse(t.created_at) / 1000) : null,
    images: (t.mediaDetails ?? []).map((m) => ({
      src: m.media_url_https,
      ratio: m.original_info ? m.original_info.width / m.original_info.height : undefined,
    })),
    likes: t.favorite_count ?? null,
    replies: t.conversation_count ?? null,
    quote: t.quoted_tweet ? { author: t.quoted_tweet.user.name, handle: `@${t.quoted_tweet.user.screen_name}`, text: tweetText(t.quoted_tweet) } : null,
  };
}

// ---------- Bluesky ----------

type BskyAuthor = { handle: string; displayName?: string; avatar?: string };
type BskyPost = {
  author: BskyAuthor;
  record: { text: string; createdAt?: string };
  likeCount?: number;
  replyCount?: number;
  embed?: {
    $type: string;
    images?: { fullsize: string; aspectRatio?: { width: number; height: number } }[];
    media?: { images?: { fullsize: string; aspectRatio?: { width: number; height: number } }[] };
    record?: { author?: BskyAuthor; value?: { text?: string }; record?: { author?: BskyAuthor; value?: { text?: string } } };
  };
};

async function fromBluesky(handle: string, rkey: string, url: string): Promise<Post | null> {
  const uri = `at://${handle}/app.bsky.feed.post/${rkey}`;
  const j = await getJson<{ thread?: { post?: BskyPost } }>(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=0&parentHeight=0`,
  );
  const p = j?.thread?.post;
  if (!p) return null;
  const imgs = p.embed?.images ?? p.embed?.media?.images ?? [];
  const q = p.embed?.record?.record ?? p.embed?.record;
  return {
    kind: 'post',
    url,
    network: 'bluesky',
    author: p.author.displayName || p.author.handle,
    handle: `@${p.author.handle}`,
    avatar: p.author.avatar ?? null,
    text: paragraphs(p.record.text),
    time: p.record.createdAt ? Math.round(Date.parse(p.record.createdAt) / 1000) : null,
    images: imgs.map((i) => ({ src: i.fullsize, ratio: i.aspectRatio ? i.aspectRatio.width / i.aspectRatio.height : undefined })),
    likes: p.likeCount ?? null,
    replies: p.replyCount ?? null,
    quote: q?.author && q.value?.text ? { author: q.author.displayName || q.author.handle, handle: `@${q.author.handle}`, text: paragraphs(q.value.text) } : null,
  };
}

// ---------- Mastodon ----------

type Status = {
  content: string;
  created_at?: string;
  favourites_count?: number;
  replies_count?: number;
  account: { display_name?: string; acct: string; username: string; avatar?: string };
  media_attachments?: { type: string; url: string; meta?: { original?: { width: number; height: number } } }[];
};

async function fromMastodon(host: string, id: string, url: string): Promise<Post | null> {
  const s = await getJson<Status>(`https://${host}/api/v1/statuses/${id}`);
  if (!s?.account || typeof s.content !== 'string') return null;
  const acct = s.account.acct.includes('@') ? s.account.acct : `${s.account.acct}@${host}`;
  return {
    kind: 'post',
    url,
    network: 'mastodon',
    author: s.account.display_name || s.account.username,
    handle: `@${acct}`,
    avatar: s.account.avatar ?? null,
    text: paragraphs(htmlToPlain(s.content)),
    time: s.created_at ? Math.round(Date.parse(s.created_at) / 1000) : null,
    images: (s.media_attachments ?? [])
      .filter((m) => m.type === 'image')
      .map((m) => ({ src: m.url, ratio: m.meta?.original ? m.meta.original.width / m.meta.original.height : undefined })),
    likes: s.favourites_count ?? null,
    replies: s.replies_count ?? null,
    quote: null,
  };
}

export function fromSocial(t: SocialTarget, url: string): Promise<Post | null> {
  if (t.network === 'x') return fromX(t.id, url);
  if (t.network === 'bluesky') return fromBluesky(t.handle, t.rkey, url);
  return fromMastodon(t.host, t.id, url);
}
