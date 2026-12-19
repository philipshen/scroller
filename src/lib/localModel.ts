/**
 * The phone's own language model (expo-ai): Apple's on iOS 26 and later with
 * Apple Intelligence, Gemini Nano on Android phones that have it. Text never
 * leaves the phone. Most phones have no such model: everything that uses it
 * must look right without it.
 *
 * One request runs at a time; a request whose story left the screen is
 * cancelled, so the story you are looking at never waits for old ones.
 */
import { generateAsync, getAvailabilityAsync, prepareAsync } from 'expo-ai';
import { createSessionAsync, Guardrails } from 'expo-ai/apple';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { cleanAnswer, MAX_ANSWER_TOKENS, MAX_INPUT_CHARS } from './aiText';

export type ModelState =
  | { status: 'checking' }
  | { status: 'ready' }
  /** Android: the phone supports the model but has not downloaded it */
  | { status: 'downloadable' }
  | { status: 'downloading'; progress: number | null }
  | { status: 'unavailable'; reason: string };

let state: ModelState = { status: 'checking' };
const listeners = new Set<() => void>();
function set(next: ModelState) {
  state = next;
  listeners.forEach((fn) => fn());
}

async function check() {
  // The download reports its own progress.
  if (state.status === 'downloading') return;
  try {
    const a = await getAvailabilityAsync();
    if (a.status === 'available') set({ status: 'ready' });
    else if (a.status === 'downloadable') set({ status: 'downloadable' });
    else if (a.status === 'unavailable') set({ status: 'unavailable', reason: a.reason });
    else set({ status: 'unavailable', reason: 'The model is not ready yet. Try again later.' });
  } catch (e) {
    set({ status: 'unavailable', reason: (e as Error).message });
  }
}

let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  void check();
  // Apple Intelligence can be switched on (or finish downloading) while the app is in the background.
  AppState.addEventListener('change', (s) => {
    if (s === 'active' && state.status !== 'ready') void check();
  });
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function useLocalModel(): ModelState {
  useEffect(watch, []);
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Android: download the model (only when the user asks to). */
export async function downloadModel(): Promise<boolean> {
  set({ status: 'downloading', progress: null });
  try {
    await prepareAsync({ allowDownload: true, onProgress: (progress) => set({ status: 'downloading', progress }) });
    set({ status: 'ready' });
    return true;
  } catch (e) {
    console.warn(`[model] ${(e as Error).message}`);
    set({ status: 'downloadable' });
    return false;
  }
}

// ---------- Requests ----------

export type Request = {
  rules: string;
  /** The prompt, with at most this many characters of source text */
  prompt: (maxChars: number) => string;
};
const TIMEOUT_MS = 40_000;
const ATTEMPTS = 3;

async function generate(rules: string, prompt: string, signal: AbortSignal): Promise<string> {
  const opts = { signal, timeoutMs: TIMEOUT_MS, maximumOutputTokens: MAX_ANSWER_TOKENS };
  if (Platform.OS !== 'ios') return (await generateAsync(prompt, { instructions: rules, ...opts })).value;
  // Apple's mode for rewriting text that already exists: the default one refuses ordinary news about crime or war.
  const session = await createSessionAsync({ instructions: rules, guardrails: Guardrails.permissiveContentTransformations });
  try {
    return (await session.generateAsync(prompt, opts)).value;
  } finally {
    session.dispose();
  }
}

const cancelled = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

let last: Promise<unknown> = Promise.resolve();

/**
 * Ask the model, after the requests already waiting. Null: no usable answer
 * (it refused, failed, or made things up every time). Rejects only when cancelled.
 */
export function askModel(req: Request, signal: AbortSignal): Promise<string | null> {
  const run = async () => {
    let max = MAX_INPUT_CHARS;
    for (let i = 0; i < ATTEMPTS; i++) {
      if (signal.aborted) throw cancelled();
      try {
        const prompt = req.prompt(max);
        const answer = cleanAnswer(await generate(req.rules, prompt, signal), prompt);
        if (answer) return answer;
      } catch (e) {
        if (signal.aborted) throw cancelled();
        const { code } = e as { code?: string };
        // Code, and languages like Chinese, take more tokens per character: try with half the text.
        if (code === 'ERR_CONTEXT_WINDOW_EXCEEDED') max /= 2;
        console.warn(`[model] ${code ?? ''} ${(e as Error).message}`);
      }
    }
    return null;
  };
  const p = last.then(run);
  last = p.catch(() => {});
  return p;
}
