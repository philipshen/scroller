/**
 * Reading history (everything you scrolled past or read) is kept apart from
 * the rest of your data: one file per day in the cache folder
 * (lib/storage, `history/`). It counts against the cache size limit, so when
 * the phone's cache is full the oldest days go first. Likes, saves, and
 * highlights stay in the app's own storage and are never dropped.
 */
import { File } from 'expo-file-system';
import { cacheDir, onPruned } from '../lib/storage';
import type { HistoryEntry } from './store';

type History = Record<string, HistoryEntry>;

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** What each day file holds now (as written), to write only the days that changed. */
const written = new Map<string, string>();
/** Days the size limit removed this session: not written again (they come back from memory otherwise). */
let prunedUpTo = '';

onPruned((folder, name) => {
  if (folder !== 'history') return;
  const day = name.replace(/\.json$/, '');
  written.delete(day);
  if (day > prunedUpTo) prunedUpTo = day;
});

/** Every day file, merged (the newest entry for a story wins). */
export async function loadHistory(): Promise<History> {
  const out: History = {};
  const d = cacheDir('history');
  if (!d) return out;
  let files: File[] = [];
  try {
    files = d.list().filter((x): x is File => x instanceof File && x.name.endsWith('.json'));
  } catch {
    return out;
  }
  for (const f of files) {
    try {
      const text = await f.text();
      written.set(f.name.replace(/\.json$/, ''), text);
      const day = JSON.parse(text) as History;
      for (const [id, e] of Object.entries(day)) if (!out[id] || out[id].at < e.at) out[id] = e;
    } catch {
      // A damaged file: skip it.
    }
  }
  return out;
}

/** Write the history: each story under the day it was last touched. Only changed days are written. */
export async function saveHistory(h: History): Promise<void> {
  const d = cacheDir('history');
  if (!d) return;
  const days = new Map<string, History>();
  for (const [id, e] of Object.entries(h)) {
    const day = dayOf(e.at);
    if (prunedUpTo && day <= prunedUpTo) continue;
    let bucket = days.get(day);
    if (!bucket) days.set(day, (bucket = {}));
    bucket[id] = e;
  }
  for (const [day, bucket] of days) {
    const text = JSON.stringify(bucket);
    if (written.get(day) === text) continue;
    try {
      const f = new File(d, `${day}.json`);
      if (!f.exists) f.create();
      await f.write(text);
      written.set(day, text);
    } catch {}
  }
  // Days that no longer hold anything (their stories moved to a later day).
  for (const day of [...written.keys()]) {
    if (days.has(day)) continue;
    try {
      const f = new File(d, `${day}.json`);
      if (f.exists) f.delete();
    } catch {}
    written.delete(day);
  }
}

/** Forget the history files (Clear history). */
export function forgetHistoryFiles() {
  written.clear();
  prunedUpTo = '';
}
