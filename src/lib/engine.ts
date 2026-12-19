/**
 * The reader engine's job queue (app side). Jobs run in one long-lived hidden
 * WebView (components/EngineHost) with the script built from src/engine/parse.ts,
 * so parsing never runs on the app's JavaScript thread. Until the host is
 * ready, jobs wait here.
 */
import type { EngineAnswer, EngineJob } from '../engine/parse';

export type { EngineAnswer, EngineJob };

type Waiting = { resolve: (r: EngineAnswer | null) => void; timer: ReturnType<typeof setTimeout> };

let send: ((id: number, job: EngineJob) => void) | null = null;
const queued: { id: number; job: EngineJob }[] = [];
const waiting = new Map<number, Waiting>();
let nextId = 1;

/** Run a job. Resolves null on failure or after `timeoutMs`. */
export function runEngine<J extends EngineJob>(job: J, timeoutMs = 25_000): Promise<EngineAnswer<J> | null> {
  return new Promise((resolve) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      waiting.delete(id);
      const i = queued.findIndex((q) => q.id === id);
      if (i >= 0) queued.splice(i, 1);
      resolve(null);
    }, timeoutMs);
    // The engine answers each kind of job with its own kind of result (see engine/parse).
    waiting.set(id, { resolve: resolve as Waiting['resolve'], timer });
    if (send) send(id, job);
    else queued.push({ id, job });
  });
}

/** For the host: it is ready to take jobs. Returns a detach function. */
export function attachEngine(fn: (id: number, job: EngineJob) => void): () => void {
  send = fn;
  for (const q of queued.splice(0)) fn(q.id, q.job);
  return () => {
    if (send === fn) send = null;
  };
}

/** For the host: a job's answer. */
export function engineAnswer(id: number, result: EngineAnswer | null) {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  clearTimeout(w.timer);
  w.resolve(result);
}

/** For the host: the WebView went away (crash or reload). Jobs in flight fail. */
export function engineLost() {
  send = null;
  for (const [id] of waiting) engineAnswer(id, null);
}
