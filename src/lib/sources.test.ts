import assert from 'node:assert/strict';
import test from 'node:test';
import type { Story } from '../reco/types.ts';
import type { Comment } from './hn.ts';
import { commentSources, paperId, rankSources, relatedStories, sourceQuery } from './sources.ts';

const story: Story = {
  title: 'Rubin telescope maps southern sky',
  url: 'https://www.ft.com/news',
  domain: 'ft.com',
  id: '1',
  points: 30,
  comments: 3,
  author: 'alice',
  time: 12345,
  kind: 'story',
  text: null,
};
const comment = (html: string, children: Comment[] = []): Comment => ({
  html,
  children,
  id: '72',
  author: 'bob',
  time: 0,
  descendants: 0,
});

test('finds a nested possible copy without returning its body or guessing based on length alone', () => {
  const body = 'unrelated '.repeat(500);
  const found = commentSources(story, [comment(body, [comment('Full text below: ' + body)]), comment('Full article?')]);
  assert.equal(found.length, 1);
  assert.equal(found[0].commentId, '72');
  assert.ok(!JSON.stringify(found).includes('unrelated'));
});

test('identifies contextual links and keeps the publisher gift URL intact', () => {
  const comments = [
    comment(
      'Gift link: <a href="https://ft.com/news?token=1&amp;key=2">link</a><p>Original source <a href="https://rubin.edu/a">Rubin Observatory</a>',
    ),
  ];
  const found = rankSources(story, commentSources(story, comments));
  assert.deepEqual(
    found.map((f) => f.url),
    ['https://ft.com/news?token=1&key=2', 'https://rubin.edu/a'],
  );
  assert.equal(found[0].label, 'Possible gift link');
});

test('rejects unsafe URLs, mirrors, repeat publishers and duplicates', () => {
  const urls = [
    'file:///foo',
    'https://192.168.1.2/foo',
    'https://user@rubin.edu/',
    'https://archive.ph/s',
    'https://wsj.com/a',
    'https://ft.com/b',
    'https://rubin.edu/a?utm_source=hn',
    'https://rubin.edu/a#title',
  ];
  const found = rankSources(
    story,
    urls.map((url) => ({ url, title: 'Example', label: 'Example', score: 42 })),
  );
  assert.equal(found.length, 1);
  assert.equal(new URL(found[0].url).hostname, 'rubin.edu');
});

test('matches a timely submission, ignoring the original, weak overlap and old stories', () => {
  const other = { ...story, id: '2', url: 'https://rubin.edu/', title: 'The Rubin telescope maps the night sky' };
  assert.equal(relatedStories(story, [story, other, { ...other, title: 'A new sky' }, { ...other, time: 9999999 }]).length, 1);
  assert.equal(sourceQuery(story.title), 'telescope southern rubin');
});

test('resolves DOI and Nature article paths', () => {
  assert.equal(paperId('https://doi.org/10.1038/nature12373?ref=hn'), '10.1038/nature12373');
  assert.equal(paperId('https://www.nature.com/articles/nature12373'), '10.1038/nature12373');
  assert.equal(paperId('https://notnature.com/articles/a'), null);
});
