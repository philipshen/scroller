/**
 * Who wrote a page: read from the page itself, with standard DOM calls only
 * (runs in the reader engine's WebView; tests use linkedom).
 *
 * Only what the site says about its own author is used: structured data,
 * author tags, the byline, and the author's own page on the site. The app
 * never searches the web for a name, so it cannot mix up two people who
 * share one.
 */
import { meta } from './blocks.ts';

export type AuthorLink = { label: string; url: string };

/** What an article's own page says about its author. */
export type AuthorHint = {
  name: string;
  /** A newsroom, a company, or a team, not a person */
  org?: true;
  /** Their page (an author page on the site, or their own site) */
  url?: string;
  image?: string;
  role?: string;
  bio?: string;
  /** The other authors */
  others?: string[];
  links?: AuthorLink[];
};

/** What an author page, a home page, or an About page says about a person. */
export type AuthorPage = {
  name: string | null;
  image: string | null;
  role: string | null;
  bio: string | null;
  links: AuthorLink[];
  /** The site's own "About" page, if this page links one */
  about: string | null;
};

const MAX_BIO = 1500;
const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** "José Núñez" and "jose nunez" are the same name. */
const fold = (s: string) =>
  tidy(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function webUrl(src: unknown, base: string): string | undefined {
  if (typeof src !== 'string' || !src.trim()) return undefined;
  try {
    const u = new URL(src.trim(), base);
    return /^https?:$/.test(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** A picture the app can show: https, and not an SVG or an inline image. */
function photoUrl(src: unknown, base: string): string | undefined {
  const u = webUrl(src, base)?.replace(/^http:/, 'https:');
  return u && !NOT_A_PHOTO.test(u) ? u : undefined;
}
const NOT_A_PHOTO = /\.svg($|\?)|logo|sprite|placeholder|blank\.|spacer|badge|favicon|1x1|pixel|transparent|analytics|collect\?|matomo|piwik|beacon|[?&]dimension\d/i;

// ---------- Names ----------

const ORG = /\b(staff|team|editors?|editorial|newsroom|desk|press|inc|llc|ltd|foundation|reuters|bloomberg|news|contributors?|authors|blog|labs?|university|institute|magazine|agency|agencias?|redacci[oó]n|afp|associated press|community|project|developers|website)\b\.?/i;
const NOT_A_NAME = /^(admin|administrator|author|anonymous|guest|unknown|user|root|editor|webmaster|none|null|undefined|posted|written|about|home)$/i;

/** One author's name from a tag or a byline, or null when it is not one. */
export function cleanName(raw: string | null | undefined): string | null {
  let s = tidy(raw)
    .replace(/^(written |posted |published |story |words )?by:?\s+/i, '')
    .replace(/\s*[|·•–—(].*$/, '')
    // "Jane Doe, Staff Writer", "Jane Doe 3 days ago", "Jane Doe December 3, 2026"
    .replace(/,.*$/, '')
    .replace(/\s+(on\s+)?(\d|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d).*$/i, '')
    .trim();
  if (/\S+@\S+\.\S+/.test(s) || /https?:|www\.|\//i.test(s)) return null;
  s = s.replace(/^@/, '');
  if (s.length < 2 || s.length > 60 || s.split(' ').length > 6) return null;
  // "40 GPU cores", "Version 2 released": a spec or a heading, not a person (a handle like "user42" is fine).
  if (NOT_A_NAME.test(s) || !/\p{L}/u.test(s) || /^\d/.test(s) || (/\d/.test(s) && s.includes(' '))) return null;
  return s;
}

/** "A, B and C" → each name. "Jane Doe, Staff Writer" → just Jane Doe. */
export function splitByline(raw: string | null | undefined): string[] {
  const s = tidy(raw).replace(/^(written |posted )?by:?\s+/i, '');
  const parts = s.split(/\s+(?:and|&)\s+|;|\s*,\s*(?:and\s+)?/i).filter(Boolean);
  const names = parts.map(cleanName).filter((n): n is string => !!n);
  // After a comma, only something that looks like a full name counts as another author.
  return names.filter((n, i) => i === 0 || (/^\p{Lu}\S*(\s+\S+)+$/u.test(n) && !/\b(writer|reporter|editor|correspondent|contributor|director|engineer|professor|founder|ceo|cto|phd)\b/i.test(n)));
}

/** "www.jane-doe.com" → "jane-doe" */
function hostWord(url: string): string {
  try {
    return new URL(url).hostname.split('.').slice(-2)[0];
  } catch {
    return '';
  }
}

export const sameName = (a: string, b: string) => fold(a) === fold(b);

// ---------- Structured data ----------

type Ld = Record<string, unknown>;

/** Every JSON-LD object on the page, and a lookup by @id. */
function ldObjects(doc: Document): { all: Ld[]; byId: Map<string, Ld> } {
  const all: Ld[] = [];
  const byId = new Map<string, Ld>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 8 || all.length > 500) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const o = v as Ld;
    all.push(o);
    const id = o['@id'];
    // The fullest object with an id wins over bare references to it.
    if (typeof id === 'string' && Object.keys(o).length > Object.keys(byId.get(id) ?? {}).length) byId.set(id, o);
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      walk(JSON.parse(s.textContent ?? ''), 0);
    } catch {
      // Broken JSON-LD is common; ignore it.
    }
  }
  return { all, byId };
}

const typeOf = (o: Ld) => [o['@type']].flat().join(' ');
const list = (v: unknown): unknown[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v: unknown): string | undefined => (typeof v === 'string' && tidy(v.replace(/<[^>]+>/g, ' '))) || undefined;

function ldImage(v: unknown, base: string): string | undefined {
  const first = list(v)[0];
  if (typeof first === 'string') return photoUrl(first, base);
  const o = first as Ld | undefined;
  return o ? photoUrl(o.url ?? o.contentUrl, base) : undefined;
}

function ldPerson(o: Ld, base: string): AuthorHint | null {
  const name = cleanName(text(o.name));
  if (!name) return null;
  const org = /Organization|Corporation/.test(typeOf(o));
  const bio = text(o.description);
  return {
    name,
    ...(org ? { org: true as const } : {}),
    url: webUrl(o.url, base),
    image: ldImage(o.image, base),
    role: text(o.jobTitle)?.slice(0, 80),
    bio: bio && bio.length >= 40 ? bio.slice(0, MAX_BIO) : undefined,
    links: profileLinks(list(o.sameAs), base),
  };
}

// ---------- Links ----------

const NETWORKS: [RegExp, string][] = [
  [/^(x|twitter)\.com$/, 'X'],
  [/^bsky\.app$/, 'Bluesky'],
  [/^github\.com$/, 'GitHub'],
  [/^([a-z]+\.)?linkedin\.com$/, 'LinkedIn'],
  [/^youtube\.com$/, 'YouTube'],
  [/^instagram\.com$/, 'Instagram'],
  [/^threads\.(net|com)$/, 'Threads'],
  [/^facebook\.com$/, 'Facebook'],
  [/^orcid\.org$/, 'ORCID'],
  [/^scholar\.google\.[a-z.]+$/, 'Google Scholar'],
];

/** The network a profile link is on; null for an ordinary site. */
export function networkOf(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    for (const [re, label] of NETWORKS) if (re.test(host)) return u.pathname.length > 1 || u.search ? label : null;
    if (/^\/@[\w.-]+\/?$/.test(u.pathname) && !/medium\.com$/.test(host)) return 'Mastodon';
  } catch {}
  return null;
}

/** Profiles on known networks, one per network. */
function profileLinks(urls: unknown[], base: string): AuthorLink[] {
  const out: AuthorLink[] = [];
  for (const raw of urls) {
    const url = webUrl(raw, base);
    const label = url && networkOf(url);
    // Share buttons point at the same sites: not a profile.
    if (!url || !label || /\/(share|sharer|intent|shareArticle|sharing)\b/i.test(url)) continue;
    if (!out.some((l) => l.label === label)) out.push({ label, url });
  }
  return out.slice(0, 5);
}

// ---------- Pictures and bios in the page ----------

const AUTHORISH = /author|byline|avatar|bio\b|profile|headshot|h-card|u-photo|contributor/i;

const marks = (e: Element) => `${e.getAttribute('class') ?? ''} ${e.getAttribute('id') ?? ''}`;

/** Inside the comments, or replies from other sites: other people's names and faces. */
function inComments(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) if (e.tagName !== 'BODY' && e.tagName !== 'HTML' && /comment|webmention|mention|repl(y|ies)|respond|disqus/i.test(marks(e))) return true;
  return false;
}

/** The author box around an element: up to four levels up. */
function authorBox(el: Element): Element | null {
  let found: Element | null = null;
  let e: Element | null = el;
  for (let i = 0; e && i < 4 && e.tagName !== 'BODY'; i++, e = e.parentElement) if (AUTHORISH.test(marks(e))) found = e;
  return found;
}

const PORTRAIT = /avatar|portrait|headshot|bio-?photo|profile|\/me\.(jpe?g|png|webp)/i;

/**
 * The author's photo: its alt text names them, or it is in an author box that
 * does. `owner`: this is their own site, so a picture called avatar.jpg counts
 * too. When unsure, none: a wrong face is worse than no face.
 */
function findPhoto(doc: Document, base: string, name: string | null, owner = false): string | undefined {
  const who = name ? fold(name) : null;
  let boxed: string | undefined;
  for (const img of Array.from(doc.querySelectorAll('img')).slice(0, 300)) {
    const src = photoUrl(img.getAttribute('data-src') || img.getAttribute('src'), base);
    if (!src) continue;
    const w = Number(img.getAttribute('width') ?? 0);
    const h = Number(img.getAttribute('height') ?? 0);
    // Wide pictures are banners, not portraits.
    if (w && h && (w / h > 1.8 || h / w > 2.2)) continue;
    const alt = fold(img.getAttribute('alt') ?? '');
    if (w === 1 || h === 1 || inComments(img)) continue;
    if (who && alt.includes(who) && alt.length < who.length + 40) return src;
    if (boxed || !who) continue;
    const box = authorBox(img);
    const named = !!box && fold(box.parentElement?.textContent ?? box.textContent ?? '').slice(0, 2000).includes(who);
    if (named || (owner && PORTRAIT.test(src))) boxed = src;
  }
  return boxed;
}

const BIO = '[class*="author-bio"], [class*="author_bio"], [class*="authorBio"], [class*="AuthorBio"], [class*="author__bio"], [class*="bio__"], [class*="author-description"], [class*="author-info__desc"], .p-note, [itemprop="description"][class*="author"], .bio';

function findBio(doc: Document): string | undefined {
  for (const el of Array.from(doc.querySelectorAll(BIO)).slice(0, 5)) {
    // A whole page marked "bio" (its menus too) is not a bio.
    if (el.tagName === 'BODY' || el.querySelector('nav, header, footer, script') || inComments(el)) continue;
    const t = tidy(el.textContent);
    if (t.length >= 40 && t.length < 4000) return t.slice(0, MAX_BIO);
  }
  return undefined;
}

// ---------- The article's page ----------

function namesFromTags(doc: Document): string[] {
  const papers = Array.from(doc.querySelectorAll('meta[name="citation_author"]')).map((m) => cleanName(flip(m.getAttribute('content'))));
  if (papers.some(Boolean)) return papers.filter((n): n is string => !!n);
  for (const key of ['author', 'article:author', 'parsely-author', 'sailthru.author', 'byl', 'dc.creator', 'DC.creator']) {
    const names = splitByline(meta(doc, key));
    if (names.length) return names;
  }
  return [];
}

/** "Doe, Jane" (citation tags) → "Jane Doe". */
const flip = (s: string | null) => (s && /^[^,]+,[^,]+$/.test(s) ? s.split(',').reverse().join(' ').trim() : s);

function nameFromMarkup(doc: Document): string[] {
  for (const sel of ['.p-author .p-name', '.p-author', '[itemprop="author"] [itemprop="name"]', '[itemprop="author"]', 'a[rel~="author"]']) {
    const el = Array.from(doc.querySelectorAll(sel)).find((e) => !inComments(e));
    const names = splitByline(el?.getAttribute('content') || el?.textContent);
    if (names.length) return names;
  }
  // A plain "By Jane Doe" line.
  for (const el of Array.from(doc.querySelectorAll('[class*="yline"]')).slice(0, 5)) {
    const t = tidy(el.textContent);
    if (t.length > 120 || !/^(written )?by /i.test(t) || inComments(el)) continue;
    const names = splitByline(t);
    if (names.length) return names;
  }
  return [];
}

/** The link on an author's name, or one marked as the author's. */
function authorUrl(doc: Document, base: string, name: string): string | undefined {
  const here = base.replace(/[#?].*$/, '').replace(/\/$/, '');
  let home = '';
  try {
    home = new URL(base).origin;
  } catch {}
  for (const a of Array.from(doc.querySelectorAll('a[href]')).slice(0, 3000)) {
    const marked = /(^|\s)author(\s|$)/.test(a.getAttribute('rel') ?? '');
    const label = cleanName(a.textContent);
    if (!marked && !(label && sameName(label, name))) continue;
    const url = webUrl(a.getAttribute('href'), base)?.replace(/#.*$/, '');
    if (url && url.replace(/\/$/, '') !== here && url.replace(/\/$/, '') !== home) return url;
  }
  return undefined;
}

/**
 * The author of an article, from its own page. Call before Readability changes
 * the document. `byline` is Readability's guess, used when the page names
 * nobody. Null: the page does not say.
 */
export function authorOf(doc: Document, url: string, byline: string | null = null): AuthorHint | null {
  const { all, byId } = ldObjects(doc);
  // A one-word name that is also the site's name is the company ("Anthropic"); a
  // full name is a personal site ("Jane Doe" on janedoe.com).
  const site = [fold(meta(doc, 'og:site_name', 'application-name') ?? ''), hostWord(url)];
  let people: AuthorHint[] = [];
  for (const o of all) {
    if (!/Article|BlogPosting|Report|ScholarlyArticle/.test(typeOf(o)) || !o.author) continue;
    people = list(o.author)
      .map((a) => (typeof a === 'string' ? { name: a } : ((byId.get(String((a as Ld)?.['@id'])) ?? a) as Ld)))
      .map((a) => ldPerson(a, url))
      .filter((a): a is AuthorHint => !!a);
    if (people.length) break;
  }
  const isOrg = (n: string) => ORG.test(n) || (!n.includes(' ') && site.includes(fold(n)));
  // A page often lists the publisher as the author in its data and the person in its byline.
  if (!people.some((p) => !p.org && !isOrg(p.name))) {
    for (const names of [namesFromTags(doc), nameFromMarkup(doc), splitByline(byline)]) {
      const real = names.filter((n) => !isOrg(n));
      if (real.length) {
        people = real.map((name) => ({ name }));
        break;
      }
      if (!people.length) people = names.map((name) => ({ name }));
    }
  }
  const first = people.find((p) => !p.org && !isOrg(p.name)) ?? people[0];
  if (!first) return null;
  const org = !!first.org || isOrg(first.name);
  const others = people.filter((p) => p !== first && !sameName(p.name, first.name)).map((p) => p.name);
  const hint: AuthorHint = {
    ...first,
    url: first.url && first.url.replace(/\/$/, '') !== url.replace(/\/$/, '') ? first.url : authorUrl(doc, url, first.name),
    image: first.image ?? (org ? undefined : findPhoto(doc, url, first.name)),
    bio: first.bio ?? (org || others.length ? undefined : findBio(doc)),
    links: first.links ?? [],
  };
  if (org) hint.org = true;
  if (others.length) hint.others = others.slice(0, 20);
  for (const k of Object.keys(hint) as (keyof AuthorHint)[]) if (hint[k] === undefined || (k === 'links' && !hint.links?.length)) delete hint[k];
  return hint;
}

// ---------- The author's page, a home page, or an About page ----------

const FIRST_PERSON = /\b(my name is|I(['’]m| am) (an?|the|currently|based)\b|I work (at|on|as|in|for)\b|I write about|I live in|I build\b)/i;

/**
 * The owner of a personal site, when its posts are not signed: named by the
 * site's own data, its contact card, its author tag, "I'm Jane Doe", or its title.
 */
function ownerOf(doc: Document, url: string, all: Ld[], byId: Map<string, Ld>): string | null {
  for (const o of all) {
    if (!/WebSite|Blog|ProfilePage|WebPage/.test(typeOf(o))) continue;
    for (const raw of [o.mainEntity, o.author, o.creator, o.publisher].flatMap(list)) {
      const p = (byId.get(String((raw as Ld)?.['@id'])) ?? raw) as Ld;
      const name = p && /Person/.test(typeOf(p)) ? cleanName(text(p.name)) : null;
      if (name) return name;
    }
  }
  const cards = Array.from(doc.querySelectorAll('.h-card .p-name, .h-card.p-name, .h-card.p-author'));
  const card = cleanName(cards.find((e) => !inComments(e))?.textContent);
  if (card) return card;
  const tag = splitByline(meta(doc, 'author'))[0];
  if (tag && !ORG.test(tag) && fold(tag) !== hostWord(url)) return tag;
  const host = hostWord(url);
  for (const el of Array.from(doc.querySelectorAll('p, h1, h2, h3')).slice(0, 80)) {
    const m = /(?:\bI['’]m|\bI am|\b[Mm]y name is)\s+(\p{Lu}[\p{L}'’-]+(?:\s+(?:\p{Lu}\.|\p{Lu}[\p{L}'’-]+)){0,2})/u.exec(tidy(el.textContent));
    const name = m && cleanName(m[1]);
    // A first name alone counts only when the address has it too (mike.example.com).
    if (name && (name.includes(' ') || host.includes(fold(name)))) return name;
  }
  // The site is called "Jane Doe", lives at janedoe.com, and shows a picture of
  // "Jane Doe". All three: plenty of companies have two-word names.
  const title = cleanName(meta(doc, 'og:site_name'));
  if (title?.includes(' ') && !ORG.test(title) && fold(title).replace(/[^a-z0-9]/g, '') === host.replace(/-/g, '')) {
    const who = fold(title);
    const shown = Array.from(doc.querySelectorAll('img[alt]')).some((i) => fold(i.getAttribute('alt') ?? '') === who && photoUrl(i.getAttribute('src'), url));
    if (shown) return title;
  }
  return null;
}

/** The paragraphs of a page that introduce a person. */
function introOf(doc: Document, name: string | null): string | undefined {
  const last = name ? fold(name).split(' ').pop()! : null;
  const out: string[] = [];
  for (const p of Array.from(doc.querySelectorAll('p')).slice(0, 60)) {
    const t = tidy(p.textContent);
    if (t.length < 40) continue;
    // Start at the first paragraph that introduces them, then keep the ones right after it.
    if (!out.length && !FIRST_PERSON.test(t) && !(last && last.length > 2 && fold(t).includes(last))) continue;
    out.push(t);
    if (out.length >= 4 || out.join(' ').length > MAX_BIO) break;
  }
  return out.length ? out.join('\n').slice(0, MAX_BIO) : undefined;
}

/**
 * What a page says about a person. `name`: who we are looking for; null on a
 * personal site's home or About page (then the page must name its owner).
 */
export function readAuthorPage(doc: Document, url: string, name: string | null): AuthorPage {
  const { all, byId } = ldObjects(doc);
  const people = all.filter((o) => /Person/.test(typeOf(o))).map((o) => ldPerson(o, url)).filter((p): p is AuthorHint => !!p);
  const found = name ?? ownerOf(doc, url, all, byId);
  // Someone else's data (an editor, a commenter) is never used.
  const person = found ? people.filter((p) => sameName(p.name, found)).sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0] : undefined;
  const own = found && !ORG.test(found) ? found : null;
  const profile = /profile/i.test(meta(doc, 'og:type') ?? '') || all.some((o) => /ProfilePage/.test(typeOf(o)));
  const desc = meta(doc, 'description', 'og:description');
  const aboutThem = desc && desc.length >= 40 && own && (profile || fold(desc).includes(fold(own).split(' ').pop()!) || FIRST_PERSON.test(desc)) ? desc : undefined;
  const image = person?.image ?? findPhoto(doc, url, own, !name) ?? (profile ? photoUrl(meta(doc, 'og:image'), url) : undefined);
  // rel="me" links are the site's own profiles: the author's only on a personal site.
  const me = name ? [] : Array.from(doc.querySelectorAll('a[rel~="me"]')).map((a) => a.getAttribute('href'));
  const about = Array.from(doc.querySelectorAll('a[href]'))
    .slice(0, 1000)
    .find((a) => /^(about|about me|about the author|bio|who am i\??)$/i.test(tidy(a.textContent)));
  const aboutUrl = about && webUrl(about.getAttribute('href'), url)?.replace(/#.*$/, '');
  const links = [...(person?.links ?? []), ...profileLinks(me, url)];
  return {
    name: own,
    image: own ? (image ?? null) : null,
    role: person?.role ?? null,
    bio: own ? (person?.bio ?? findBio(doc) ?? introOf(doc, own) ?? aboutThem ?? null) : null,
    links: links.filter((l, i) => links.findIndex((x) => x.label === l.label) === i).slice(0, 5),
    about: aboutUrl && new URL(aboutUrl).host === new URL(url).host && aboutUrl !== url.replace(/#.*$/, '') ? aboutUrl : null,
  };
}
