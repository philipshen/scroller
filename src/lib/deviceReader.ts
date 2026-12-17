import type { ArticleResult } from './articleTypes';
import { checkUrl } from './urlSafety';

/**
 * Reader view from a full browser visit: a hidden WebView (DeviceReaderHost)
 * loads the story's page like a normal browser, runs the engine's page reader
 * on it (src/engine/live.ts), and sends the article back. Used when the page's
 * HTML alone gives no article (bot walls, JavaScript-only sites) and for
 * paywalled sites (the WebView has the user's logins).
 */

export type DeviceJob = { id: number; url: string; finish: (r: ArticleResult | null) => void };

const pending: DeviceJob[] = [];
let wake: (() => void) | null = null;
let nextId = 1;
/** Give up if no host picks the job up (for example, the feed is not mounted). */
const QUEUE_TIMEOUT_MS = 30_000;

/** Links the phone will load in the background: http(s) only, no local or private addresses. */
export function deviceCanLoad(url: string): boolean {
  if (url.startsWith('about:')) return true;
  try {
    checkUrl(url);
    return true;
  } catch {
    return false;
  }
}

export function readOnDevice(url: string): Promise<ArticleResult | null> {
  if (!deviceCanLoad(url)) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const job: DeviceJob = {
      id: nextId++,
      url,
      finish: (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      },
    };
    const timer = setTimeout(() => {
      const i = pending.indexOf(job);
      if (i >= 0) pending.splice(i, 1);
      job.finish(null);
    }, QUEUE_TIMEOUT_MS);
    pending.push(job);
    wake?.();
  });
}

/** For the host: take the next job, and get told when new ones arrive. */
export function takeDeviceJob(): DeviceJob | undefined {
  return pending.shift();
}

export function onDeviceJobs(fn: () => void): () => void {
  wake = fn;
  if (pending.length) fn();
  return () => {
    if (wake === fn) wake = null;
  };
}
