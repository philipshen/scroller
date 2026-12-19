/** Article summaries, made on the phone (lib/localModel) and kept with the cached stories. */
import { useEffect, useState } from 'react';
import { MIN_SUMMARY_WORDS, SUMMARY_RULES, summaryInput, summaryPrompt } from './aiText';
import type { ArticleResult } from './articleTypes';
import { isTemporary } from './article';
import { askModel, useLocalModel } from './localModel';
import { readJson, writeJson } from './storage';

/** Bump when the rules change, so that old summaries are made again. */
const VERSION = 1;
/** A story must stay on screen this long first: swiping past costs nothing. */
const DWELL_MS = 500;

type Article = Extract<ArticleResult, { kind: 'article' }>;
type Stored = { v: number; text: string };

/** This session's summaries by article (articleKey in lib/article); null: there will be none. */
const known = new Map<string, string | null>();

/** Long enough to need a summary, and all there (a summary of a paywall's teaser would mislead). */
function worthIt(a: ArticleResult | null): a is Article {
  if (a?.kind !== 'article' || a.words < MIN_SUMMARY_WORDS) return false;
  return !a.paywall || (a.paywall === 'likely' && a.words >= 500);
}

/**
 * The summary of an article. `pending`: one is coming, so keep its place.
 * `active`: the story is the one on screen; only that one is summarized.
 */
export function useSummary(key: string, article: ArticleResult | null, on: boolean, active: boolean): { text: string | null; pending: boolean } {
  const model = useLocalModel();
  const [, redraw] = useState(0);
  const wanted = on && model.status === 'ready' && worthIt(article);
  useEffect(() => {
    if (!wanted || !active || known.has(key) || !worthIt(article)) return;
    const ctrl = new AbortController();
    const finish = (text: string | null) => {
      known.set(key, text);
      redraw((n) => n + 1);
    };
    const t = setTimeout(async () => {
      try {
        const kept = isTemporary(key) ? null : await readJson<Stored>('summaries', key);
        if (kept?.v === VERSION) return finish(kept.text);
        const text = await askModel({ rules: SUMMARY_RULES, prompt: (max) => summaryPrompt(article.title, summaryInput(article.blocks, max)) }, ctrl.signal);
        // The same articles that stay on the phone themselves (see fetchArticle).
        if (text && !isTemporary(key) && !article.paywall) void writeJson('summaries', key, { v: VERSION, text } satisfies Stored);
        finish(text);
      } catch {
        // Cancelled: the story left the screen. It starts again when it comes back.
      }
    }, DWELL_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [wanted, active, key, article]);
  const text = wanted ? (known.get(key) ?? null) : null;
  return { text, pending: wanted && !known.has(key) };
}
