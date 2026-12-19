/**
 * Fetch stories ahead of time, so they open at once:
 *
 *  - In the background, every hour or so (when the system allows it; on iOS
 *    often only overnight or while charging): the top stories on HN. The
 *    reader engine needs a WebView, which does not run in the background, so
 *    this keeps each page's HTML (lib/storage, "raw"); opening the story then
 *    only parses it. Social posts need no engine and are kept finished.
 *  - While you scroll: the next few stories of the feed, the same way.
 *
 * Videos, PDFs, GitHub, and arXiv links are left to the reader.
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { paywallFromDomain } from './paywall';
import { fetchPage } from './article';
import { fetchPool } from './hn';
import { arxivId, githubTarget } from './sites';
import { fromSocial, socialTarget } from './social';
import { hasArticle, loadRaw, pruneStorage, saveArticle, saveRaw } from './storage';
import { videoEmbed } from './video';

export const PRECACHE_TASK = 'hnscroll-precache';
/** Stay well inside the time the system gives a background task. */
const BUDGET_MS = 25_000;
const TOP = 30;
const INTERVAL_MINUTES = 60;

/** Fetch one story's page ahead of time. Does nothing when it is already on the phone. */
export async function precacheStory(id: string, url: string | null): Promise<void> {
  if (!url || paywallFromDomain(url) || videoEmbed(url) || githubTarget(url) || arxivId(url)) return;
  if ((await hasArticle(id)) || (await loadRaw(id))) return;
  const social = socialTarget(url);
  if (social) {
    const post = await fromSocial(social, url);
    if (post) saveArticle(id, post);
    return;
  }
  const f = await fetchPage(url, { pdf: false });
  if (f.kind === 'html') saveRaw(id, f.page);
}

// Must be defined at the top level of a module the app loads at start.
TaskManager.defineTask(PRECACHE_TASK, async () => {
  const start = Date.now();
  try {
    const pool = await fetchPool(24, 20);
    const top = pool
      .filter((s) => s.hnRank && s.url)
      .sort((a, b) => a.hnRank! - b.hnRank!)
      .slice(0, TOP);
    for (const s of top) {
      if (Date.now() - start > BUDGET_MS) break;
      await precacheStory(s.id, s.url).catch(() => {});
    }
    pruneStorage();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Ask the system to run the task now and then. Safe to call on every start. */
export async function registerPrecache(): Promise<void> {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(PRECACHE_TASK)) return;
    await BackgroundTask.registerTaskAsync(PRECACHE_TASK, { minimumInterval: INTERVAL_MINUTES });
  } catch {
    // Not available here (for example the iOS simulator): stories load when opened.
  }
}

// ---------- While scrolling ----------

const queue: { id: string; url: string | null }[] = [];
const queued = new Set<string>();
let running = 0;
const CONCURRENT = 2;

function pump() {
  while (running < CONCURRENT && queue.length) {
    const job = queue.shift()!;
    running++;
    precacheStory(job.id, job.url)
      .catch(() => {})
      .finally(() => {
        running--;
        pump();
      });
  }
}

/** Fetch these stories' pages in the background, two at a time, each once per session. */
export function prefetchStories(stories: { id: string; url: string | null }[]) {
  for (const s of stories) {
    if (queued.has(s.id)) continue;
    queued.add(s.id);
    queue.push(s);
  }
  pump();
}
