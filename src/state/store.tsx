import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Account } from '../lib/hnClient';
import { featuresOf } from '../reco/features.ts';
import { emptyModel, forgetFeature, update, type Model } from '../reco/model.ts';
import { clearStorage } from '../lib/storage';
import { topicFeatures } from '../reco/topics.ts';
import { forgetHistoryFiles, loadHistory, saveHistory } from './historyStore';
import { DEFAULT_SETTINGS, type Settings, type SignalType, type Story } from '../reco/types.ts';

const KEY = 'hnscroll:v1';
/** The Readwise access token lives in the Keychain (iOS) / Keystore (Android), not with the rest. */
const READWISE_KEY = 'readwise-token';

export type Appearance = 'system' | 'dark' | 'light';
export type SavedStory = Story & { savedAt?: number };

/** What you did with a story. 'seen' = it was on screen. */
export type HistoryKind = 'seen' | 'opened' | 'read' | 'comments' | 'liked' | 'saved' | 'hidden';
export type HistoryEntry = { story: Story; /** last time you did something with it (ms) */ at: number; did: HistoryKind[] };
const MAX_HISTORY = 3000;

const SIGNAL_KIND: Partial<Record<SignalType, HistoryKind>> = { open: 'opened', read: 'read', comments: 'comments', hide: 'hidden' };

/** Add one thing you did to a story's history. Seeing a story again does not move it up. */
function track(h: Record<string, HistoryEntry>, story: Story, kind: HistoryKind): Record<string, HistoryEntry> {
  const prev = h[story.id];
  if (prev && kind === 'seen') return h;
  const did = prev ? (prev.did.includes(kind) ? prev.did : [...prev.did, kind]) : [kind];
  const next = { ...h, [story.id]: { story: prev?.story ?? story, at: Date.now(), did } };
  const ids = Object.keys(next);
  if (ids.length <= MAX_HISTORY) return next;
  // Drop the oldest tenth.
  const old = ids.sort((a, b) => next[a].at - next[b].at).slice(0, Math.ceil(MAX_HISTORY / 10));
  for (const id of old) delete next[id];
  return next;
}
const MAX_SEEN = 5000;

type Persisted = {
  settings: Settings;
  model: Model;
  seen: string[];
  liked: Record<string, Story>;
  saved: Record<string, SavedStory>;
  /** Tutorial tips the user has already seen */
  tips: string[];
  /** Dark or light mode; 'system' follows the phone */
  appearance: Appearance;
  /** Everything you scrolled past, opened, read, liked, saved, keyed by story id. Saved apart, in the cache (state/historyStore). */
  history: Record<string, HistoryEntry>;
  /** Readwise Reader access token (sends saves to Reader). Saved in the Keychain, never with the rest. */
  readwise: string | null;
  /** Story id → Reader document id, for stories already sent */
  readwiseDocs: Record<string, string>;
  /** Hacker News login (session token only, never the password) */
  account: Account | null;
  /** Highlighted paragraphs (and notes), by story id */
  highlights: Record<string, StoryHighlights>;
};

export type Highlight = {
  id: string;
  /** Index of the article block (paragraph) */
  block: number;
  text: string;
  note?: string;
  at: number;
  /** The highlight's id in Readwise, once sent */
  rw?: number;
};
export type StoryHighlights = { story: Story; author: string | null; items: Highlight[] };

const initial = (): Persisted => ({
  settings: DEFAULT_SETTINGS,
  model: emptyModel(),
  seen: [],
  liked: {},
  saved: {},
  tips: [],
  appearance: 'system',
  readwise: null,
  readwiseDocs: {},
  history: {},
  account: null,
  highlights: {},
});

