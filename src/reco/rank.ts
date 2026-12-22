import { isHidden } from '../lib/moderation.ts';
import { featuresOf, isMuted } from './features.ts';
import { affinity, calibration, explain, type Model } from './model.ts';
import type { FeedItem, Settings, Story } from './types.ts';

/** The classic HN front-page formula: (points - 1)^0.8 / (age_hours + 2)^1.8 */
export function hnGravity(s: Story, nowSec: number): number {
  const ageH = Math.max(0, (nowSec - s.time) / 3600);
  return Math.pow(Math.max(s.points - 1, 0), 0.8) / Math.pow(ageH + 2, 1.8);
}

/** Map each value to its percentile in [0, 1]. Ties share the average rank. */
export function percentiles(values: number[]): number[] {
  if (values.length <= 1) return values.map(() => 0.5);
  const sorted = [...values].sort((a, b) => a - b);
  const lower = (v: number) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
    return lo;
  };
  const upper = (v: number) => {
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= v) lo = m + 1; else hi = m; }
    return lo - 1;
  };
  return values.map((v) => (lower(v) + upper(v)) / 2 / (values.length - 1));
}

/** Discovery never drops below this while the model is still cold. */
const COLD_START_DISCOVERY = 0.35;

export function effectiveDiscovery(model: Model, settings: Settings): number {
  return Math.max(settings.discovery, COLD_START_DISCOVERY * (1 - calibration(model)));
}

/** How much your taste (vs HN votes) drives the For You order, 0..1. */
export function tasteWeight(model: Model, settings: Settings): number {
  return calibration(model) * (1 - settings.popularity);
}

export type RankContext = {
  model: Model;
  settings: Settings;
  /** Already shown or queued story IDs */
  exclude: Set<string>;
  /** Domains of the last cards in the feed, newest last (for diversity) */
  recentDomains: string[];
  nowSec: number;
  rng?: () => number;
  /** Only stories with this feature key, e.g. "w:rust" */
  focus?: string | null;
};

export function eligible(pool: Story[], ctx: RankContext): Story[] {
  const { settings, exclude } = ctx;
  return pool.filter(
    (s) =>
      !exclude.has(s.id) &&
      s.points >= settings.minPoints &&
      !isMuted(s, settings.muted) &&
      !isHidden(s, settings) &&
      (!ctx.focus || featuresOf(s).includes(ctx.focus)),
  );
}

/** Pick the next `n` cards for the feed, using the model as it is right now. */
export function nextBatch(pool: Story[], ctx: RankContext, n: number): FeedItem[] {
  const { model, settings, nowSec } = ctx;
  const rng = ctx.rng ?? Math.random;
  const cands = eligible(pool, ctx);
  if (cands.length === 0) return [];

  if (settings.mode === 'top') {
    // Real front-page order first, then everything else by the HN formula.
    return cands
      .map((s) => ({ s, g: hnGravity(s, nowSec) }))
      .sort((a, b) => (a.s.hnRank ?? Infinity) - (b.s.hnRank ?? Infinity) || b.g - a.g)
      .slice(0, n)
      .map(({ s }) => ({ story: s, reason: { kind: 'hn', because: [], rank: s.hnRank } }));
  }
  if (settings.mode === 'new') {
    return [...cands]
      .sort((a, b) => b.time - a.time)
      .slice(0, n)
      .map((s) => ({ story: s, reason: { kind: 'new', because: [] } }));
  }

  // --- For You ---
  const feats = cands.map(featuresOf);
  const aff = feats.map((f) => affinity(model, f));
  const affPct = percentiles(aff);
  const popPct = percentiles(cands.map((s) => hnGravity(s, nowSec)));
  const tw = tasteWeight(model, settings);
  const score = cands.map((_, i) => tw * affPct[i] + (1 - tw) * popPct[i]);
  const order = cands.map((_, i) => i).sort((a, b) => score[b] - score[a]);

  // Discovery candidates: below-median affinity, but still decent on HN.
  const discovery = cands
    .map((_, i) => i)
    .filter((i) => affPct[i] < 0.5)
    .sort((a, b) => popPct[b] - popPct[a]);
  const discoveryTop = discovery.slice(0, Math.max(10, Math.ceil(discovery.length / 2)));

  const used = new Set<number>();
  const domains = [...ctx.recentDomains];
  const pDiscovery = effectiveDiscovery(model, settings);
  const out: FeedItem[] = [];

  const domainOk = (i: number) => {
    if (!settings.diversity) return true;
    const d = cands[i].domain;
    return !d || !domains.slice(-2).includes(d);
  };
  const take = (i: number, item: FeedItem) => {
    used.add(i);
    domains.push(cands[i].domain ?? '');
    out.push(item);
  };

  while (out.length < n && used.size < cands.length) {
    if (rng() < pDiscovery) {
      const open = discoveryTop.filter((i) => !used.has(i));
      if (open.length) {
        // Weighted toward more popular items so exploration isn't junk.
        const weights = open.map((i) => 0.2 + popPct[i] * popPct[i]);
        let r = rng() * weights.reduce((a, b) => a + b, 0);
        let pick = open[open.length - 1];
        for (let j = 0; j < open.length; j++) {
          r -= weights[j];
          if (r <= 0) { pick = open[j]; break; }
        }
        take(pick, { story: cands[pick], reason: { kind: 'discovery', because: [] } });
        continue;
      }
    }
    const next =
      order.find((i) => !used.has(i) && domainOk(i)) ?? order.find((i) => !used.has(i));
    if (next === undefined) break;
    const because = explain(model, feats[next]);
    const tasteLed = tw >= 0.2 && because.length > 0 && affPct[next] >= 0.5;
    take(next, {
      story: cands[next],
      reason: tasteLed ? { kind: 'taste', because } : { kind: 'popular', because: [] },
    });
  }
  return out;
}
