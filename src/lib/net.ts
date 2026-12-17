/**
 * Network helpers for the phone. The app talks to every site directly (no
 * server of ours in between); on the phone there is no CORS.
 */
import { checkUrl } from './urlSafety.ts';

/** A desktop Safari user agent: sites send their normal pages to it. */
export const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

/** fetch with a time limit. Rejects with an Error named "TimeoutError" when it runs out. */
export async function fetchWithin(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 10_000, ...rest } = init;
  const ctrl = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  // Follow the caller's signal too.
  const outer = rest.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', () => ctrl.abort());
  }
  try {
    return await fetch(url, { ...rest, signal: ctrl.signal });
  } catch (e) {
    if (timedOut) throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Links the app will fetch for a story: http(s) only, no local or private addresses. */
export function canFetch(url: string): boolean {
  try {
    checkUrl(url);
    return true;
  } catch {
    return false;
  }
}

/** JSON from a public API, or null on any failure. */
export async function getJson<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 8000): Promise<T | null> {
  try {
    const res = await fetchWithin(url, { headers: { accept: 'application/json', 'user-agent': UA, ...headers }, timeoutMs });
    if (!res.ok) {
      console.warn(`[net] ${res.status} ${url}`);
      return null;
    }
    return (await res.json()) as T;
  } catch (e) {
    console.warn(`[net] ${(e as Error).message} ${url}`);
    return null;
  }
}
