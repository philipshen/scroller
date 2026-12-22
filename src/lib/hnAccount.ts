/**
 * Act on Hacker News as the logged-in user, straight from the phone.
 *
 * HN has no write API. Like every third-party HN client, we do what the
 * website does: log in (HN sets the `user` cookie), read the item page to get
 * the per-item `auth` tokens, then follow the same vote/fave/comment links.
 *
 * The login cookie lives in the phone's own cookie store (the app never sees
 * its value): every request to news.ycombinator.com sends it, the same way a
 * browser does. HN's pages are plain and stable, so they are read with small
 * patterns, not a DOM.
 */
import { fetchWithin } from './net.ts';

const HN = 'https://news.ycombinator.com';
const TIMEOUT_MS = 15_000;

export class HnError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A request with the phone's HN cookie. Redirects are followed. */
function hn(path: string, init: RequestInit = {}): Promise<Response> {
  return fetchWithin(`${HN}/${path}`, { ...init, credentials: 'include', timeoutMs: TIMEOUT_MS });
}

// ---------- Reading HN pages ----------

/** Attributes of one HTML start tag, e.g. `<a id='up_1' href="vote?..">`. */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#x27;/gi, "'").replace(/&quot;/g, '"');

export type ItemPage = {
  loggedInAs: string | null;
  /** id -> vote link (with auth) for items you have not voted on */
  up: Record<string, string>;
  /** id -> unvote link for items you have voted on */
  un: Record<string, string>;
  fave: { href: string; faved: boolean } | null;
  /** The flag link of the page's own item (HN shows it only above a small karma) */
  flag: { href: string; flagged: boolean } | null;
  /** hmac for a top-level comment on this page */
  hmac: string | null;
  /** The logout link, when logged in */
  logout: string | null;
};

export function parseItemPage(html: string): ItemPage {
  const up: Record<string, string> = {};
  const un: Record<string, string> = {};
  let fave: ItemPage['fave'] = null;
  let flag: ItemPage['flag'] = null;
  let logout: string | null = null;
  let me: string | null = null;
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const href = decode(a.href ?? '');
    const id = a.id ?? '';
    if (id === 'me') me = (html.slice(m.index! + m[0].length).match(/^([^<]*)</)?.[1] ?? '').trim() || null;
    if (id === 'logout') logout = href;
    if (!/auth=/.test(href)) continue; // logged out: no auth token
    const vote = /^(up|un)_(\d+)$/.exec(id);
    // After a vote, HN hides the up arrow with class "nosee" and shows "unvote".
    if (vote?.[1] === 'up' && !/\bnosee\b/.test(a.class ?? '')) up[vote[2]] = href;
    if (vote?.[1] === 'un') un[vote[2]] = href;
    if (href.startsWith('fave?')) fave = { href, faved: /[?&]un=t/.test(href) };
    if (href.startsWith('flag?')) flag = { href, flagged: /[?&]un=t/.test(href) };
  }
  let hmac: string | null = null;
  const form = /<form\b[^>]*action=["']?comment["'\s>][\s\S]*?<\/form>/i.exec(html)?.[0];
  if (form) for (const m of form.matchAll(/<input\b[^>]*>/gi)) if (attrs(m[0]).name === 'hmac') hmac = attrs(m[0]).value ?? null;
  const loggedIn = !!logout || !!me;
  return { loggedInAs: loggedIn ? me : null, up, un, fave, flag, hmac, logout };
}

// ---------- Session ----------

/** Log in. HN sets its cookie in the phone's cookie store; the answer page says who we are. */
export async function login(acct: string, pw: string): Promise<{ user: string }> {
  const res = await hn('login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ acct, pw, goto: 'news' }).toString(),
  });
  const html = await res.text();
  const p = parseItemPage(html);
  if (p.loggedInAs) return { user: p.loggedInAs };
  if (/recaptcha|validation required/i.test(html))
    throw new HnError('Hacker News wants a captcha. Log in once at news.ycombinator.com, then try again.', 429);
  throw new HnError('Bad login.', 401);
}

/** Log out: follow HN's own logout link, which clears the cookie. */
export async function logout(): Promise<void> {
  try {
    const p = parseItemPage(await (await hn('news')).text());
    if (p.logout) await hn(p.logout);
  } catch {
    // Offline: the cookie stays until the next logout or until it expires.
  }
}

async function page(path: string): Promise<ItemPage> {
  const res = await hn(path);
  if (res.status >= 500 || res.status === 429) throw new HnError('Hacker News is busy. Try again in a moment.', 503);
  const p = parseItemPage(await res.text());
  if (!p.loggedInAs && !Object.keys(p.up).length && !Object.keys(p.un).length && !p.fave)
    throw new HnError('Your Hacker News session has ended. Log in again.', 401);
  return p;
}

async function follow(href: string): Promise<void> {
  const res = await hn(href);
  if (res.status >= 400) throw new HnError(`Hacker News said ${res.status}.`, 502);
}

// ---------- Actions ----------

export type ItemState = { voted: string[]; faved: boolean };

export async function itemState(storyId: string): Promise<ItemState> {
  const p = await page(`item?id=${storyId}`);
  return { voted: Object.keys(p.un), faved: !!p.fave?.faved };
}

export async function vote(storyId: string, id: string, how: 'up' | 'un'): Promise<boolean> {
  const p = await page(`item?id=${storyId}`);
  const href = how === 'up' ? p.up[id] : p.un[id];
  if (!href) {
    // Already in the state we want (or HN does not allow it, e.g. your own post).
    const voted = !!p.un[id];
    if ((how === 'up') === voted) return voted;
    throw new HnError(how === 'up' ? 'Hacker News does not let you upvote this.' : 'Too late to unvote this.', 409);
  }
  await follow(href);
  return how === 'up';
}

export async function fave(storyId: string, on: boolean): Promise<boolean> {
  const p = await page(`item?id=${storyId}`);
  if (!p.fave) throw new HnError('Could not find the favorite link.', 502);
  if (p.fave.faved === on) return on;
  await follow(p.fave.href);
  return on;
}

/** Flag a story or comment for HN's moderators. False: HN shows this account no flag link. */
export async function flag(id: string): Promise<boolean> {
  const p = await page(`item?id=${id}`);
  if (!p.flag) return false;
  if (!p.flag.flagged) await follow(p.flag.href);
  return true;
}

export async function comment(storyId: string, parent: string, text: string): Promise<void> {
  const p =
    parent === storyId ? await page(`item?id=${storyId}`) : await page(`reply?id=${parent}&goto=${encodeURIComponent(`item?id=${storyId}#${parent}`)}`);
  if (!p.hmac) throw new HnError('This thread is closed for replies.', 409);
  const res = await hn('comment', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ parent, goto: `item?id=${storyId}`, hmac: p.hmac, text }).toString(),
  });
  // Success redirects to the item page (the phone follows it); a refusal stays on /comment.
  const body = await res.text();
  if (/too fast/i.test(body)) throw new HnError("You're posting too fast. Please slow down.", 429);
  if (res.ok && /[?&]id=/.test(res.url) && !/\/comment(\?|$)/.test(res.url)) return;
  if (res.ok && !/\/comment(\?|$)/.test(res.url)) return;
  throw new HnError('Hacker News did not accept the comment.', 502);
}
