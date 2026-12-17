import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { DOMParser, parseHTML } from 'linkedom';
import { LIVE_JS } from './engineScripts.generated.ts';

/** Run the WebView script against a page, the way the phone does. */
function runOnPage(html: string, url: string, during?: (doc: Document) => void) {
  const { window, document } = parseHTML(html);
  const messages: { ok: boolean; result?: { kind: string; blocks?: unknown[]; title?: string }; reason?: string }[] = [];
  (window as unknown as Record<string, unknown>).ReactNativeWebView = { postMessage: (s: string) => messages.push(JSON.parse(s)) };
  const ctx = vm.createContext({ window, document, location: { href: url }, DOMParser, setTimeout });
  vm.runInContext(LIVE_JS, ctx);
  during?.(document as unknown as Document);
  return messages;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const para = '<p>' + 'Loaders map shared libraries into memory and resolve symbols for programs. '.repeat(20) + '</p>';
const ARTICLE = `<html><head><title>Linkers</title><meta property="og:image" content="/lead.png"></head>
  <body><nav>Home | About</nav><article><h1>Linkers</h1>${para}${para}<p>See <a href="/more">more</a>.</p></article></body></html>`;

test('WebView script extracts an article and posts it back', async () => {
  const msgs = runOnPage(ARTICLE, 'https://example.com/post');
  await wait(900);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].ok, true);
  assert.equal(msgs[0].result?.kind, 'article');
  assert.ok((msgs[0].result?.blocks?.length ?? 0) >= 2);
});

test('WebView script waits out a bot check page, then reads the real page', async () => {
  const msgs = runOnPage('<html><head><title>Just a moment...</title></head><body>Checking</body></html>', 'https://example.com/post', (doc) => {
    // The check passes after a moment and the real article replaces it.
    setTimeout(() => {
      doc.title = 'Linkers';
      doc.body.innerHTML = `<article><h1>Linkers</h1>${para}${para}</article>`;
    }, 1000);
  });
  await wait(2900);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].result?.kind, 'article');
});

test('WebView script reports a page with no article', async () => {
  const msgs = runOnPage('<html><head><title>App</title></head><body><div id="root">Loading</div></body></html>', 'https://example.com/');
  await wait(5000);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].ok, true);
  assert.equal(msgs[0].result?.kind, 'page');
});
