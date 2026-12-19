import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { cleanArticle } from './articleSafety.ts';
import { lookUpAuthor } from './authorLookup.ts';
import { authorOf, cleanName, readAuthorPage, splitByline } from './authorPage.ts';

const parse = (html: string) => parseHTML(`<!doctype html><html>${html}</html>`).document as unknown as Document;
const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

test('cleanName keeps names and refuses everything else', () => {
  assert.equal(cleanName('By Jane Doe'), 'Jane Doe');
  assert.equal(cleanName('Jane Doe | Staff Writer'), 'Jane Doe');
  assert.equal(cleanName('Jane Doe December 3, 2026'), 'Jane Doe');
  for (const bad of ['admin', 'https://x.com/jane', 'jane@example.com', '40 GPU cores128 GB17', '', '12']) assert.equal(cleanName(bad), null, bad);
});

test('splitByline finds co-authors, not job titles', () => {
  assert.deepEqual(splitByline('By Jane Doe, John Roe and Ann Poe'), ['Jane Doe', 'John Roe', 'Ann Poe']);
  assert.deepEqual(splitByline('Jane Doe, Senior Writer'), ['Jane Doe']);
});

test('authorOf reads structured data, also through @id', () => {
  const doc = parse(`<head>${ld({
    '@graph': [
      { '@type': 'NewsArticle', author: [{ '@id': '#jane' }, { '@type': 'Person', name: 'John Roe' }] },
      { '@type': 'Person', '@id': '#jane', name: 'Jane Doe', url: '/author/jane', image: { url: '/jane.jpg' }, jobTitle: 'Reporter', sameAs: ['https://x.com/jane', 'https://x.com/share?u=1'] },
    ],
  })}</head><body></body>`);
  assert.deepEqual(authorOf(doc, 'https://news.example.com/a'), {
    name: 'Jane Doe',
    url: 'https://news.example.com/author/jane',
    image: 'https://news.example.com/jane.jpg',
    role: 'Reporter',
    others: ['John Roe'],
    links: [{ label: 'X', url: 'https://x.com/jane' }],
  });
});

test('authorOf prefers the person in the byline over the publisher in the data', () => {
  const doc = parse(`<head>${ld({ '@type': 'Article', author: { '@type': 'Organization', name: 'Example News' } })}<meta name="author" content="Jane Doe"></head><body></body>`);
  assert.equal(authorOf(doc, 'https://example.com/a')?.name, 'Jane Doe');
});

test('authorOf: a company is marked as one; a full name that matches the site is a person', () => {
  const co = parse('<head><meta name="author" content="Anthropic"></head><body></body>');
  assert.equal(authorOf(co, 'https://www.anthropic.com/news/x')?.org, true);
  const me = parse('<head><meta property="og:site_name" content="Jane Doe"><meta name="author" content="Jane Doe"></head><body></body>');
  assert.equal(authorOf(me, 'https://janedoe.com/x')?.org, undefined);
});

test('authorOf says nothing when the page does not', () => {
  assert.equal(authorOf(parse('<body><p>Hello</p></body>'), 'https://example.com/a'), null);
});

test('photos: the author\'s own, never a commenter\'s or a tracking pixel', () => {
  const page = (body: string) => authorOf(parse(`<head><meta name="author" content="Jane Doe"></head><body>${body}</body>`), 'https://example.com/a')?.image;
  assert.equal(page('<img src="/j.jpg" alt="Photo of Jane Doe">'), 'https://example.com/j.jpg');
  assert.equal(page('<div class="author-box"><img src="/j.jpg"> Jane Doe</div>'), 'https://example.com/j.jpg');
  assert.equal(page('<div class="author-box"><img src="/m.jpg"> Meg</div>'), undefined);
  assert.equal(page('<div id="comments"><div class="author"><img src="/m.jpg"> Meg: thanks Jane Doe</div></div>'), undefined);
  assert.equal(page('<div class="profile"><img src="https://s.example.com/analytics?d=profile"> Jane Doe</div>'), undefined);
  assert.equal(page('<div class="byline"><img src="/wide.jpg" width="1200" height="400"> Jane Doe</div>'), undefined);
});