type Store = Persisted & {
  hydrated: boolean;
  /** Feed the recommender one interaction. */
  signal: (story: Story, type: SignalType) => void;
  toggleLike: (story: Story) => void;
  toggleSave: (story: Story) => void;
  /** The story was on screen: never show it again, and add it to history. */
  markSeen: (story: Story) => void;
  setSettings: (patch: Partial<Settings>) => void;
  seedTopics: (labels: string[]) => void;
  forget: (featureKey: string) => void;
  /** Remember that a tutorial tip was shown (or its lesson was learned). */
  markTip: (id: string) => void;
  setAppearance: (a: Appearance) => void;
  setReadwise: (token: string | null) => void;
  /** Forget everything you scrolled past and read (likes, saves, and highlights stay). */
  clearHistory: () => void;
  markReadwise: (storyId: string, docId: string) => void;
  resetLearning: () => void;
  resetSeen: () => void;
  setAccount: (a: Account | null) => void;
  addHighlight: (story: Story, author: string | null, h: Highlight) => void;
  updateHighlight: (storyId: string, id: string, patch: Partial<Highlight>) => void;
  removeHighlight: (storyId: string, id: string) => void;
};

const Ctx = createContext<Store | null>(null);

function learn(s: Persisted, story: Story, type: SignalType): Model {
  return update(s.model, featuresOf(story), type, {
    learningSpeed: s.settings.learningSpeed,
    memory: s.settings.memory,
    title: story.title,
  });
}

/** Older versions also kept stories you only scrolled past: drop those. */
function readOnly(h: Record<string, HistoryEntry>): Record<string, HistoryEntry> {
  const out: Record<string, HistoryEntry> = {};
  for (const [id, e] of Object.entries(h)) if (e.did.some((d) => d !== 'seen')) out[id] = e;
  return out;
}

