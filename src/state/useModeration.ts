import { Linking } from 'react-native';
import { showMenu } from '../components/ActionMenu';
import { toast } from '../components/Toast';
import { hn } from '../lib/hnClient';
import { HN_MODERATORS, reportEmail } from '../lib/moderation';
import { useStore } from './store';

type Post = { id: string; author: string | null };

/** Report a post or block its author. What is hidden is in the settings (blocked, reported). */
export function useModeration() {
  const { account, settings, setSettings } = useStore();

  const email = (x: Post) => {
    Linking.openURL(reportEmail(x)).catch(() => toast(`No mail app found. Write to ${HN_MODERATORS} to report it.`));
  };

  /** Hide it here, then flag it on HN. No flag link (logged out, or low karma): an email to HN's moderators. */
  const report = async (x: Post) => {
    if (!settings.reported.includes(x.id)) setSettings({ reported: [...settings.reported, x.id].slice(-1000) });
    if (account) {
      try {
        if (await hn.flag(account, x.id)) {
          toast('Flagged on Hacker News, and hidden here.');
          return;
        }
      } catch {
        // Offline, or the session ended: the email still works.
      }
    }
    email(x);
  };

  const block = (author: string) => {
    if (!settings.blocked.includes(author)) setSettings({ blocked: [...settings.blocked, author] });
    toast(`Blocked ${author}. Unblock in Settings.`);
  };

  /** The menu for one post. Your own posts have none. */
  const menu = (x: Post, what: 'comment' | 'story') => {
    const { author } = x;
    showMenu({
      title: author ? `${what === 'comment' ? 'Comment' : 'Story'} by ${author}` : undefined,
      options: [
        { label: `Report ${what}`, destructive: true, onPress: () => void report(x) },
        ...(author ? [{ label: `Block ${author}`, onPress: () => block(author) }] : []),
      ],
    });
  };

  return { menu, mine: (author: string | null) => !!account && account.user === author };
}
