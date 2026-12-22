import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shakeDetector } from './shake.ts';

const rest = { x: 0, y: 0, z: -1 };
const jolt = { x: 2.6, y: 0.4, z: -1 };

test('a phone at rest or in a normal hand is not a shake', () => {
  const d = shakeDetector();
  for (let t = 0; t < 5000; t += 80) assert.equal(d(t % 160 ? rest : { x: 0.5, y: 0.6, z: -1 }, t), false);
});

test('a single bump is not a shake', () => {
  const d = shakeDetector();
  assert.equal(d(jolt, 0), false);
  assert.equal(d(jolt, 80), false);
  assert.equal(d(rest, 160), false);
  assert.equal(d(jolt, 3000), false);
});

test('shaking fires once, then rests', () => {
  const d = shakeDetector();
  let fired = 0;
  for (let t = 0; t < 2000; t += 80) if (d(t % 160 ? rest : jolt, t)) fired++;
  assert.equal(fired, 1);
  for (let t = 4800; t < 5800; t += 80) if (d(t % 160 ? rest : jolt, t)) fired++;
  assert.equal(fired, 2);
});
