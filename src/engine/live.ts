/**
 * The reader engine's page reader: injected into a story's page that the
 * hidden DeviceReaderHost WebView loaded like a normal browser visit (for
 * pages the app cannot read from their HTML alone: bot checks, JavaScript-only
 * sites, sites you signed in to). Waits out "checking your browser" pages and
 * slow JavaScript pages, then posts the article back to the app.
 */
import { extractFromDocument } from './core.ts';

const CHALLENGE = /just a moment|attention required|checking your browser|verify you are human|one more step|ddos-guard/i;

type RN = { postMessage: (s: string) => void };
const post = (m: object) => (window as unknown as { ReactNativeWebView: RN }).ReactNativeWebView.postMessage(JSON.stringify(m));
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

// Once per page load (the WebView injects again after each navigation).
const doc = document as Document & { __hnScrollReader?: boolean };
if (!doc.__hnScrollReader) {
  doc.__hnScrollReader = true;
  let tries = 0;
  const attempt = () => {
    tries++;
    try {
      // Bot checks reload the page when they pass; keep waiting a little.
      if (CHALLENGE.test(document.title || '')) {
        if (tries < 12) return void setTimeout(attempt, 1000);
        return post({ ok: false, reason: 'challenge' });
      }
      const result = extractFromDocument(document, location.href, true, parse);
      // JavaScript-heavy pages may still be rendering.
      if (result.kind !== 'article' && tries < 4) return void setTimeout(attempt, 1200);
      post({ ok: true, result });
    } catch (e) {
      post({ ok: false, reason: String((e as Error)?.message ?? e) });
    }
  };
  setTimeout(attempt, 600);
}
