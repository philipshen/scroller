import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Comment } from './hn.ts';
import { parseItemPage } from './hnAccount.ts';
import { isHidden, reportEmail, withoutHidden } from './moderation.ts';

const c = (id: string, author: string, children: Comment[] = []): Comment => ({
  id,
  author,
  time: 0,
  html: `text ${id}`,
  children,
  descendants: children.reduce((n, k) => n + 1 + k.descendants, 0),
});
const none = { blocked: [], reported: [] };

test('nothing blocked or reported: the same list', () => {
  const list = [c('1', 'a')];
  assert.equal(withoutHidden(list, none), list);
});

test('a blocked user is gone at every depth, and the counts follow', () => {
  const out = withoutHidden([c('1', 'a', [c('2', 'bad'), c('3', 'b', [c('4', 'bad')])]), c('5', 'bad')], { ...none, blocked: ['bad'] });
  assert.deepEqual(out.map((x) => x.id), ['1']);
  assert.deepEqual(out[0].children.map((x) => x.id), ['3']);
  assert.equal(out[0].descendants, 1);
});

test('a hidden comment with replies from others stays as an empty stub', () => {
  const [stub] = withoutHidden([c('1', 'bad', [c('2', 'a')])], { ...none, blocked: ['bad'] });
  assert.equal(stub.hidden, true);
  assert.equal(stub.html, null);
  assert.equal(stub.author, null);
  assert.equal(stub.children[0].html, 'text 2');
});

test('a reported post is hidden, its author is not', () => {
  const by = { ...none, reported: ['1'] };
  assert.equal(isHidden({ id: '1', author: 'a' }, by), true);
  assert.equal(isHidden({ id: '2', author: 'a' }, by), false);
});

test('the report email goes to the moderators with the link', () => {
  const m = reportEmail({ id: '42', author: 'x' });
  assert.ok(m.startsWith('mailto:hn@ycombinator.com?'));
  assert.ok(decodeURIComponent(m).includes('item?id=42'));
});

test("the flag link on an item's page", () => {
  const me = '<a id="me" href="user?id=me">me</a>';
  assert.deepEqual(parseItemPage(`${me}<a href="flag?id=1&amp;auth=ab&amp;goto=item%3Fid%3D1">flag</a>`).flag, { href: 'flag?id=1&auth=ab&goto=item%3Fid%3D1', flagged: false });
  assert.equal(parseItemPage(`${me}<a href="flag?id=1&amp;auth=ab&amp;un=t">unflag</a>`).flag?.flagged, true);
  assert.equal(parseItemPage(me).flag, null);
});
