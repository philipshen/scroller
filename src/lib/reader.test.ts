import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { extractFromHtml as extract, htmlToBlocks as toBlocks } from '../engine/core.ts';
import { parseItemPage } from './hnAccount.ts';
import { cleanArticle } from './articleSafety.ts';
import { checkUrl, isPrivateAddress } from './urlSafety.ts';
import { videoEmbed } from './video.ts';

// The engine runs with the WebView's DOMParser; tests use linkedom instead.
const parse = (html: string) => parseHTML(html).document as unknown as Document;
const extractFromHtml = (html: string, url: string, canFrame: boolean) => extract(html, url, canFrame, parse);
const htmlToBlocks = (html: string, base: string, title = '') => toBlocks(html, base, parse, title);

test('htmlToBlocks keeps structure, styles, links, images, lists', () => {
  const html = `<h2>The Title</h2><p>Hello <b>bold</b> and <a href="/x">link</a>.<img src="/a.png" width="600" height="300"></p>
    <ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul><blockquote><p>quoted</p></blockquote>
    <pre><code>let x = 1;</code></pre><figure><img data-src="b.jpg"><figcaption> Cap </figcaption></figure><hr>`;
  const b = htmlToBlocks(html, 'https://ex.com/post/', 'The Title');
  assert.deepEqual(b.map((x) => x.t), ['p', 'img', 'li', 'li', 'li', 'quote', 'pre', 'img', 'hr']);
  assert.deepEqual(b[0], { t: 'p', spans: [{ text: 'Hello ' }, { text: 'bold', b: true }, { text: ' and ' }, { text: 'link', href: 'https://ex.com/x' }, { text: '.' }] });
  assert.deepEqual(b[1], { t: 'img', src: 'https://ex.com/a.png', alt: '', ratio: 2 });
  assert.equal(b[3].t === 'li' && b[3].depth, 1);
  assert.equal(b[7].t === 'img' && b[7].caption, 'Cap');
});

test('extractFromHtml finds the article and falls back on short pages', () => {
  const para = '<p>' + 'Words about compilers and memory safety. '.repeat(30) + '</p>';
  const html = `<html><head><title>T</title><meta property="og:image" content="/og.png"></head>
    <body><nav>menu</nav><article><h1>T</h1>${para}${para}</article><footer>c</footer></body></html>`;
  const r = extractFromHtml(html, 'https://ex.com/a', true);
  assert.equal(r.kind, 'article');
  if (r.kind === 'article') {
    assert.equal(r.leadImage, 'https://ex.com/og.png');
    assert.ok(r.minutes >= 1 && r.blocks.length >= 2);
    assert.ok(r.excerpt.startsWith('Words about compilers'));
  }
  const short = extractFromHtml('<html><body><p>Hi</p></body></html>', 'https://ex.com', false);
  assert.deepEqual([short.kind, short.kind === 'page' && short.frameable], ['page', false]);
});

