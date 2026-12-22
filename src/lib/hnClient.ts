/** Real upvotes, favorites, and comments on Hacker News, straight from the phone (see hnAccount). */
import * as acct from './hnAccount';

/**
 * The logged-in HN user. The login itself is the `user` cookie in the phone's
 * cookie store; `session` is left over from the server version and unused.
 */
export type Account = { user: string; session?: string };

export const hn = {
  login: async (user: string, pw: string): Promise<Account> => acct.login(user, pw),
  logout: () => acct.logout(),
  state: (_a: Account, storyId: string) => acct.itemState(storyId),
  vote: async (_a: Account, storyId: string, id: string, up: boolean) => ({ voted: await acct.vote(storyId, id, up ? 'up' : 'un') }),
  fave: async (_a: Account, storyId: string, on: boolean) => ({ faved: await acct.fave(storyId, on) }),
  flag: (_a: Account, id: string) => acct.flag(id),
  comment: async (_a: Account, storyId: string, parent: string, text: string) => {
    await acct.comment(storyId, parent, text);
    return { ok: true as const };
  },
  karma: async (user: string): Promise<number | null> => {
    const r = await fetch(`https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(user)}.json`);
    const j = (await r.json()) as { karma?: number } | null;
    return j?.karma ?? null;
  },
};
