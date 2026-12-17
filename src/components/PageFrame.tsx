import { WebView } from 'react-native-webview';

/** A live web page (or video player) shown inside the feed. Native version. */
export function PageFrame({ url, height }: { url: string; height: number }) {
  return (
    <WebView
      source={{ uri: url }}
      style={{ height, borderRadius: 8, backgroundColor: '#111' }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction
      nestedScrollEnabled
      setSupportMultipleWindows={false}
    />
  );
}
