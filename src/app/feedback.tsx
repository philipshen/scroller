import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '../components/Toast';
import { Button } from '../components/ui';
import { connectToken, currentShot, feedbackToken, forgetToken, GITHUB_TOKEN_URL, sendFeedback, setShot } from '../lib/feedback';
import { REPO, reportProblem } from '../lib/readerReport';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';

/** Feedback to GitHub issues: from a shake (`shot`, with a screenshot) or from About. */
export default function FeedbackScreen() {
  const C = useTheme();
  const s = styles(C);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ shot?: string }>();
  const [shot] = useState(() => (params.shot ? currentShot() : null));
  const [withShot, setWithShot] = useState(true);
  const [text, setText] = useState('');
  /** undefined: still reading it from the Keychain */
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [setup, setSetup] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void feedbackToken().then((t) => live && setToken(t));
    return () => {
      live = false;
      // Do not keep the picture around after the form closes.
      setShot(null);
    };
  }, []);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = () => {
    const words = text.trim();
    if (!words) return setError('Write what happened first.');
    if (!token) {
      void reportProblem(words);
      return;
    }
    void run(async () => {
      const issue = await sendFeedback(token, words, withShot ? shot : null);
      router.back();
      toast(`Sent as issue #${issue.number}.`, { label: 'View', onPress: () => void WebBrowser.openBrowserAsync(issue.url) });
    });
  };

  const connect = () =>
    void run(async () => {
      setToken(await connectToken(pasted));
      setPasted('');
      setSetup(false);
    });

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 110 : 0}>
      <ScrollView style={s.column} contentContainerStyle={[s.inner, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="What happened, or what would be better?"
          placeholderTextColor={C.faint}
          style={[s.input, s.text]}
          multiline
          autoFocus
        />
        {error ? <Text style={s.error}>{error}</Text> : null}
        {busy || token === undefined ? <ActivityIndicator color={C.text} /> : <Button label={token ? 'Send' : 'Continue on GitHub'} onPress={send} />}

        {shot && token ? (
          <View style={s.shotRow}>
            <Image source={{ uri: `data:image/jpeg;base64,${shot.jpeg}` }} style={[s.shot, !withShot && { opacity: 0.25 }]} resizeMode="contain" accessibilityLabel="Screenshot" />
            <View style={{ flex: 1, gap: 10 }}>
              <Text style={s.p}>Include the screenshot</Text>
              <Switch value={withShot} onValueChange={setWithShot} trackColor={{ true: C.accent }} accessibilityLabel="Include the screenshot" />
            </View>
          </View>
        ) : null}

        <Text style={s.small}>
          {token
            ? `This opens a public issue on github.com/${REPO}. Anyone can see it${shot ? ', and the screenshot' : ''}.`
            : 'This opens a pre-filled page on GitHub. You check it and submit it there. It has no screenshot.'}
        </Text>

        {token ? (
          <Text style={s.link} onPress={() => void forgetToken().then(() => setToken(null))}>
            Disconnect GitHub
          </Text>
        ) : token === null && !setup ? (
          <Text style={s.link} onPress={() => setSetup(true)}>
            Maintainer? Send from here, with a screenshot
          </Text>
        ) : null}

        {setup && !token ? (
          <>
            <Text style={s.link} onPress={() => void WebBrowser.openBrowserAsync(GITHUB_TOKEN_URL)}>
              1. Create a GitHub token
            </Text>
            <Text style={s.p}>Under Repository access, pick only {REPO}. Issues and Contents must say Read and write.</Text>
            <Text style={s.p}>2. Paste it here:</Text>
            <TextInput
              value={pasted}
              onChangeText={setPasted}
              placeholder="github_pat_…"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              autoCorrect={false}
              style={s.input}
              onSubmitEditing={connect}
              returnKeyType="done"
            />
            <Button label="Connect" onPress={connect} />
            <Text style={s.small}>The token stays in this phone&apos;s secure storage. The app sends it only to GitHub.</Text>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
    column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.surface },
    inner: { padding: 20, gap: 16 },
    p: { fontFamily: FONT, color: C.dim, fontSize: 15, lineHeight: 21 },
    small: { fontFamily: FONT, color: C.faint, fontSize: 12.5, lineHeight: 18 },
    link: { fontFamily: FONT, color: C.link, fontSize: 14.5, fontWeight: '600', lineHeight: 21 },
    input: { fontFamily: FONT, backgroundColor: C.surface2, color: C.text, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, borderWidth: 1, borderColor: C.border },
    text: { minHeight: 110, maxHeight: 220, textAlignVertical: 'top' },
    error: { fontFamily: FONT, color: C.danger, fontSize: 14 },
    shotRow: { flexDirection: 'row', gap: 16, alignItems: 'center' },
    shot: { width: 100, height: 216, borderRadius: 8, backgroundColor: C.surface2 },
  }),
);
