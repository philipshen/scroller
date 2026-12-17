import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { videoEmbed } from './video';

/**
 * A YouTube or Vimeo link: in its app when the phone has it, else the website
 * (never embedded in this app).
 */
export async function openVideo(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  const app = /youtu\.?be/i.test(url) ? url.replace(/^https?:\/\//i, 'youtube://') : null;
  if (app) {
    try {
      await Linking.openURL(app);
      return;
    } catch {
      // No YouTube app: the website.
    }
  }
  // iOS hands youtube.com and vimeo.com links to their apps when installed.
  await Linking.openURL(url).catch(() => {});
}

/** The item id of a news.ycombinator.com/item?id=… link. */
export function hnItemId(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?news\.ycombinator\.com\/item\?(?:.*&)?id=(\d{1,10})/i.exec(url);
  return m ? m[1] : null;
}

/**
 * Open a link from text: HN discussions open in the app, web pages in the
 * in-app browser, magnet links in the phone's torrent app. Nothing else (links
 * come from pages the app read, so other schemes are ignored).
 */
export function openLink(url: string) {
  if (videoEmbed(url)) return void openVideo(url);
  const id = hnItemId(url);
  if (id) {
    router.push({ pathname: '/story/[id]', params: { id } });
    return;
  }
  if (/^https?:\/\//i.test(url)) WebBrowser.openBrowserAsync(url).catch(() => {});
  else if (/^magnet:\?/i.test(url)) Linking.openURL(url).catch(() => {});
}
