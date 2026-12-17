import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ArticleResult } from '../lib/articleTypes';
import { cleanArticle } from '../lib/articleSafety';
import { deviceCanLoad, onDeviceJobs, takeDeviceJob, type DeviceJob } from '../lib/deviceReader';
import { LIVE_JS } from '../lib/engineScripts.generated';

/** Per page, including time for a bot check to pass. */
const PAGE_TIMEOUT_MS = 15_000;

/**
 * An invisible WebView that reads one page at a time for the reader view
 * (see lib/deviceReader). It uses the phone's normal browser engine and cookie
 * store, so a site you are logged in to in the app gives you what you would
 * see in a browser. No pop-ups, no autoplay, no non-web links.
 */
export function DeviceReaderHost() {
  const [job, setJob] = useState<DeviceJob | null>(null);
  const busy = useRef(false);
  const { width, height } = useWindowDimensions();

  const next = () => {
    const j = takeDeviceJob() ?? null;
    busy.current = !!j;
    setJob(j);
  };

  useEffect(
    () =>
      onDeviceJobs(() => {
        if (!busy.current) next();
      }),
    [],
  );

  useEffect(() => {
    if (!job) return;
    const t = setTimeout(() => {
      job.finish(null);
      next();
    }, PAGE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [job]);

  if (!job) return null;

  const done = (r: ArticleResult | null) => {
    job.finish(r);
    next();
  };

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      // The page itself could post this: rebuild it from a strict schema (lib/articleSafety).
      const m = JSON.parse(e.nativeEvent.data) as { ok?: unknown; result?: unknown };
      done(m.ok === true ? cleanArticle(m.result) : null);
    } catch {
      done(null);
    }
  };

  return (
    <WebView
      key={job.id}
      source={{ uri: job.url }}
      injectedJavaScript={LIVE_JS}
      onMessage={onMessage}
      onError={() => done(null)}
      onHttpError={(e) => {
        // A 403/503 may be a bot check that passes after a moment; only give up on clear misses.
        if (e.nativeEvent.statusCode === 404 || e.nativeEvent.statusCode === 410) done(null);
      }}
      onShouldStartLoadWithRequest={(req) => deviceCanLoad(req.url)}
      // Same cookies as the sign-in screen (/signin): sites you sign in to there read as you.
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      mediaPlaybackRequiresUserAction
      allowsInlineMediaPlayback={false}
      allowsLinkPreview={false}
      pointerEvents="none"
      style={[styles.hidden, { width, height }]}
      // The WebView sits in a wrapper view that is `flex: 1` by default. Next to the
      // app's navigator that wrapper took half the screen while a page was being read
      // (the "bottom half blank" bug), so it floats too and takes no space.
      containerStyle={[styles.hidden, { width, height }]}
    />
  );
}

const styles = StyleSheet.create({
  // Laid out at full size so pages render as on a phone, but never visible.
  hidden: { position: 'absolute', top: 0, left: 0, opacity: 0, zIndex: -1 },
});
