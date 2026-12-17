import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

/** The item id of a news.ycombinator.com/item?id=… link. */
export function hnItemId(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?news\.ycombinator\.com\/item\?(?:.*&)?id=(\d{1,10})/i.exec(url);
  return m ? m[1] : null;
}

/** Open a link from text: HN discussions open in the app; everything else in the in-app browser. */
export function openLink(url: string) {
  const id = hnItemId(url);
  if (id) {
    router.push({ pathname: '/story/[id]', params: { id } });
    return;
  }
  WebBrowser.openBrowserAsync(url).catch(() => {});
}
