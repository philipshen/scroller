import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Pressable } from '../components/Pressable';
import { WebView } from 'react-native-webview';
import { toast } from '../components/Toast';
import { forgetArticlesOn } from '../lib/article';
import { FONT, themed, useTheme, type Palette } from '../theme';

/** A site name like "nytimes.com" (no scheme, path, or port). */
const SITE = /^(?=.{3,100}$)([a-z0-9-]+\.)+[a-z]{2,}$/i;

/**
 * Sign in to a paywalled site you subscribe to, inside the app. The page is
 * the site's own: the app never sees your password, and keeps no record of
 * the sign-in. The login lives in the app's web views (cookies), so the hidden
 * reader (DeviceReaderHost) reads the site as you from then on.
 */
export default function SignInScreen() {
  const C = useTheme();
  const s = styles(C);
  const { site = '' } = useLocalSearchParams<{ site: string }>();
  const ok = SITE.test(site);
  const [loading, setLoading] = useState(true);

  const done = () => {
    if (!ok) return router.back();
    // Load the site's stories again: if the login worked, they come back whole.
    forgetArticlesOn(site);
    toast(`Loading ${site} stories again.`);
    router.back();
  };

  return (
    <View style={s.root}>
      <Stack.Screen
        options={{
          title: ok ? site : 'Sign in',
          headerRight: () => (
            <Pressable onPress={done} hitSlop={10} accessibilityLabel="Done">
              <Text style={s.done}>Done</Text>
            </Pressable>
          ),
        }}
      />
      <View style={s.tip}>
        <Text style={s.tipText}>
          Sign in to your {ok ? site : 'site'} account on this page, then tap Done. The login stays in this app on this phone. Sign-in with Google may not
          work here: use your email and password.
        </Text>
      </View>
      {ok ? (
        <WebView
          source={{ uri: `https://${site}/` }}
          onLoadEnd={() => setLoading(false)}
          // Only web pages; no app links or other schemes.
          onShouldStartLoadWithRequest={(req) => /^https?:\/\//i.test(req.url) || req.url.startsWith('about:')}
          thirdPartyCookiesEnabled
          sharedCookiesEnabled
          setSupportMultipleWindows={false}
          style={s.fill}
        />
      ) : (
        <Text style={[s.tipText, { padding: 20 }]}>That is not a site name.</Text>
      )}
      {loading && ok ? <ActivityIndicator style={s.spinner} color={C.dim} /> : null}
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.page },
    fill: { flex: 1 },
    tip: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    tipText: { fontFamily: FONT, color: C.dim, fontSize: 13, lineHeight: 18 },
    done: { fontFamily: FONT, color: C.accent, fontSize: 16, fontWeight: '700' },
    spinner: { position: 'absolute', top: 120, alignSelf: 'center' },
  }),
);
