import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featureLabel, featuresOf, postType } from './features.ts';
import { topicFeatures } from './topics.ts';
import type { Story } from './types.ts';

const story = (url: string | null, title = 'Something interesting', kind: Story['kind'] = 'story'): Story => ({
  id: '1',
  title,
  url,
  domain: url ? new URL(url).hostname.replace(/^www\./, '') : null,
  points: 10,
  comments: 2,
  author: 'a',
  time: 0,
  text: null,
  kind,
});

test('postType reads papers, code, videos, social posts, news, and blogs from the link', () => {
  const cases: [string, string | null][] = [
    ['https://arxiv.org/abs/1706.03762', 'paper'],
    ['https://example.com/files/report.pdf', 'paper'],
    ['https://github.com/o/r', 'repo'],
    ['https://www.youtube.com/watch?v=x', 'video'],
    ['https://x.com/someone/status/123', 'social'],
    ['https://www.nytimes.com/2026/01/01/tech/x.html', 'news'],
    ['https://someone.substack.com/p/post', 'blog'],
    ['https://jvns.ca/blog/2026/01/01/post/', 'blog'],
    ['https://example.com/product', null],
  ];
  for (const [url, want] of cases) assert.equal(postType(story(url)), want, url);
  assert.equal(postType(story(null, 'Ask HN: anything?', 'ask')), null);
});

test('post types are features you can boost, with readable labels', () => {
  assert.ok(featuresOf(story('https://arxiv.org/abs/1')).includes('t:paper'));
  assert.ok(featuresOf(story('https://ex.com', 'Show HN: a thing', 'show')).includes('k:show'));
  assert.deepEqual(topicFeatures('Papers'), ['t:paper']);
  assert.deepEqual(topicFeatures('Show HN'), ['k:show']);
  assert.equal(featureLabel('t:repo'), 'Code');
  assert.equal(featureLabel('k:ask'), 'Ask HN');
});
