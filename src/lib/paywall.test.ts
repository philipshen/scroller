import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { onSite, paywallFromDocument, paywallFromDomain, siteOf } from './paywall.ts';

const doc = (head: string, body = '<p>Hello</p>') => parseHTML(`<html><head>${head}</head><body>${body}</body></html>`).document as unknown as Document;

test('schema.org isAccessibleForFree: false means locked', () => {
  const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  assert.equal(paywallFromDocument(doc(ld({ '@type': 'NewsArticle', isAccessibleForFree: false }))), 'locked');
  assert.equal(paywallFromDocument(doc(ld({ '@graph': [{ '@type': 'NewsArticle', hasPart: { isAccessibleForFree: 'False' } }] }))), 'locked');
  assert.equal(paywallFromDocument(doc(ld({ '@type': 'NewsArticle', isAccessibleForFree: true }))), null);
  assert.equal(paywallFromDocument(doc('<script type="application/ld+json">{broken</script>')), null);
});

test('content tier meta tags', () => {
  assert.equal(paywallFromDocument(doc('<meta property="article:content_tier" content="metered">')), 'metered');
  assert.equal(paywallFromDocument(doc('<meta name="article:content_tier" content="locked">')), 'locked');
  assert.equal(paywallFromDocument(doc('<meta property="article:content_tier" content="free">')), null);
});

test('Substack subscriber wall', () => {
  assert.equal(paywallFromDocument(doc('', '<p>Intro</p><div class="paywall"><h2>This post is for paid subscribers</h2></div>')), 'locked');
});

test('known paywall sites, subdomains included', () => {
  assert.equal(paywallFromDomain('https://www.nytimes.com/2026/12/16/tech/x.html'), 'likely');
  assert.equal(paywallFromDomain('https://cooking.nytimes.com/recipes/1'), 'likely');
  assert.equal(paywallFromDomain('https://notnytimes.com/a'), null);
  assert.equal(paywallFromDomain('https://example.com/a'), null);
  assert.equal(siteOf('https://www.ft.com/content/1'), 'ft.com');
  assert.ok(onSite('markets.ft.com', 'ft.com'));
  assert.ok(!onSite('microsoft.com', 'ft.com'));
});
