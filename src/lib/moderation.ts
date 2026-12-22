/**
 * Reporting posts and blocking people. Both take effect on this phone at once:
 * a reported post and everything by a blocked user is hidden. Reports go to
 * Hacker News, which moderates the content (see useModeration).
 */
import type { Comment } from './hn.ts';

/** Hacker News's moderators (the address in HN's own guidelines). */
export const HN_MODERATORS = 'hn@ycombinator.com';

type Hiding = { blocked: readonly string[]; reported: readonly string[] };

/** Is this post by a blocked user, or one you reported? */
export function isHidden(x: { id: string; author: string | null }, by: Hiding): boolean {
  return by.reported.includes(x.id) || (x.author !== null && by.blocked.includes(x.author));
}

/**
 * The comments without the hidden ones. A hidden comment with replies from
 * others stays as an empty stub, so those replies keep their place.
 */
export function withoutHidden(list: Comment[], by: Hiding): Comment[] {
  if (!by.blocked.length && !by.reported.length) return list;
  const out: Comment[] = [];
  for (const c of list) {
    const children = withoutHidden(c.children, by);
    const hidden = isHidden(c, by);
    if (hidden && children.length === 0) continue;
    const descendants = children.reduce((n, k) => n + 1 + k.descendants, 0);
    out.push(hidden ? { ...c, author: null, html: null, hidden: true, children, descendants } : { ...c, children, descendants });
  }
  return out;
}

/** An email to the moderators about a post, for the user to send. */
export function reportEmail(x: { id: string; author: string | null }): string {
  const subject = `Report: item ${x.id}`;
  const body = `I want to report this post${x.author ? ` by ${x.author}` : ''}:\nhttps://news.ycombinator.com/item?id=${x.id}\n\nReason: `;
  return `mailto:${HN_MODERATORS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
