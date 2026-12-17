import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkifySpans, linkParts } from './linkify.ts';

test('linkParts finds http, www, and bare domain links and trims punctuation', () => {
  assert.deepEqual(linkParts('See https://example.com/a.'), [{ text: 'See ' }, { text: 'https://example.com/a', href: 'https://example.com/a' }, { text: '.' }]);
  assert.deepEqual(linkParts('www.example.org, then'), [{ text: 'www.example.org', href: 'https://www.example.org' }, { text: ', then' }]);
  assert.deepEqual(linkParts('code at github.com/o/r!'), [{ text: 'code at ' }, { text: 'github.com/o/r', href: 'https://github.com/o/r' }, { text: '!' }]);
  // A wiki link keeps its own brackets; the sentence's bracket stays text.
  assert.deepEqual(linkParts('(https://en.wikipedia.org/wiki/Rust_(language))'), [
    { text: '(' },
    { text: 'https://en.wikipedia.org/wiki/Rust_(language)', href: 'https://en.wikipedia.org/wiki/Rust_(language)' },
    { text: ')' },
  ]);
  // Not links: names with dots, versions, file names.
  assert.deepEqual(linkParts('Node.js 22.1 and config.yaml'), [{ text: 'Node.js 22.1 and config.yaml' }]);
});

test('linkifySpans keeps styles and leaves existing links alone', () => {
  const out = linkifySpans([{ text: 'bold https://a.dev/x', b: true as const }, { text: 'link', href: 'https://b.dev' }]);
  assert.deepEqual(out, [{ text: 'bold ', b: true }, { text: 'https://a.dev/x', b: true, href: 'https://a.dev/x' }, { text: 'link', href: 'https://b.dev' }]);
});

test('a magnet link is one link, and addresses inside longer words are not links', () => {
  const magnet = 'magnet:?xt=urn:btih:85537f8f&dn=Nemo.2026&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce';
  assert.deepEqual(linkParts(`Get it: ${magnet}`), [{ text: 'Get it: ' }, { text: magnet, href: magnet }]);
  assert.deepEqual(linkParts('x%2Fhttps://evil.example/a'), [{ text: 'x%2Fhttps://evil.example/a' }]);
});
