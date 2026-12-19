import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanAnswer, summaryInput } from './aiText.ts';
import type { ABlock } from './articleTypes.ts';

const p = (text: string): ABlock => ({ t: 'p', spans: [{ text }] });
const SOURCE = 'Jane M. Doe works at Example Inc. in Lisbon. The release costs $16,000 and shipped in 2025.';

test('summaryInput keeps a short article whole, without code and pictures', () => {
  assert.equal(summaryInput([p('One.'), { t: 'pre', text: 'code' }, { t: 'img', src: 'https://a/b.png', alt: '' }, p('Two.')]), 'One.\nTwo.');
});

test('summaryInput condenses a long article: whole opening and ending, the middle throughout', () => {
  const blocks = Array.from({ length: 200 }, (_, i) => p(`Paragraph ${i} opens with a sentence of some length. ${'Then it goes on with details. '.repeat(8)}`));
  const out = summaryInput(blocks, 10_000);
  assert.ok(out.length <= 10_000 && out.length > 7_000, String(out.length));
  assert.ok(out.startsWith('Paragraph 0 '));
  assert.ok(out.includes('Paragraph 199 '));
  const seen = [...out.matchAll(/Paragraph (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  // No stretch of the article longer than a tenth of it goes unread.
  assert.ok(seen.every((n, i) => i === 0 || n - seen[i - 1] <= 20), seen.join());
});

test('summaryInput cuts one giant paragraph', () => {
  assert.equal(summaryInput([p('x'.repeat(50_000))], 1000).length, 1000);
});

test('cleanAnswer tidies a good answer', () => {
  assert.equal(cleanAnswer('Here is a summary of the article:\n\n**Jane M. Doe** works at Example Inc. in Lisbon.', SOURCE), 'Jane M. Doe works at Example Inc. in Lisbon.');
});

test('cleanAnswer drops an announcement, but not a sentence that starts with "Here is"', () => {
  const good = 'Jane Doe works at a company in Lisbon, Example.';
  for (const x of ['Here is a summary of the article. ', "Here's a short summary: ", 'Sure! Here is a summary of the article:\n\n', 'Summary: ']) assert.equal(cleanAnswer(x + good, SOURCE), good, x);
  assert.equal(cleanAnswer('Here is the release that costs $16,000 in Lisbon.', SOURCE), 'Here is the release that costs $16,000 in Lisbon.');
});

test('cleanAnswer drops an unfinished last sentence', () => {
  assert.equal(cleanAnswer('Jane Doe works at a company in Lisbon, Example. The release costs $16,000 and it', SOURCE), 'Jane Doe works at a company in Lisbon, Example.');
});

test('cleanAnswer drops guessed genders, made-up names, and made-up numbers', () => {
  const good = 'Jane Doe works at a company in Lisbon, Example.';
  assert.equal(cleanAnswer(`${good} She lives there.`, SOURCE), good);
  assert.equal(cleanAnswer(`${good} She lives there.`, `${SOURCE} She moved.`), `${good} She lives there.`);
  assert.equal(cleanAnswer(`${good} It was built by David M. R. Miller for fun.`, SOURCE), good);
  assert.equal(cleanAnswer(`${good} It costs $18,000 now.`, SOURCE), good);
  assert.equal(cleanAnswer(`${good} It costs $16,000 now.`, SOURCE), `${good} It costs $16,000 now.`);
});

test('cleanAnswer drops an echoed title, refuses copied first-person text, and keeps to a glance', () => {
  const good = 'Jane Doe works at a company in Lisbon, Example.';
  assert.equal(cleanAnswer(`Title: My release\n\n${good}`, SOURCE), good);
  assert.equal(cleanAnswer('I recently shipped a release that costs $16,000 in Lisbon.', SOURCE), null);
  assert.equal(cleanAnswer(`${good} Doe wrote "I shipped it" in 2025.`, SOURCE), `${good} Doe wrote "I shipped it" in 2025.`);
  assert.ok((cleanAnswer(`${good} `.repeat(20), SOURCE) ?? '').split(' ').length <= 55);
});

test('cleanAnswer refuses refusals and empty answers', () => {
  assert.equal(cleanAnswer("I'm sorry, but I cannot help with that request today.", SOURCE), null);
  assert.equal(cleanAnswer('Fine.', SOURCE), null);
});
