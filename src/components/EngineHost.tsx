import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ArticleResult } from '../lib/articleTypes';
import { attachEngine, engineAnswer, engineLost } from '../lib/engine';
import { PARSE_JS } from '../lib/engineScripts.generated';

const BLANK = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';

/**
 * The reader engine (see lib/engine): an invisible, long-lived WebView that
 * turns page text and PDFs into reader views. It loads nothing from the
 * network itself; the app hands it the pages it fetched.
 */
export function EngineHost() {
  const ref = useRef<ComponentRef<typeof WebView>>(null);
  // A new key reloads the WebView (after the system killed its process).
  const [generation, setGeneration] = useState(0);
  const detach = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      detach.current?.();
      engineLost();
    },
    [],
  );

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { ready?: boolean; id?: number; ok?: boolean; result?: ArticleResult | null; error?: string };
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.ready) {
      detach.current?.();
      detach.current = attachEngine((id, job) => {
        ref.current?.injectJavaScript(`window.__engine.run(${id}, ${JSON.stringify(job)}); true;`);
      });
      return;
    }
    if (typeof m.id === 'number') {
      if (!m.ok) console.warn(`[engine] ${m.error}`);
      engineAnswer(m.id, m.ok ? (m.result ?? null) : null);
    }
  };

  const restart = () => {
    detach.current?.();
    detach.current = null;
    engineLost();
    setGeneration((g) => g + 1);
  };

  return (
    <WebView
      key={generation}
      ref={ref}
      source={{ html: BLANK }}
      injectedJavaScript={PARSE_JS}
      onMessage={onMessage}
      onContentProcessDidTerminate={restart}
      onRenderProcessGone={restart}
      // Nothing to load: refuse any navigation away from the blank page.
      onShouldStartLoadWithRequest={(req) => req.url === 'about:blank' || req.url.startsWith('data:') || req.navigationType === 'other'}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      pointerEvents="none"
      style={styles.hidden}
      // The WebView sits in a wrapper view that is `flex: 1` by default. Next to the
      // app's navigator that wrapper took half the screen (the "bottom half blank"
      // bug), so it floats too and takes no space.
      containerStyle={styles.hidden}
    />
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0, zIndex: -1 },
});
