import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Share } from 'react-native';
import { toast } from '../components/Toast';
import { setAfterLogin } from '../lib/afterLogin';
import { hnItemUrl } from '../lib/hn';
import { hn, type Account } from '../lib/hnClient';
import { readwise } from '../lib/readwise';
import type { SignalType, Story } from '../reco/types';
import { useStore } from './store';

/** Asked to log in once this app session (after that, likes just stay local). */
let askedLogin = false;

/**
 * What you can do to a story anywhere in the app: the feed, the Saved list,
 * a story opened from Saved. Turns taps into recommender signals, real HN
 * actions (when logged in), and Readwise saves (when connected).
 *
 * `did(id, type)` records an action and returns true the first time
 * (the feed uses it to score dwell time); the default always returns true.
 */
export function useStoryActions(did: (id: string, t: SignalType) => boolean = () => true) {
  const store = useStore();

  const hnFailed = (what: string) => (e: Error & { status?: number }) => {
    if (e.status === 401) {
      store.setAccount(null);
      toast('Your Hacker News session ended.', { label: 'Log in', onPress: () => router.push('/login') });
    } else toast(`Could not ${what} on HN: ${e.message}`);
  };

  /**
   * Signed out: the first like or save in a session opens the login screen.
   * After login, that action goes to HN too. "Not now" keeps it on this device.
   */
  const askLogin = (why: 'upvote' | 'save', then: (a: Account) => void) => {
    if (askedLogin) return;
    askedLogin = true;
    setAfterLogin(then);
    router.push({ pathname: '/login', params: { why } });
  };

  const toReadwise = (s: Story) => {
    const token = store.readwise;
    if (!token || store.readwiseDocs[s.id]) return;
    readwise
      .save(token, s)
      .then((doc) => {
        store.markReadwise(s.id, doc);
        toast('Saved, and sent to Readwise.');
      })
      .catch((e: Error) => toast(`Saved here, but not in Readwise: ${e.message}`));
  };

  return {
    upvote(s: Story) {
      const on = !store.liked[s.id];
      did(s.id, 'like');
      store.toggleLike(s);
      const acct = store.account;
      if (acct) hn.vote(acct, s.id, s.id, on).catch(hnFailed(on ? 'upvote' : 'unvote'));
      else if (on) askLogin('upvote', (a) => hn.vote(a, s.id, s.id, true).then(() => toast('Upvoted on Hacker News.'), hnFailed('upvote')));
    },
    save(s: Story) {
      const on = !store.saved[s.id];
      did(s.id, 'save');
      store.toggleSave(s);
      if (on) toReadwise(s);
      const acct = store.account;
      if (acct) hn.fave(acct, s.id, on).catch(hnFailed(on ? 'favorite' : 'unfavorite'));
      // With Readwise connected, a save already does something real: don't interrupt with a login.
      else if (on && !store.readwise) askLogin('save', (a) => hn.fave(a, s.id, true).then(() => toast('Saved to your HN favorites.'), hnFailed('favorite')));
    },
    share(s: Story) {
      const url = s.url ?? hnItemUrl(s.id);
      Share.share({ message: `${s.title}\n${url}`, url }).catch(() => {});
    },
    open(s: Story) {
      if (did(s.id, 'open')) store.signal(s, 'open');
      WebBrowser.openBrowserAsync(s.url ?? hnItemUrl(s.id));
    },
    /** Started reading in place (opened full screen, played a video). */
    engage(s: Story) {
      if (did(s.id, 'open')) store.signal(s, 'open');
    },
    read(s: Story) {
      if (did(s.id, 'read')) store.signal(s, 'read');
    },
    comments(s: Story) {
      if (did(s.id, 'comments')) store.signal(s, 'comments');
    },
  };
}
