/**
 * Finds out more about an article's author: reads their page on the site (or,
 * on a personal site, its home page) and its About page. At most two pages,
 * and only ones the article's own site links. Pure: the page reader is passed in.
 */
import type { AuthorHint, AuthorLink, AuthorPage } from './authorPage.ts';
import { networkOf, sameName } from './authorPage.ts';

export type AuthorProfile = {
  name: string;
  /** A newsroom, a company, or a team, not a person */
  org: boolean;
  photo: string | null;
  role: string | null;
  /** What the source says about them, word for word */
  bio: string | null;
  others: string[];
  links: AuthorLink[];
  /** The pages this came from, most telling first */
  sources: string[];
};

/** Reads one page about a person (or about a site's unnamed owner). Null: it could not be read. */
export type ReadAuthorPage = (url: string, name: string | null) => Promise<AuthorPage | null>;

/** Sites that host many people's writing: their home page says nothing about this author. */
const SHARED_HOST = /(^|\.)(medium|substack|github|gitlab|dev|blogspot|wordpress|reddit|youtube|arxiv|wikipedia|notion|google|linkedin|facebook|ycombinator)\.(com|org|to|site)$/i;

const MAX_PAGES = 2;

function isHome(url: string): boolean {
  try {
    return new URL(url).pathname.length <= 1;
  } catch {
    return false;
  }
}

export async function lookUpAuthor(article: { url: string; author?: AuthorHint }, read: ReadAuthorPage): Promise<AuthorProfile | null> {
  const { url, author: hint } = article;
  let home = '';
  let shared = true;
  try {
    const u = new URL(url);
    home = `${u.origin}/`;
    const host = u.hostname.replace(/^www\./, '');
    // jane.substack.com is hers; medium.com is not.
    shared = SHARED_HOST.test(host) && host.split('.').length < 3;
  } catch {}

  const links: AuthorLink[] = [...(hint?.links ?? [])];
  const out: AuthorProfile = {
    name: hint?.name ?? '',
    org: !!hint?.org,
    photo: hint?.image ?? null,
    role: hint?.role ?? null,
    bio: hint?.bio ?? null,
    others: hint?.others ?? [],
    links,
    sources: hint ? [url] : [],
  };
  const addLink = (l: AuthorLink) => {
    if (!links.some((x) => x.label === l.label)) links.push(l);
  };
  // A profile on a social network is a link to show, not a page to read (they sit behind logins).
  const network = hint?.url ? networkOf(hint.url) : null;
  if (hint?.url && network) addLink({ label: network, url: hint.url });

  // `own`: a home or About page. It must name its owner itself, and the same person as the byline.
  const todo: { url: string; own: boolean }[] = [];
  if (hint?.url && !network && !/[?&/]search\b/i.test(hint.url)) todo.push({ url: hint.url, own: isHome(hint.url) });
  else if (home && !shared) todo.push({ url: home, own: true });

  for (let i = 0; i < MAX_PAGES && todo.length && !out.org; i++) {
    if (out.name && out.photo && out.bio) break;
    const { url: next, own } = todo.shift()!;
    const p = await read(next, own ? null : out.name);
    if (!p) continue;
    const theirs = !!p.name && (!out.name || sameName(p.name, out.name));
    // The home page may name nobody; its About page still can.
    if (own && p.about && (theirs || !p.name) && !(p.bio && p.image)) todo.push({ url: p.about, own: true });
    if (!theirs) continue;
    out.name ||= p.name!;
    if (p.bio || p.image || p.links.length || !out.sources.length) out.sources.unshift(next);
    out.photo ??= p.image;
    out.role ??= p.role;
    out.bio ??= p.bio;
    p.links.forEach(addLink);
  }
  return out.name ? out : null;
}
