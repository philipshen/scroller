import type { Story } from './types.ts';

// Small, opinionated stopword list: generic English + words that appear in
// HN titles a lot but carry no topic ("show", "new", "why", years, ...).
const STOP = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have how i if in into is it its ' +
    'just like more most my no not now of on one or our out over so than that the their them then there these ' +
    'they this to too up us use used using via vs was we what when where which who why will with without you your ' +
    'show ask hn tell launch new old get got make made makes making first last best better good bad way ways ' +
    'all any about after again against before being between both down during each few further here off once only ' +
    'other own same should some such through under until very while would yet year years day days time ' +
    'thing things people part pdf video introducing announcing based built build building want need needs ' +
    'today now still back even ever every never really much many lot big small'
  ).split(' '),
);

const PREFIX = /^(show|ask|tell|launch)\s+hn\s*[:\-–]\s*/i;

export function normalizeToken(t: string): string {
  // Cheap plural folding so "databases" and "database" share a weight.
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is'))
    return t.slice(0, -1);
  return t;
}

export function tokenize(title: string): string[] {
  const words = title
    .replace(PREFIX, '')
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .split(/[^a-z0-9+#]+/);
  const out = new Set<string>();
  for (const raw of words) {
    if (raw.length < 2 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    // Keep "c++", "c#", "go"; drop leftover punctuation-only tokens.
    if (!/[a-z]/.test(raw)) continue;
    out.add(normalizeToken(raw));
  }
  return [...out];
}

export function domainOf(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return null;
  return m[1].toLowerCase().replace(/^www\./, '');
}

// ---------- Post types ----------

const PAPER = /(^|\.)(arxiv\.org|openreview\.net|biorxiv\.org|medrxiv\.org|ssrn\.com|acm\.org|ieee\.org|nature\.com|science\.org|pnas\.org|springer\.com|sciencedirect\.com|semanticscholar\.org|aclanthology\.org|nih\.gov)$/;
const REPO = /^(github\.com|gitlab\.com|codeberg\.org|sr\.ht|git\.sr\.ht|bitbucket\.org|huggingface\.co)$/;
const VIDEO = /^(youtube\.com|youtu\.be|m\.youtube\.com|vimeo\.com|twitch\.tv)$/;
const SOCIAL = /^(x\.com|twitter\.com|mobile\.twitter\.com|bsky\.app|threads\.net|mastodon\.social|hachyderm\.io|fosstodon\.org|infosec\.exchange)$/;
const NEWS =
  /(^|\.)(nytimes\.com|wsj\.com|bloomberg\.com|reuters\.com|bbc\.co\.uk|bbc\.com|theguardian\.com|ft\.com|washingtonpost\.com|theverge\.com|arstechnica\.com|techcrunch\.com|wired\.com|cnbc\.com|apnews\.com|economist\.com|theatlantic\.com|axios\.com|404media\.co|theregister\.com|businessinsider\.com|cnn\.com|npr\.org|politico\.com|semafor\.com|nbcnews\.com|latimes\.com|newyorker\.com|vox\.com|engadget\.com|zdnet\.com|tomshardware\.com|9to5mac\.com|macrumors\.com|phys\.org|spectrum\.ieee\.org|quantamagazine\.org|lwn\.net)$/;
const BLOG = /(^|\.)(substack\.com|medium\.com|blogspot\.com|wordpress\.com|ghost\.io|github\.io|bearblog\.dev|mataroa\.blog|write\.as|hashnode\.dev|dev\.to|posthaven\.com|svbtle\.com|tumblr\.com)$|^blog\.|^(www\.)?[^.]+\.(blog|me)$/;

/** What kind of post a story is (beyond Show / Ask / Launch HN): paper, repo, video, social post, news, or blog. */
export function postType(story: Story): string | null {
  const d = story.domain;
  if (!d) return null;
  const path = story.url ? story.url.replace(/^https?:\/\/[^/]+/i, '') : '';
  if (PAPER.test(d) || /\.pdf($|\?)/i.test(path)) return 'paper';
  if (REPO.test(d)) return 'repo';
  if (VIDEO.test(d)) return 'video';
  if (SOCIAL.test(d)) return 'social';
  if (NEWS.test(d)) return 'news';
  if (BLOG.test(d) || /\/(blog|posts?|notes|essays|writing)\//i.test(path)) return 'blog';
  return null;
}

/** Post types you can boost, and the feature each one is. */
export const POST_TYPES: { label: string; feature: string }[] = [
  { label: 'Show HN', feature: 'k:show' },
  { label: 'Ask HN', feature: 'k:ask' },
  { label: 'Launch HN', feature: 'k:launch' },
  { label: 'Papers', feature: 't:paper' },
  { label: 'Blogs', feature: 't:blog' },
  { label: 'Code', feature: 't:repo' },
  { label: 'News', feature: 't:news' },
  { label: 'Videos', feature: 't:video' },
  { label: 'Social posts', feature: 't:social' },
  { label: 'Jobs', feature: 'k:job' },
];

/** Feature keys: w:<word>, d:<domain>, k:<kind> (Show / Ask / Launch HN, jobs), t:<post type>. */
export function featuresOf(story: Story): string[] {
  const f = tokenize(story.title).map((t) => 'w:' + t);
  if (story.domain) f.push('d:' + story.domain);
  if (story.kind !== 'story') f.push('k:' + story.kind);
  const t = postType(story);
  if (t) f.push('t:' + t);
  return f;
}

const TYPE_LABEL: Record<string, string> = Object.fromEntries(POST_TYPES.map((p) => [p.feature, p.label]));

export function featureLabel(key: string): string {
  const [type, value] = [key.slice(0, 1), key.slice(2)];
  if (type === 'k' || type === 't') return TYPE_LABEL[key] ?? value;
  return value;
}

export function isMuted(story: Story, muted: string[]): boolean {
  if (muted.length === 0) return false;
  const words = new Set(tokenize(story.title));
  const title = story.title.toLowerCase();
  return muted.some((m) => {
    const q = m.trim().toLowerCase();
    if (!q) return false;
    if (q.includes('.')) return !!story.domain && (story.domain === q || story.domain.endsWith('.' + q));
    if (q.includes(' ')) return title.includes(q);
    return words.has(normalizeToken(q));
  });
}
