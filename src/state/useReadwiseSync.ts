import { useEffect, useRef, useState } from 'react';
import { toast } from '../components/Toast';
import { readwise } from '../lib/readwise';
import { useStore } from './store';

/** Reader allows 50 saves a minute; stay under it. */
const GAP_MS = 1300;

/** Send saved stories that are not in Readwise yet, one by one. */
export function useReadwiseSync() {
  const store = useStore();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Saves and likes both go to Reader (a story in both is sent once).
  const pending = [...new Map([...Object.values(store.liked), ...Object.values(store.saved)].map((s) => [s.id, s])).values()].filter(
    (s) => !store.readwiseDocs[s.id],
  );
  /** Highlights made before Readwise was connected (or that failed to send). */
  const pendingHighlights = Object.values(store.highlights).flatMap((g) => g.items.filter((h) => !h.rw).map((h) => ({ g, h })));

  const start = async () => {
    const token = store.readwise;
    if (!token || progress || pending.length + pendingHighlights.length === 0) return;
    const list = [...pending];
    let done = 0;
    setProgress({ done, total: list.length + pendingHighlights.length });
    for (const { g, h } of pendingHighlights) {
      if (!alive.current) return;
      try {
        const rw = await readwise.highlight(token, g.story, g.author, h);
        if (rw) store.updateHighlight(g.story.id, h.id, { rw });
      } catch (e) {
        toast(`Readwise stopped: ${(e as Error).message}`);
        setProgress(null);
        return;
      }
      done += 1;
      setProgress({ done, total: list.length + pendingHighlights.length });
    }
    const highlightsSent = done;
    for (const s of list) {
      if (!alive.current) return;
      try {
        store.markReadwise(s.id, await readwise.save(token, s));
      } catch (e) {
        const err = e as Error & { status?: number };
        toast(`Readwise stopped: ${err.message}`);
        break;
      }
      done += 1;
      setProgress({ done, total: list.length + pendingHighlights.length });
      await new Promise((r) => setTimeout(r, GAP_MS));
    }
    if (alive.current) {
      setProgress(null);
      const stories = done - highlightsSent;
      if (stories === list.length)
        toast(
          `Sent ${[stories ? `${stories} ${stories === 1 ? 'story' : 'stories'}` : null, highlightsSent ? `${highlightsSent} highlight${highlightsSent === 1 ? '' : 's'}` : null]
            .filter(Boolean)
            .join(' and ')} to Readwise.`,
        );
    }
  };

  return { pending: pending.length + pendingHighlights.length, progress, start };
}
