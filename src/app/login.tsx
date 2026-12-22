import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { toast } from '../components/Toast';
import { Button } from '../components/ui';
import { clearAfterLogin, runAfterLogin } from '../lib/afterLogin';
import { hn } from '../lib/hnClient';
import { useStore } from '../state/store';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';

export default function LoginScreen() {
  const C = useTheme();
  const s = styles(C);
  const store = useStore();
  const [acct, setAcct] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [karma, setKarma] = useState<number | null>(null);
  const user = store.account?.user ?? null;
  /** Set when a like or save sent the user here. */
  const { why } = useLocalSearchParams<{ why?: 'upvote' | 'save' }>();

  // Leaving without logging in drops the waiting action.
  useEffect(() => clearAfterLogin, []);

  useEffect(() => {
    if (!user) return;
    let live = true;
    hn.karma(user).then((k) => live && setKarma(k)).catch(() => {});
    return () => {
      live = false;
    };
  }, [user]);

  const submit = async () => {
    if (!acct.trim() || !pw) return setError('Enter your username and password.');
    setBusy(true);
    setError(null);
    try {
      const account = await hn.login(acct.trim(), pw);
      store.setAccount(account);
      setPw('');
      toast(`Logged in as ${account.user}. Upvotes and saves now go to Hacker News.`);
      runAfterLogin(account);
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.column} contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled">
        {user ? (
          <>
            <Text style={s.h1}>{user}</Text>
            <Text style={s.p}>{karma !== null ? `${karma.toLocaleString()} karma · ` : ''}Logged in to Hacker News.</Text>
            <Text style={s.p}>Upvotes (♥), comment upvotes, comments, and replies go to your real HN account. Saves stay on this phone.</Text>
            <Button
              kind="danger"
              label="Log out"
              onPress={() => {
                // HN's own logout link clears the login cookie on the phone.
                void hn.logout();
                store.setAccount(null);
                router.back();
              }}
            />
          </>
        ) : (
          <>
            <Text style={s.h1}>{why === 'upvote' ? 'Upvote on Hacker News' : why === 'save' ? 'Save to Hacker News' : 'Log in to Hacker News'}</Text>
            <Text style={s.p}>
              {why
                ? `Log in, and this ${why === 'upvote' ? 'upvote' : 'save'} goes to your HN account. So do your upvotes and comments after it.`
                : 'Make upvotes and comments real. Without an account, upvotes stay on this device and only teach the recommender.'}
            </Text>
            <View style={{ gap: 10 }}>
              <TextInput
                value={acct}
                onChangeText={setAcct}
                placeholder="HN username"
                placeholderTextColor={C.faint}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                style={s.input}
              />
              <TextInput
                value={pw}
                onChangeText={setPw}
                placeholder="Password"
                placeholderTextColor={C.faint}
                secureTextEntry
                autoComplete="password"
                textContentType="password"
                style={s.input}
                onSubmitEditing={submit}
                returnKeyType="go"
              />
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            {busy ? <ActivityIndicator color={C.text} /> : <Button label="Log in" onPress={submit} />}
            {why ? <Button kind="ghost" label="Not now (keep it on this device)" onPress={() => router.back()} /> : null}
            <Text style={s.small}>
              Hacker News has no official login for apps. This app sends your username and password once, straight to news.ycombinator.com,
              the same way the HN login form does. It never stores your password. HN&apos;s login cookie stays in this phone&apos;s cookie
              store, as in a browser.
            </Text>
            <Text style={s.small}>
              What you post is public and must follow the{' '}
              <Text style={s.link} onPress={() => WebBrowser.openBrowserAsync('https://news.ycombinator.com/newsguidelines.html')}>
                Hacker News guidelines
              </Text>
              . Abuse is not tolerated: Hacker News removes abusive posts and bans accounts.
            </Text>
            <Text style={s.link} onPress={() => WebBrowser.openBrowserAsync('https://news.ycombinator.com/login')}>
              No account? Create one on Hacker News
            </Text>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
  column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.surface },
  inner: { padding: 22, gap: 16 },
  h1: { fontFamily: FONT, color: C.text, fontWeight: '700', fontSize: 26 },
  p: { fontFamily: FONT, color: C.dim, fontSize: 15.5, lineHeight: 22 },
  input: { fontFamily: FONT, backgroundColor: C.surface2,
    color: C.text,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  error: { fontFamily: FONT, color: C.danger, fontSize: 14 },
  small: { fontFamily: FONT, color: C.faint, fontSize: 12.5, lineHeight: 18 },
  link: { fontFamily: FONT, color: C.accent, fontSize: 14, fontWeight: '600' },
}),
);
