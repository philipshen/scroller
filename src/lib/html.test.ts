import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeEntities, htmlToPlain, parseHnHtml } from './html.ts';

test('decodes HN entities', () => {
  assert.equal(decodeEntities('it&#x27;s yes&#x2F;no &quot;a&quot; &amp; &gt;'), `it's yes/no "a" & >`);
});

test('parses paragraphs, italics, links, code, quotes', () => {
  const html =
    'Hello <i>world</i><p>See <a href="https:&#x2F;&#x2F;x.com&#x2F;a" rel="nofollow">x.com&#x2F;a</a><p>&gt; quoted<pre><code>  let x = 1;\n</code></pre>';
  const b = parseHnHtml(html);
  assert.equal(b.length, 4);
  assert.deepEqual(b[0], { kind: 'p', spans: [{ text: 'Hello ' }, { text: 'world', italic: true }] });
  assert.equal(b[1].kind === 'p' && b[1].spans[1].href, 'https://x.com/a');
  assert.equal(b[2].kind, 'quote');
  assert.deepEqual(b[3], { kind: 'pre', text: '  let x = 1;' });
  assert.ok(htmlToPlain(html).startsWith('Hello world\n\nSee x.com/a'));
});
