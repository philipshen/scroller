import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { FONT, themed, useTheme, type Palette } from '../theme';

/**
 * Who wrote this: the site's (or author's) home page, in a native sheet that
 * opens at half height and drags up to full height. Phones only; the web
 * opens the page in a new tab instead (see StoryPage).
 */
export default function SiteSheet() {
  const C = useTheme();
  const s = styles(C);
  const { url = '' } = useLocalSearchParams<{ url: string }>();
  const ok = /^https:\/\/[^\s]+$/i.test(url);
  const [loading, setLoading] = useState(true);
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {}
  return (
    <View style={s.root}>
      <View style={s.head}>
        <Text style={s.host} numberOfLines={1}>
          {host}
        </Text>
      </View>
      {ok ? (
        <WebView
          source={{ uri: url }}
          onLoadEnd={() => setLoading(false)}
          onShouldStartLoadWithRequest={(req) => /^https?:\/\//i.test(req.url) || req.url.startsWith('about:')}
          setSupportMultipleWindows={false}
          sharedCookiesEnabled
          style={s.fill}
        />
      ) : null}
      {loading && ok ? <ActivityIndicator style={s.spinner} color={C.dim} /> : null}
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.page },
    fill: { flex: 1 },
    head: { paddingTop: 18, paddingBottom: 10, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    host: { fontFamily: FONT, color: C.text, fontSize: 15, fontWeight: '700', maxWidth: '80%' },
    spinner: { position: 'absolute', top: 90, alignSelf: 'center' },
  }),
);