test('readAuthorPage: a personal site names its owner', () => {
  const doc = parse('<body><a href="/about">About</a><a rel="me" href="https://github.com/jane">gh</a><img src="/avatar.jpg"><p>Hi, I’m Jane Doe. I work at Example on compilers and write here.</p></body>');
  const r = readAuthorPage(doc, 'https://janedoe.com/', null);
  assert.equal(r.name, 'Jane Doe');
  assert.equal(r.image, 'https://janedoe.com/avatar.jpg');
  assert.match(r.bio ?? '', /I work at Example/);
  assert.deepEqual(r.links, [{ label: 'GitHub', url: 'https://github.com/jane' }]);
  assert.equal(r.about, 'https://janedoe.com/about');
});

test('readAuthorPage: a site titled with a name is a person\'s only with their picture', () => {
  const page = (img: string) => readAuthorPage(parse(`<head><meta property="og:site_name" content="Jane Doe"></head><body>${img}</body>`), 'https://www.janedoe.com/about', null).name;
  assert.equal(page('<img src="/me-at-work.jpg" alt="Jane Doe">'), 'Jane Doe');
  assert.equal(page('<img src="/logo.png" alt="Jane Doe">'), null);
  assert.equal(page(''), null);
});

test('readAuthorPage: another person\'s data is not used', () => {
  const doc = parse(`<head>${ld({ '@type': 'Person', name: 'Ed Itor', description: 'Ed has edited this site for many years, since the start.' })}</head><body></body>`);
  assert.equal(readAuthorPage(doc, 'https://example.com/author/jane', 'Jane Doe').bio, null);
});

const blank = { name: null, image: null, role: null, bio: null, links: [], about: null };

test('lookUpAuthor reads the author page the article links', async () => {
  const read: [string, string | null][] = [];
  const a = await lookUpAuthor({ url: 'https://example.com/a', author: { name: 'Jane Doe', url: 'https://example.com/author/jane' } }, async (url, name) => {
    read.push([url, name]);
    return { ...blank, name, image: 'https://example.com/j.jpg', bio: 'Jane Doe writes.' };
  });
  assert.deepEqual(read, [['https://example.com/author/jane', 'Jane Doe']]);
  assert.equal(a?.photo, 'https://example.com/j.jpg');
  assert.deepEqual(a?.sources, ['https://example.com/author/jane', 'https://example.com/a']);
});

test('lookUpAuthor: a home page of someone else adds nothing', async () => {
  const a = await lookUpAuthor({ url: 'https://example.com/a', author: { name: 'Jane Doe' } }, async () => ({ ...blank, name: 'Site Owner', bio: 'Owns it.', image: 'https://example.com/o.jpg' }));
  assert.deepEqual([a?.name, a?.bio, a?.photo, a?.sources], ['Jane Doe', null, null, ['https://example.com/a']]);
});

test('lookUpAuthor: unsigned post, named on the About page; at most two pages', async () => {
  const read: string[] = [];
  const a = await lookUpAuthor({ url: 'https://example.com/a' }, async (url) => {
    read.push(url);
    return url.endsWith('/about') ? { ...blank, name: 'Jane Doe', bio: 'I am Jane Doe.', about: 'https://example.com/more' } : { ...blank, about: 'https://example.com/about' };
  });
  assert.deepEqual(read, ['https://example.com/', 'https://example.com/about']);
  assert.equal(a?.name, 'Jane Doe');
});

test('lookUpAuthor never reads social profiles or search pages, and gives up without a name', async () => {
  const read: string[] = [];
  const reader = async (url: string) => (read.push(url), null);
  const a = await lookUpAuthor({ url: 'https://medium.com/p/1', author: { name: 'Jane Doe', url: 'https://x.com/jane' } }, reader);
  assert.deepEqual(a?.links, [{ label: 'X', url: 'https://x.com/jane' }]);
  assert.equal(await lookUpAuthor({ url: 'https://medium.com/p/2' }, reader), null);
  assert.deepEqual(read, []);
});

test('cleanArticle rebuilds the author from a page strictly', () => {
  const base = { kind: 'article', url: 'https://example.com/a', blocks: [], title: 'T' };
  const a = cleanArticle({ ...base, author: { name: 'Jane', image: 'javascript:1', url: 'https://example.com/j', evil: 1, links: [{ label: 'X', url: 'file:///x' }] } });
  assert.deepEqual(a?.kind === 'article' && a.author, { name: 'Jane', url: 'https://example.com/j', links: [] });
  const b = cleanArticle({ ...base, author: { name: 5 } });
  assert.equal(b?.kind === 'article' && 'author' in b, false);
});