test('videoEmbed recognizes YouTube and Vimeo', () => {
  assert.equal(videoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(videoEmbed('https://youtu.be/dQw4w9WgXcQ?t=3')?.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(videoEmbed('https://vimeo.com/123456')?.embedUrl, 'https://player.vimeo.com/video/123456');
  assert.equal(videoEmbed('https://example.com/watch?v=1'), null);
});

test('parseItemPage reads vote/unvote links, fave state, and hmac (logged in)', () => {
  const html = `<span class="pagetop"><a id='me' href="user?id=phil">phil</a> | <a id='logout' href="logout?auth=z">logout</a></span>
    <a id='up_100' class='clicky nosee' href='vote?id=100&amp;how=up&amp;auth=aa&amp;goto=item%3Fid%3D100'></a>
    <a id='un_100' class='clicky' href='vote?id=100&amp;how=un&amp;auth=aa&amp;goto=item%3Fid%3D100'>unvote</a>
    <a id='up_101' class='clicky' href='vote?id=101&amp;how=up&amp;auth=bb&amp;goto=item%3Fid%3D100#101'></a>
    <a href="fave?id=100&amp;un=t&amp;auth=cc">un&#8209;favorite</a>
    <form action="comment" method="post"><input type="hidden" name="parent" value="100"><input type="hidden" name="hmac" value="dd"></form>`;
  const p = parseItemPage(html);
  assert.equal(p.loggedInAs, 'phil');
  assert.deepEqual(Object.keys(p.up), ['101']);
  assert.deepEqual(Object.keys(p.un), ['100']);
  assert.deepEqual(p.fave, { href: 'fave?id=100&un=t&auth=cc', faved: true });
  assert.equal(p.hmac, 'dd');
  assert.equal(p.logout, 'logout?auth=z');
});

test('parseItemPage ignores logged-out links (no auth token)', () => {
  const html = `<a href="login?goto=item%3Fid%3D1">login</a><a id='up_1' href='vote?id=1&amp;how=up&amp;goto=item%3Fid%3D1'></a><a href="fave?id=1">favorite</a>`;
  const p = parseItemPage(html);
  assert.deepEqual([p.loggedInAs, Object.keys(p.up).length, p.fave], [null, 0, null]);
});

test('htmlToBlocks drops leading crumbs like "Back" and dates', () => {
  const b = htmlToBlocks('<p>Back</p><p>December 15, 2026</p><p>min</p><p>Remote access, reimagined. This is the real first paragraph.</p>', 'https://ex.com');
  assert.equal(b.length, 1);
});

test('htmlToBlocks keeps a real short first paragraph but drops a lone date', () => {
  assert.equal(htmlToBlocks('<p>Short intro.</p><p>' + 'Long text here. '.repeat(5) + '</p>', 'https://ex.com').length, 2);
  assert.equal(htmlToBlocks('<p>March 3, 2026</p><p>' + 'Long text here. '.repeat(5) + '</p>', 'https://ex.com').length, 1);
});

test('isPrivateAddress covers private, loopback, link-local, mapped', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1'])
    assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '104.16.0.1', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
  // IPv6: only global unicast is public.
  for (const ip of ['::7f00:1', 'fec0::1', '2002:7f00:1::', '2001:0:1::1', '2001:db8::1', '100::1']) assert.ok(isPrivateAddress(ip), ip);
});

test('checkUrl refuses schemes, ports, credentials, internal hosts, private literals', () => {
  for (const u of ['file:///etc/passwd', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://localhost/', 'http://db.internal/', 'http://intranet/', 'https://example.com:8443/', 'https://user:pw@example.com/', 'gopher://example.com/'])
    assert.throws(() => checkUrl(u), u);
  assert.equal(checkUrl('https://example.com/a?b=1').hostname, 'example.com');
  assert.equal(checkUrl('http://example.com:80/').hostname, 'example.com');
});

test('htmlToBlocks leaves out SVGs, avatars, logos, small images, and share lines', () => {
  const text = '<p>' + 'Real article text about databases and search. '.repeat(4) + '</p>';
  const b = htmlToBlocks(
    `<img src="/Logo.svg"><p>Share this Post:</p><img src="/u/avatar-42.jpg"><img class="author-photo" src="/a.jpg">
     <img src="/tiny.png" width="48" height="48"><img src="/site-logo.png">${text}<img src="/chart.png" width="800" height="400">`,
    'https://ex.com/post',
  );
  assert.deepEqual(b.map((x) => x.t), ['p', 'img']);
  assert.equal(b[1].t === 'img' && b[1].src, 'https://ex.com/chart.png');
});

test('cleanArticle rebuilds page reader results: web links only, known fields only', () => {
  const raw = {
    kind: 'article',
    url: 'https://ex.com/a',
    title: 'T',
    byline: null,
    siteName: null,
    leadImage: 'javascript:alert(1)',
    excerpt: 'e',
    words: 300,
    minutes: 2,
    pdfUrl: 'https://evil.example/x.pdf',
    blocks: [
      { t: 'p', spans: [{ text: 'a', href: 'javascript:alert(1)' }, { text: 'b', href: 'https://ok.example' }] },
      { t: 'img', src: 'file:///etc/passwd', alt: '' },
      { t: 'script', text: 'x' },
    ],
  };
  const r = cleanArticle(raw);
  assert.ok(r && r.kind === 'article');
  if (r?.kind !== 'article') return;
  assert.equal(r.leadImage, null);
  assert.equal('pdfUrl' in r, false);
  assert.deepEqual(r.blocks, [{ t: 'p', spans: [{ text: 'a' }, { text: 'b', href: 'https://ok.example' }] }]);
  assert.equal(cleanArticle({ kind: 'page', url: 'https://ex.com' }), null);
  assert.equal(cleanArticle({ ...raw, url: 'file:///x' }), null);
});
