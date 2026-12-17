import { featureLabel } from './features.ts';
import type { Settings, SignalType } from './types.ts';

/**
 * The whole recommender "brain": a weighted logistic regression over
 * bag-of-words title features, the domain, and the post kind. It lives on the
 * device and is updated online after every interaction.
 */
export type Model = {
  version: 1;
  bias: number;
  /** feature key -> weight */
  w: Record<string, number>;
  /** Sum of |reward| from real interactions (not seeds) */
  evidence: number;
  /** Sum of |reward| from onboarding topic picks */
  seedEvidence: number;
  counts: Partial<Record<SignalType, number>>;
  /** 1 = the model guessed the sign of a reaction right, 0 = wrong, 0.5 = no opinion */
  hits: number[];
  log: LogEntry[];
};

export type LogEntry = {
  t: number;
  type: SignalType;
  title: string;
  /** Biggest weight changes caused by this signal */
  changes: { label: string; delta: number }[];
};

export const REWARD: Record<SignalType, number> = {
  like: 1,
  unlike: -0.7,
  save: 0.8,
  open: 0.6,
  comments: 0.5,
  hide: -1,
  linger: 0.3,
  read: 0.9,
  skip: -0.25,
  seed: 1,
};

export const LEARNING_RATE: Record<Settings['learningSpeed'], number> = {
  slow: 0.6,
  normal: 1.2,
  fast: 2.4,
};

/** Multiplied into every weight after each signal: lower = forget faster. */
export const DECAY: Record<Settings['memory'], number> = {
  short: 0.99,
  normal: 0.997,
  long: 0.9995,
};

const HIT_WINDOW = 40;
const LOG_SIZE = 40;
/** Evidence needed for ~63% calibration. */
const CALIBRATION_SCALE = 12;
const MAX_SEED_EVIDENCE = 3;

export function emptyModel(): Model {
  return { version: 1, bias: 0, w: {}, evidence: 0, seedEvidence: 0, counts: {}, hits: [], log: [] };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function featureScale(feats: string[]) {
  return feats.length ? 1 / Math.sqrt(feats.length) : 0;
}

/** Sum of feature contributions, without the bias. 0 = no opinion. */
export function rawScore(model: Model, feats: string[]): number {
  const x = featureScale(feats);
  let z = 0;
  for (const f of feats) z += (model.w[f] ?? 0) * x;
  return z;
}

/** Probability-like affinity in (0, 1). */
export function affinity(model: Model, feats: string[]): number {
  return sigmoid(model.bias + rawScore(model, feats));
}

export type UpdateOptions = {
  learningSpeed: Settings['learningSpeed'];
  memory: Settings['memory'];
  title: string;
  now?: number;
};

/**
 * Weighted logistic-regression step. A positive reward pushes the item's
 * features up by reward * (1 - p); a negative one pushes them down by
 * |reward| * p. Saturates naturally: liking something you already love
 * moves little.
 */
export function update(
  prev: Model,
  feats: string[],
  type: SignalType,
  opts: UpdateOptions,
): Model {
  const reward = REWARD[type];
  const lr = LEARNING_RATE[opts.learningSpeed];
  const decay = DECAY[opts.memory];
  const model: Model = { ...prev, w: { ...prev.w }, counts: { ...prev.counts } };

  // Track how well we predicted this reaction before learning from it.
  if (type !== 'seed') {
    const z = rawScore(prev, feats);
    const hit = Math.abs(z) < 0.02 ? 0.5 : Math.sign(z) === Math.sign(reward) ? 1 : 0;
    model.hits = [...prev.hits, hit].slice(-HIT_WINDOW);
  }

  // Forget a little.
  if (decay < 1) {
    for (const k in model.w) {
      const v = model.w[k] * decay;
      if (Math.abs(v) < 0.002) delete model.w[k];
      else model.w[k] = v;
    }
  }

  const p = affinity(model, feats);
  const g = reward > 0 ? reward * (1 - p) : reward * p;
  const x = featureScale(feats);
  const changes: LogEntry['changes'] = [];
  for (const f of feats) {
    const delta = lr * g * x;
    model.w[f] = (model.w[f] ?? 0) + delta;
    changes.push({ label: featureLabel(f), delta });
  }
  model.bias += lr * g * 0.05;

  if (type === 'seed') model.seedEvidence += Math.abs(reward);
  else model.evidence += Math.abs(reward);
  model.counts[type] = (model.counts[type] ?? 0) + 1;

  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  model.log = [
    { t: opts.now ?? Date.now(), type, title: opts.title, changes: changes.slice(0, 4) },
    ...prev.log,
  ].slice(0, LOG_SIZE);
  return model;
}

/** 0..1: how much evidence we have. Drives how much taste beats popularity. */
export function calibration(model: Model): number {
  const e = model.evidence + Math.min(model.seedEvidence * 0.5, MAX_SEED_EVIDENCE);
  return 1 - Math.exp(-e / CALIBRATION_SCALE);
}

/** Calibration in words, for the UI. */
export function calibrationLabel(c: number): string {
  if (c >= 0.85) return 'Tuned';
  if (c >= 0.5) return 'Learning';
  return 'Calibrating';
}

/** Rolling share of reactions whose direction the model guessed right. null = not enough data. */
export function hitRate(model: Model): number | null {
  if (model.hits.length < 8) return null;
  return model.hits.reduce((a, b) => a + b, 0) / model.hits.length;
}

export type Interest = { key: string; label: string; weight: number };

export function interests(model: Model, k = 12): { likes: Interest[]; dislikes: Interest[] } {
  const all = Object.entries(model.w).map(([key, weight]) => ({ key, label: featureLabel(key), weight }));
  return {
    likes: all.filter((i) => i.weight > 0.03).sort((a, b) => b.weight - a.weight).slice(0, k),
    dislikes: all.filter((i) => i.weight < -0.03).sort((a, b) => a.weight - b.weight).slice(0, k),
  };
}

/** Labels of the features that push this item up the most. */
export function explain(model: Model, feats: string[], k = 2): string[] {
  return feats
    .map((f) => ({ f, w: model.w[f] ?? 0 }))
    .filter((c) => c.w > 0.05)
    .sort((a, b) => b.w - a.w)
    .slice(0, k)
    .map((c) => featureLabel(c.f));
}

export function forgetFeature(model: Model, key: string): Model {
  const w = { ...model.w };
  delete w[key];
  return { ...model, w };
}
