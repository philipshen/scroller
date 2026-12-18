import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { toast } from '../components/Toast';
import { Button } from '../components/ui';
import { readwise, READWISE_TOKEN_URL } from '../lib/readwise';
import { useStore } from '../state/store';
import { useReadwiseSync } from '../state/useReadwiseSync';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';

/** Connect Readwise Reader: every save goes to Reader's "Later" list too. */
export default function ReadwiseScreen() {
  const C = useTheme();
  const s = styles(C);
  const store = useStore();
  const sync = useReadwiseSync();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    const t = token.trim();
    if (!t) return setError('Paste your access token.');
    setBusy(true);
    setError(null);
    try {
      await readwise.check(t);
      store.setReadwise(t);
      setToken('');
      toast('Readwise connected. New saves go to Reader.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.column} contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>Readwise Reader</Text>
        {store.readwise ? (
          <>
            <Text style={s.p}>Connected. Each story you save or like also goes to Reader&apos;s Later list, tagged hacker-news, with a link to the HN discussion.</Text>
            {sync.progress ? (
              <Text style={s.p}>
                Sending {sync.progress.done + 1} of {sync.progress.total}…
              </Text>
            ) : sync.pending > 0 ? (
              <Button label={`Send ${sync.pending} ${sync.pending === 1 ? 'story' : 'stories'} now`} onPress={sync.start} />
            ) : (
              <Text style={s.small}>All your saves and likes are in Reader.</Text>
            )}
            <Text style={s.small}>Removing a save or a like here does not delete it from Reader, so your highlights stay safe.</Text>
            <Button
              kind="danger"
              label="Disconnect Readwise"
              onPress={() => {
                store.setReadwise(null);
                router.back();
              }}
            />
          </>
        ) : (
          <>
            <Text style={s.p}>Send the stories you save or like here to Readwise Reader, to read and highlight later.</Text>
            <Text style={s.link} onPress={() => WebBrowser.openBrowserAsync(READWISE_TOKEN_URL)}>
              1. Copy your access token from readwise.io/access_token ↗
            </Text>
            <Text style={s.p}>2. Paste it here:</Text>
            <TextInput
              value={token}
              onChangeText={setToken}
              placeholder="Readwise access token"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              autoCorrect={false}
              style={s.input}
              onSubmitEditing={connect}
              returnKeyType="done"
            />
            {error ? <Text style={s.error}>{error}</Text> : null}
            {busy ? <ActivityIndicator color={C.text} /> : <Button label="Connect" onPress={connect} />}
            <Text style={s.small}>The token stays on this device. The app sends it only to Readwise, through this app&apos;s own server.</Text>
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
    h1: { fontFamily: FONT, color: C.text, fontWeight: '700', fontSize: 24 },
    p: { fontFamily: FONT, color: C.dim, fontSize: 15.5, lineHeight: 22 },
    small: { fontFamily: FONT, color: C.faint, fontSize: 12.5, lineHeight: 18 },
    link: { fontFamily: FONT, color: C.link, fontSize: 15, fontWeight: '600', lineHeight: 22 },
    input: { fontFamily: FONT, backgroundColor: C.surface2, color: C.text, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, borderWidth: 1, borderColor: C.border },
    error: { fontFamily: FONT, color: C.danger, fontSize: 14 },
  }),
);
