import { isHidden } from '../lib/moderation';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { tip } from '../components/Toast';
import { fetchPool } from '../lib/hn';
import { nextBatch } from '../reco/rank';
import type { FeedItem, FeedMode, SignalType, Story } from '../reco/types';
import { useStore } from './store';
import { useStoryActions } from './useStoryActions';

/** Stories queued below the fixed ones. */
const LOOKAHEAD = 6;
/** The current story and this many after it never change under the reader. */
const FIXED_AHEAD = 2;
const POOL_TTL_MS = 20 * 60 * 1000;
const SKIP_MS = 1500;
const LINGER_MS = 8000;
const MAX_DWELL_MS = 3 * 60 * 1000;
type Pool = { key: string; stories: Story[]; at: number };

/**
 * Owns the feed: the candidate pool, the list of stories, the current story,
 * read mode, and turning what the user does into recommender signals
 * (and into real HN actions when logged in).
 *
 * The current story and the next two are fixed. Every time the model changes
 * or the user moves, everything after them is ranked again.
 *
 * `mode` is the tab: For You (the recommender), or HN's own Top / New order.
 * Every tab shares one `seen` list, so a story never shows twice anywhere.
 */
/** The "how to open a story" tip went out this session (it is also recorded in the store's tips). */
let openHintShown = false;

