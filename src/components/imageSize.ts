import { useEffect, useState } from 'react';
import { Image } from 'react-native';

/**
 * Measured image sizes (pixels), shared by every copy of an article (the card
 * and the full-screen reader), so both lay out the same and a saved scroll
 * position fits both.
 */
const sizes = new Map<string, { w: number; h: number }>();
const broken = new Set<string>();

/** An image's real size, once known; `failed` if it cannot be loaded (or is a format we cannot show, like SVG). */
export function useImageSize(uri: string): { size: { w: number; h: number } | null; failed: boolean; fail: () => void } {
  const [size, setSize] = useState(() => sizes.get(uri) ?? null);
  const [failed, setFailed] = useState(() => broken.has(uri));
  useEffect(() => {
    if (sizes.has(uri) || broken.has(uri)) return;
    let live = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (w <= 0 || h <= 0) return;
        sizes.set(uri, { w, h });
        if (live) setSize({ w, h });
      },
      () => {
        broken.add(uri);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [uri]);
  const fail = () => {
    broken.add(uri);
    setFailed(true);
  };
  return { size, failed, fail };
}