/** Everything but the history (saved apart) and the Readwise token (Keychain). */
function persist(state: Persisted) {
  const { history: _history, readwise: _readwise, ...rest } = state;
  AsyncStorage.setItem(KEY, JSON.stringify(rest)).catch(() => {});
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(initial);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(KEY).catch(() => null),
      loadHistory().catch(() => ({})),
      SecureStore.getItemAsync(READWISE_KEY).catch(() => null),
    ])
      .then(([raw, history, token]) => {
        const saved = (raw ? JSON.parse(raw) : {}) as Partial<Persisted> & { onboarded?: unknown };
        delete saved.onboarded;
        // Older versions kept the token and the history with everything else: move them once.
        if (saved.readwise && !token) SecureStore.setItemAsync(READWISE_KEY, saved.readwise).catch(() => {});
        const oldHistory = saved.history;
        setState((s) => ({
          ...s,
          ...saved,
          tips: saved.tips ?? [],
          readwiseDocs: saved.readwiseDocs ?? {},
          readwise: token ?? saved.readwise ?? null,
          history: readOnly(Object.keys(history).length ? history : (oldHistory ?? {})),
          highlights: saved.highlights ?? {},
          settings: { ...DEFAULT_SETTINGS, ...saved.settings },
          model: saved.model?.version === 1 ? saved.model : emptyModel(),
        }));
      })
      .catch(() => {})
      .finally(() => setHydrated(true));
  }, []);

  // Debounced save, plus an immediate save when the app goes to the background or
  // the page closes, so a quick reload never forgets what was just shown.
  const latest = useRef<Persisted | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    latest.current = state;
    const t = setTimeout(() => persist(state), 400);
    return () => clearTimeout(t);
  }, [state, hydrated]);
  // The history is written apart, less often (one file per day; only changed days).
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => void saveHistory(state.history), 1500);
    return () => clearTimeout(t);
  }, [state.history, hydrated]);
  useEffect(() => {
    const flush = () => {
      if (!latest.current) return;
      persist(latest.current);
      void saveHistory(latest.current.history);
    };
    const sub = AppState.addEventListener('change', (st) => st !== 'active' && flush());
    return () => sub.remove();
  }, []);

  const signal = useCallback((story: Story, type: SignalType) => {
    setState((s) => {
      const kind = SIGNAL_KIND[type];
      return { ...s, model: learn(s, story, type), history: kind ? track(s.history, story, kind) : s.history };
    });
  }, []);

  const toggleLike = useCallback((story: Story) => {
    setState((s) => {
      const on = !s.liked[story.id];
      const liked = { ...s.liked };
      if (on) liked[story.id] = story;
      else delete liked[story.id];
      return { ...s, liked, model: learn(s, story, on ? 'like' : 'unlike'), history: on ? track(s.history, story, 'liked') : s.history };
    });
  }, []);

  const toggleSave = useCallback((story: Story) => {
    setState((s) => {
      const on = !s.saved[story.id];
      const saved = { ...s.saved };
      if (on) saved[story.id] = { ...story, savedAt: Date.now() };
      else delete saved[story.id];
      return { ...s, saved, model: on ? learn(s, story, 'save') : s.model, history: on ? track(s.history, story, 'saved') : s.history };
    });
  }, []);

  // Seen stories are only remembered by id (so they never show twice); scrolling
  // past a story does not put it in the history (that holds what you opened or read).
  const markSeen = useCallback((story: Story) => {
    setState((s) => (s.seen.includes(story.id) ? s : { ...s, seen: [...s.seen, story.id].slice(-MAX_SEEN) }));
  }, []);

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setState((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  }, []);

  const seedTopics = useCallback((labels: string[]) => {
    setState((s) => {
      let model = s.model;
      for (const label of labels) {
        const feats = topicFeatures(label);
        if (feats.length)
          model = update(model, feats, 'seed', {
            learningSpeed: 'normal',
            memory: 'long',
            title: `Picked topic: ${label}`,
          });
      }
      return { ...s, model };
    });
  }, []);

  const store = useMemo<Store>(
    () => ({
      ...state,
      hydrated,
      signal,
      toggleLike,
      toggleSave,
      markSeen,
      setSettings,
      seedTopics,
      forget: (key) => setState((s) => ({ ...s, model: forgetFeature(s.model, key) })),
      setAppearance: (appearance) => setState((s) => ({ ...s, appearance })),
      setReadwise: (readwise) => {
        if (readwise) SecureStore.setItemAsync(READWISE_KEY, readwise).catch(() => {});
        else SecureStore.deleteItemAsync(READWISE_KEY).catch(() => {});
        setState((s) => ({ ...s, readwise }));
      },
      clearHistory: () => {
        clearStorage(['history']);
        forgetHistoryFiles();
        setState((s) => ({ ...s, history: {} }));
      },
      addHighlight: (story, author, h) =>
        setState((s) => {
          const cur = s.highlights[story.id];
          const items = [...(cur?.items ?? []).filter((x) => x.block !== h.block), h].sort((a, b) => a.block - b.block);
          return { ...s, highlights: { ...s.highlights, [story.id]: { story, author, items } } };
        }),
      updateHighlight: (storyId, id, patch) =>
        setState((s) => {
          const cur = s.highlights[storyId];
          if (!cur) return s;
          return { ...s, highlights: { ...s.highlights, [storyId]: { ...cur, items: cur.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) } } };
        }),
      removeHighlight: (storyId, id) =>
        setState((s) => {
          const cur = s.highlights[storyId];
          if (!cur) return s;
          const items = cur.items.filter((x) => x.id !== id);
          const next = { ...s.highlights };
          if (items.length) next[storyId] = { ...cur, items };
          else delete next[storyId];
          return { ...s, highlights: next };
        }),
      markReadwise: (id, doc) => setState((s) => ({ ...s, readwiseDocs: { ...s.readwiseDocs, [id]: doc } })),
      markTip: (id) => setState((s) => (s.tips.includes(id) ? s : { ...s, tips: [...s.tips, id] })),
      resetLearning: () => setState((s) => ({ ...s, model: emptyModel() })),
      resetSeen: () => setState((s) => ({ ...s, seen: [] })),
      setAccount: (account) => setState((s) => ({ ...s, account })),
    }),
    [state, hydrated, signal, toggleLike, toggleSave, markSeen, setSettings, seedTopics],
  );

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
