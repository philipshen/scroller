/**
 * On-device caches, in the app's cache folder (the system may clear it when
 * space runs low; everything here can be fetched again).
 *
 *   articles/  finished reader views, by story id
 *   raw/       pages fetched ahead of time (lib/precache), by story id, so
 *              opening the story only has to parse them
 *   authors/   what the app found out about an author (lib/author)
 *   summaries/ summaries made on the phone (lib/summary), by story id
 *   history/   what you scrolled past and read, one file per day (state/historyStore)
 *
 * All of it together stays under MAX_CACHE_BYTES; the oldest files go first.
 */
import { Directory, File, Paths } from 'expo-file-system';
import type { ArticleResult } from './articleTypes';

/** Bump when the reader output changes, so old cached articles are read again. */
const VERSION = 2;
const ARTICLE_DAYS = 7;
const RAW_HOURS = 12;
/** All cached files together stay under this (oldest go first). */
export const MAX_CACHE_BYTES = 512 * 1024 * 1024;
const FOLDERS = ['articles', 'raw', 'authors', 'summaries', 'history'];

export type RawPage = { url: string; finalUrl: string; status: number; contentType: string; canFrame: boolean; html: string; at: number };

const safeName = (id: string) => id.replace(/[^\w-]/g, '_');

export function cacheDir(name: string): Directory | null {
  try {
    const d = new Directory(Paths.cache, name);
    if (!d.exists) d.create({ intermediates: true });
    return d;
  } catch {
    return null;
  }
}

export async function readJson<T>(folder: string, id: string): Promise<T | null> {
  const d = cacheDir(folder);
  if (!d) return null;
  try {
    const f = new File(d, `${safeName(id)}.json`);
    if (!f.exists) return null;
    return JSON.parse(await f.text()) as T;
  } catch {
    return null;
  }
}

export async function writeJson(folder: string, id: string, value: unknown): Promise<void> {
  const d = cacheDir(folder);
  if (!d) return;
  try {
    const f = new File(d, `${safeName(id)}.json`);
    if (!f.exists) f.create();
    await f.write(JSON.stringify(value));
    if (++writes % PRUNE_EVERY === 0) pruneStorage();
  } catch {
    // A full disk or a cleared cache: the story is fetched again next time.
  }
}

function remove(folder: string, id: string) {
  try {
    const d = cacheDir(folder);
    const f = d && new File(d, `${safeName(id)}.json`);
    if (f?.exists) f.delete();
  } catch {}
}

function allFiles(): File[] {
  const out: File[] = [];
  for (const name of FOLDERS) {
    try {
      const d = cacheDir(name);
      if (d) for (const x of d.list()) if (x instanceof File) out.push(x);
    } catch {}
  }
  return out;
}

/** Bytes the caches use now. */
export function storageUsage(): number {
  return allFiles().reduce((n, f) => n + (f.size ?? 0), 0);
}

/** Told about each file the size limit removed (history uses it to stop writing that day again). */
const pruneListeners = new Set<(folder: string, name: string) => void>();
export function onPruned(fn: (folder: string, name: string) => void): () => void {
  pruneListeners.add(fn);
  return () => {
    pruneListeners.delete(fn);
  };
}

/** Keep the caches under MAX_CACHE_BYTES, dropping the oldest files first. */
export function pruneStorage() {
  try {
    const files = allFiles();
    let total = files.reduce((n, f) => n + (f.size ?? 0), 0);
    if (total <= MAX_CACHE_BYTES) return;
    files.sort((a, b) => (a.modificationTime ?? 0) - (b.modificationTime ?? 0));
    for (const f of files) {
      if (total <= MAX_CACHE_BYTES * 0.9) break;
      total -= f.size ?? 0;
      const folder = f.parentDirectory.name;
      f.delete();
      pruneListeners.forEach((fn) => fn(folder, f.name));
    }
  } catch {}
}

/** Bytes one cache folder uses. */
export function folderUsage(name: string): number {
  try {
    const d = cacheDir(name);
    return d ? d.list().reduce((n, x) => n + (x instanceof File ? (x.size ?? 0) : 0), 0) : 0;
  } catch {
    return 0;
  }
}

/** Delete cached stories (fetched again when opened), or one folder: 'history'. */
export function clearStorage(folders: string[] = ['articles', 'raw', 'authors', 'summaries']) {
  for (const name of folders) {
    try {
      const d = cacheDir(name);
      if (d?.exists) d.delete();
    } catch {}
  }
}

/** Check the size limit every this many writes. */
const PRUNE_EVERY = 25;
let writes = 0;

// ---------- Finished articles ----------

type Stored = { v: number; at: number; result: ArticleResult };

/** Only results worth keeping: a reader view, a post, a video, or a PDF. Failures are tried again. */
const keepable = (r: ArticleResult) => r.kind === 'article' || r.kind === 'post' || r.kind === 'video' || r.kind === 'pdf';

export async function loadArticle(id: string): Promise<ArticleResult | null> {
  const s = await readJson<Stored>('articles', id);
  if (!s || s.v !== VERSION || Date.now() - s.at > ARTICLE_DAYS * 86_400_000) return null;
  return s.result;
}

export function saveArticle(id: string, result: ArticleResult) {
  if (keepable(result)) void writeJson('articles', id, { v: VERSION, at: Date.now(), result } satisfies Stored);
}

export function forgetArticle(id: string) {
  remove('articles', id);
  remove('raw', id);
  // Made from the article that is being forgotten.
  remove('summaries', id);
  remove('authors', id);
}

export async function hasArticle(id: string): Promise<boolean> {
  return (await loadArticle(id)) !== null;
}

// ---------- Raw pages ----------

export async function loadRaw(id: string): Promise<RawPage | null> {
  const r = await readJson<RawPage>('raw', id);
  return r && Date.now() - r.at < RAW_HOURS * 3_600_000 ? r : null;
}

export function saveRaw(id: string, page: RawPage) {
  void writeJson('raw', id, page);
}