export function useFeed(mode: FeedMode) {
  const store = useStore();
  const { hydrated, model, seen } = store;
  const settings = useMemo(() => ({ ...store.settings, mode }), [store.settings, mode]);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [active, setActiveIndex] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pool, setPool] = useState<Pool | null>(null);
  const [poolError, setPoolError] = useState<{ key: string; message: string } | null>(null);
  const [focus, setFocusState] = useState<string | null>(null);
  /** The story in read mode. Only counts while that story is on screen. */
  const [readingId, setReadingId] = useState<string | null>(null);
  const poolKey = `${settings.windowHours}:${settings.minPoints}:${attempt}`;
  /** A refresh in progress: the pool key it waits for. */
  const [refreshKey, setRefreshKey] = useState<string | null>(null);
  const refreshFor = useRef<string | null>(null);

  // A new tab or topic starts a new feed from the top.
  const feedKey = `${mode}|${focus ?? ''}`;
  const [shownKey, setShownKey] = useState(feedKey);
  if (shownKey !== feedKey) {
    setShownKey(feedKey);
    setItems([]);
    setActiveIndex(0);
    setExhausted(false);
  }

  // Fetch the candidate pool. The old pool stays in use until the new one lands.
  useEffect(() => {
    if (!hydrated) return;
    const ctrl = new AbortController();
    const key = poolKey;
    fetchPool(settings.windowHours, settings.minPoints, ctrl.signal)
      .then((stories) => {
        setPool({ key, stories, at: Date.now() });
        // A refresh starts the feed again from the top, with stories not seen yet.
        if (refreshFor.current === key) {
          refreshFor.current = null;
          setRefreshKey(null);
          setItems([]);
          setActiveIndex(0);
          setExhausted(false);
        }
      })
      .catch((e: Error) => {
        if (ctrl.signal.aborted) return;
        setPoolError({ key, message: e.message || 'Network error' });
        if (refreshFor.current === key) {
          refreshFor.current = null;
          setRefreshKey(null);
        }
      });
    return () => ctrl.abort();
  }, [hydrated, poolKey, settings.windowHours, settings.minPoints]);

  /** Keep the fixed stories; rank fresh ones after them with the current model. */
  const rebuild = useEffectEvent(() => {
    if (!pool) return;
    // A story from someone you just blocked leaves the cards ahead.
    const keep = items.slice(0, active + 1 + FIXED_AHEAD).filter((x, i) => i <= active || !isHidden(x.story, settings));
    const exclude = new Set(seen);
    for (const i of keep) exclude.add(i.story.id);
    const more = nextBatch(
      pool.stories,
      {
        model,
        settings,
        exclude,
        focus,
        recentDomains: keep.slice(-3).map((i) => i.story.domain ?? ''),
        nowSec: Date.now() / 1000,
      },
      Math.max(0, active + 1 + FIXED_AHEAD + LOOKAHEAD - keep.length),
    );
    setExhausted(more.length === 0 && keep.length <= active + 1);
    if (more.length === 0 && keep.length === items.length) return;
    setItems([...keep, ...more]);
  });

  const knobs = `${settings.discovery}|${settings.popularity}|${settings.diversity}|${settings.muted.join(',')}|${settings.blocked.join(',')}|${settings.reported.length}`;
  const empty = items.length === 0;
  const seenCleared = seen.length === 0;
  useEffect(() => {
    // The model changes from many places (dwell timer, buttons, the settings
    // screen), so re-ranking reacts to it here instead of in each handler.
    // rebuild() bails out when nothing would change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    rebuild();
  }, [pool, model, knobs, seenCleared, active, feedKey, empty]);

  // ---- Signals ----
  const acted = useRef(new Map<string, Set<SignalType>>());
  const dwell = useRef<{ story: Story | null; since: number }>({ story: null, since: 0 });

  /** Record that the user did `t` to a story. Returns true the first time. */
  const did = (id: string, t: SignalType) => {
    const set = acted.current.get(id) ?? new Set<SignalType>();
    const first = !set.has(t);
    set.add(t);
    acted.current.set(id, set);
    return first;
  };

  // When the current story changes, score how long the last one was in view.
  const current = items[active]?.story ?? null;
  const onCurrentChange = useEffectEvent((cur: Story | null) => {
    const prev = dwell.current;
    const now = Date.now();
    if (prev.story?.id === cur?.id) return;
    if (prev.story && !acted.current.get(prev.story.id)?.size) {
      const ms = now - prev.since;
      if (ms < SKIP_MS) store.signal(prev.story, 'skip');
      else if (ms > LINGER_MS && ms < MAX_DWELL_MS) store.signal(prev.story, 'linger');
    }
    dwell.current = { story: cur, since: now };
    if (cur) store.markSeen(cur);
  });
  useEffect(() => {
    onCurrentChange(current);
  }, [current]);


  // Tutorial: say once, ever, how to open a story. All three feed tabs run this
  // hook, so the first one to get there takes it (openHintShown) and records it.
  const hasItems = items.length > 0;
  const knowsOpen = store.tips.includes('open') || store.tips.includes('open-hint');
  const { markTip } = store;
  useEffect(() => {
    if (!hasItems || knowsOpen || openHintShown) return;
    const t = setTimeout(() => {
      if (openHintShown) return;
      openHintShown = true;
      markTip('open-hint');
      tip('Tap a story to read it. Swipe up for the next one.');
    }, 1200);
    return () => clearTimeout(t);
  }, [hasItems, knowsOpen, markTip]);

  const setActive = (i: number) => {
    setActiveIndex(i);
    // Refresh a stale pool in the background (once).
    if (pool && pool.key === poolKey && Date.now() - pool.at > POOL_TTL_MS) setAttempt((a) => a + 1);
  };

  const base = useStoryActions(did);
  const actions = {
    ...base,
    hide(s: Story) {
      did(s.id, 'hide');
      setItems((prev) => prev.filter((i) => i.story.id !== s.id));
      store.markSeen(s);
      store.signal(s, 'hide');
    },
    /** Open a story full screen, or close it. */
    setReading(s: Story, on: boolean) {
      setReadingId(on ? s.id : null);
      if (!on) return;
      base.engage(s);
      store.markTip('open');
      if (!store.tips.includes('close')) {
        store.markTip('close');
        tip('Tap the story, or swipe down from the top, to close it.');
      }
    },
  };

  const error = poolError?.key === poolKey && !pool ? poolError.message : null;
  return {
    items,
    active,
    setActive,
    reading: readingId !== null && readingId === current?.id ? readingId : null,
    focus,
    setFocus: (f: string | null) => setFocusState(f),
    loading: !pool && !error,
    error: items.length === 0 ? error : null,
    exhausted: exhausted && !!pool,
    retry: () => setAttempt((a) => a + 1),
    /** Load a fresh pool and start the feed again from the top. */
    refresh: () => {
      if (refreshKey) return;
      const key = `${settings.windowHours}:${settings.minPoints}:${attempt + 1}`;
      refreshFor.current = key;
      setRefreshKey(key);
      setAttempt(attempt + 1);
    },
    refreshing: refreshKey !== null,
    actions,
  };
}
