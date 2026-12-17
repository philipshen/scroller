import { useEffect, useState } from 'react';
import { fetchThread, type Thread } from '../lib/hn';

type Result = { id: string; thread?: Thread; error?: string };

export function useThread(storyId: string | null, enabled = true) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!storyId || !enabled) return;
    let live = true;
    fetchThread(storyId)
      .then((thread) => live && setResult({ id: storyId, thread }))
      .catch((e: Error) => live && setResult({ id: storyId, error: e.message }));
    return () => {
      live = false;
    };
  }, [storyId, enabled, attempt]);

  const mine = result?.id === storyId ? result : null;
  return {
    thread: mine?.thread ?? null,
    error: mine?.error ?? null,
    retry: () => {
      setResult(null);
      setAttempt((a) => a + 1);
    },
  };
}
