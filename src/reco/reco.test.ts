import assert from 'node:assert/strict';
import { test } from 'node:test';
import { featuresOf, isMuted, tokenize } from './features.ts';
import { calibration, emptyModel, hitRate, interests, update, type Model } from './model.ts';
import { nextBatch, percentiles } from './rank.ts';
import { DEFAULT_SETTINGS, type Settings, type Story } from './types.ts';

const NOW = 1_800_000_000;
let nextId = 1;
function story(title: string, domain: string, points = 50, ageH = 5): Story {
  return {
    id: String(nextId++), title, url: `https://${domain}/x`, domain, points, comments: 10,
    author: 'a', time: NOW - ageH * 3600, text: null, kind: title.startsWith('Show HN') ? 'show' : 'story',
  };
}
const opts = { learningSpeed: 'normal', memory: 'normal', title: 't' } as const;

test('tokenize drops stopwords, prefixes, numbers; folds plurals', () => {
  assert.deepEqual(tokenize('Show HN: I built a Rust compiler in 2024'), ['rust', 'compiler']);
  assert.deepEqual(tokenize('Why databases are hard'), ['database', 'hard']);
  assert.ok(tokenize('C++ and C# tips').includes('c++'));
});

test('features include domain and kind', () => {
  const f = featuresOf(story('Show HN: Rust thing', 'github.com'));
  assert.ok(f.includes('w:rust') && f.includes('d:github.com') && f.includes('k:show'));
});

test('muting works for words, phrases and domains', () => {
  const s = story('The crypto market crashes again', 'news.bloomberg.com');
  assert.ok(isMuted(s, ['crypto']));
  assert.ok(isMuted(s, ['bloomberg.com']));
  assert.ok(isMuted(s, ['market crashes']));
  assert.ok(!isMuted(s, ['rust']));
});

test('percentiles handle ties', () => {
  assert.deepEqual(percentiles([1, 1, 1]), [0.5, 0.5, 0.5]);
  assert.deepEqual(percentiles([3, 1, 2]), [1, 0, 0.5]);
});

test('calibration grows with evidence and model learns a topic', () => {
  let m: Model = emptyModel();
  assert.equal(calibration(m), 0);
  const rust = featuresOf(story('Rust async runtime internals', 'github.com'));
  const crypto = featuresOf(story('Crypto token exchange collapse', 'coindesk.com'));
  for (let i = 0; i < 15; i++) {
    m = update(m, rust, 'like', opts);
    m = update(m, crypto, 'hide', opts);
  }
  assert.ok(calibration(m) > 0.8, `calibration ${calibration(m)}`);
  const { likes, dislikes } = interests(m);
  assert.ok(likes.some((i) => i.label === 'rust'));
  assert.ok(dislikes.some((i) => i.label === 'crypto'));
  assert.ok((hitRate(m) ?? 0) > 0.8);
});

test('skip on an already-disliked item does not raise it', () => {
  let m = emptyModel();
  const f = featuresOf(story('Crypto token exchange', 'coindesk.com'));
  m = update(m, f, 'hide', opts);
  const before = m.w['w:crypto'];
  m = update(m, f, 'skip', opts);
  assert.ok(m.w['w:crypto'] < before);
});

function pool(): Story[] {
  const out: Story[] = [];
  for (let i = 0; i < 30; i++) out.push(story(`Rust ownership trick ${i}`, `rust${i}.dev`, 20));
  for (let i = 0; i < 30; i++) out.push(story(`Election politics debate ${i}`, `news${i}.com`, 400));
  return out;
}

test('cold start follows HN popularity; trained model follows taste', () => {
  const settings: Settings = { ...DEFAULT_SETTINGS, discovery: 0 };
  const p = pool();
  const ctx = { settings, exclude: new Set<string>(), recentDomains: [], nowSec: NOW, rng: () => 0.99 };
  const cold = nextBatch(p, { ...ctx, model: emptyModel() }, 10);
  assert.ok(cold.filter((c) => c.story.title.startsWith('Election')).length >= 8);

  let m = emptyModel();
  for (let i = 0; i < 25; i++) {
    m = update(m, featuresOf(p[i % 5]), 'like', opts);
    m = update(m, featuresOf(p[30 + (i % 5)]), 'hide', opts);
  }
  const warm = nextBatch(p, { ...ctx, model: m }, 10);
  const rustCount = warm.filter((c) => c.story.title.startsWith('Rust')).length;
  assert.ok(rustCount >= 8, `rust ${rustCount}`);
  assert.ok(warm.some((c) => c.reason.kind === 'taste' && c.reason.because.includes('rust')));
});

test('discovery slots come from outside the usual interests', () => {
  const p = pool();
  let m = emptyModel();
  for (let i = 0; i < 25; i++) {
    m = update(m, featuresOf(p[i % 5]), 'like', opts);
    m = update(m, featuresOf(p[30 + (i % 5)]), 'hide', opts);
  }
  const settings: Settings = { ...DEFAULT_SETTINGS, discovery: 0.5, popularity: 0 };
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = nextBatch(p, { model: m, settings, exclude: new Set(), recentDomains: [], nowSec: NOW, rng }, 20);
  const disc = out.filter((c) => c.reason.kind === 'discovery');
  assert.ok(disc.length >= 4, `discovery ${disc.length}`);
  assert.ok(disc.every((c) => c.story.title.startsWith('Election')));
});

test('top and new modes ignore the model', () => {
  const p = pool();
  const base = { model: emptyModel(), exclude: new Set<string>(), recentDomains: [], nowSec: NOW };
  const top = nextBatch(p, { ...base, settings: { ...DEFAULT_SETTINGS, mode: 'top' } }, 5);
  assert.ok(top.every((c) => c.reason.kind === 'hn' && c.story.points === 400));
  const fresh = nextBatch(p, { ...base, settings: { ...DEFAULT_SETTINGS, mode: 'new' } }, 5);
  assert.ok(fresh.every((c) => c.reason.kind === 'new'));
});

test('HN Top follows the real front-page order when known', () => {
  const p = pool();
  p[3] = { ...p[3], hnRank: 2 };
  p[40] = { ...p[40], hnRank: 1 };
  const base = { model: emptyModel(), exclude: new Set<string>(), recentDomains: [], nowSec: NOW };
  const top = nextBatch(p, { ...base, settings: { ...DEFAULT_SETTINGS, mode: 'top' } }, 3);
  assert.deepEqual(top.slice(0, 2).map((c) => c.story.id), [p[40].id, p[3].id]);
  assert.equal(top[0].reason.rank, 1);
});

test('focus keeps only stories with that feature', () => {
  const p = pool();
  const out = nextBatch(p, { model: emptyModel(), settings: DEFAULT_SETTINGS, exclude: new Set(), recentDomains: [], nowSec: NOW, focus: 'w:rust' }, 10);
  assert.ok(out.length > 0 && out.every((c) => c.story.title.startsWith('Rust')));
});
