import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Pressable } from '../../components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Filter } from '../../components/Library';
import { showMenu } from '../../components/ActionMenu';
import { Group, Row } from '../../components/ListRows';
import { TAB_LIFT } from '../../components/TabBar';
import { hn } from '../../lib/hnClient';
import { downloadModel, useLocalModel } from '../../lib/localModel';
import { calibration, calibrationLabel } from '../../reco/model';
import { useStore } from '../../state/store';
import { avatarColor, COLUMN, compact, FONT, themed, useTheme, type Palette } from '../../theme';

const APPEARANCE = [
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
] as const;

const openLibrary = (filter: Filter = 'both') => router.push({ pathname: '/library', params: { filter } });

/**
 * You, as a plain grouped list: your stats, your two accounts (Hacker News,
 * Readwise), the recommender's settings, and your bookmarks and history.
 */
export default function ProfileScreen() {
  const C = useTheme();
  const s = styles(C);
  const store = useStore();
  const insets = useSafeAreaInsets();
  const user = store.account?.user ?? null;
  const [karma, setKarma] = useState<{ user: string; value: number | null } | null>(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    hn.karma(user)
      .then((value) => live && setKarma({ user, value }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user]);

  const history = Object.values(store.history);
  const cal = calibration(store.model);
  const highlights = Object.values(store.highlights).reduce((n, h) => n + h.items.length, 0);
  const stats: { label: string; value: number; filter: Filter }[] = [
    { label: 'Read', value: history.filter((h) => h.did.includes('read') || h.did.includes('opened')).length, filter: 'read' },
    { label: 'Liked', value: Object.keys(store.liked).length, filter: 'liked' },
    { label: 'Saved', value: Object.keys(store.saved).length, filter: 'saved' },
    // Highlighted stories are in Read.
    { label: 'Highlights', value: highlights, filter: 'read' },
  ];
  // Saves and likes only (Read is a filter inside, kept in the cache).
  const libraryCount = new Set([...Object.keys(store.saved), ...Object.keys(store.liked)]).size;
  const karmaText = user && karma?.user === user && karma.value !== null ? `${compact(karma.value)} karma` : null;

  return (
    <View style={s.root}>
      <ScrollView style={s.column} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 20, paddingBottom: insets.bottom + TAB_LIFT + 30, gap: 26 }}>
        {/* Who you are */}
        <View style={s.me}>
          <View style={[s.avatar, { backgroundColor: user ? avatarColor(user) : C.surface2 }]}>
            {user ? <Text style={s.avatarText}>{user[0]?.toUpperCase()}</Text> : <Ionicons name="person" size={30} color={C.faint} />}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.name} numberOfLines={1}>
              {user ?? 'You'}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {user ? (karmaText ?? 'Hacker News') : 'Not signed in'}
            </Text>
          </View>
        </View>

        {/* Stats: each opens Saves & likes on that list */}
        <View style={[s.card, s.stats]}>
          {stats.map((x, i) => (
            <Pressable
              key={x.label}
              style={({ pressed }) => [s.stat, i > 0 && s.statDivider, pressed && { opacity: 0.6 }]}
              onPress={() => openLibrary(x.filter)}
              accessibilityLabel={`${x.value} ${x.label}`}
            >
              <Text style={s.statValue}>{compact(x.value)}</Text>
              <Text style={s.statLabel}>{x.label}</Text>
            </Pressable>
          ))}
        </View>

        <Group title="Accounts">
          <Row
            icon={<Text style={s.yLogo}>Y</Text>}
            tint="#ff6600"
            label="Hacker News"
            detail={user ?? 'Sign in'}
            onPress={() => router.push('/login')}
          />
          <Row icon="book" tint="#30b0c7" label="Readwise" detail={store.readwise ? 'Connected' : 'Connect'} onPress={() => router.push('/readwise')} last />
        </Group>

        <Group>
          <Row
            icon="sparkles"
            tint="#5e5ce6"
            label="Recommender settings"
            detail={calibrationLabel(cal)}
            onPress={() => router.push('/settings')}
          />
          <Row icon="bookmark" tint="#0a84ff" label="Saves & likes" detail={libraryCount ? compact(libraryCount) : undefined} onPress={() => openLibrary()} last />
        </Group>

        <Group>
          <Row
            icon="contrast"
            tint="#636366"
            label="Appearance"
            detail={APPEARANCE.find((a) => a.value === store.appearance)?.label}
            onPress={() =>
              showMenu({
                title: 'Appearance',
                options: APPEARANCE.map((a) => ({ label: a.label, onPress: () => store.setAppearance(a.value) })),
              })
            }
          />
          <AiRow />
          <Row icon="information" tint="#8e8e93" label="About" onPress={() => router.push('/about')} last />
        </Group>
      </ScrollView>
    </View>
  );
}

/**
 * AI summaries, on or off. On a phone without its own model the row says so
 * instead; on Android the model may have to be downloaded first.
 */
function AiRow() {
  const { settings, setSettings } = useStore();
  const model = useLocalModel();
  const row = { icon: 'document-text', tint: '#30a46c', label: 'AI summaries' } as const;
  if (model.status === 'ready') return <Row {...row} toggle={settings.aiSummaries} onPress={() => setSettings({ aiSummaries: !settings.aiSummaries })} />;
  if (model.status === 'downloadable')
    return (
      <Row
        {...row}
        detail="Set up"
        onPress={() =>
          Alert.alert('Download the AI model?', 'Summaries are written on your phone by Google’s Gemini Nano. Android downloads it once; it can be large, so use Wi-Fi.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Download', onPress: () => void downloadModel() },
          ])
        }
      />
    );
  if (model.status === 'downloading') return <Row {...row} detail={model.progress === null ? 'Downloading…' : `Downloading ${Math.round(model.progress * 100)}%`} onPress={() => {}} />;
  return (
    <Row
      {...row}
      detail={model.status === 'checking' ? '' : 'Not available'}
      onPress={() =>
        Alert.alert(
          'AI summaries',
          `Summaries are written on your phone, never on a server, so they need a phone with its own AI model: an iPhone with Apple Intelligence turned on (iOS 26 or later), or an Android phone with Gemini Nano.${model.status === 'unavailable' ? `\n\nThis phone says: ${model.reason}` : ''}`,
        )
      }
    />
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
    column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.page },
    me: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 4 },
    avatar: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontFamily: FONT, color: '#fff', fontSize: 26 },
    // The one bold line on the screen.
    name: { fontFamily: FONT, color: C.text, fontSize: 22, fontWeight: '700' },
    sub: { fontFamily: FONT, color: C.dim, fontSize: 13.5 },
    card: { backgroundColor: C.surface, borderRadius: 14, overflow: 'hidden' },
    stats: { flexDirection: 'row', paddingVertical: 14 },
    stat: { flex: 1, alignItems: 'center', gap: 3 },
    statDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.border },
    statValue: { fontFamily: FONT, color: C.text, fontSize: 19 },
    statLabel: { fontFamily: FONT, color: C.dim, fontSize: 12 },
    yLogo: { fontFamily: FONT, color: '#fff', fontSize: 16, fontWeight: '700' },
  }),
);
