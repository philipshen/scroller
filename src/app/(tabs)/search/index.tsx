import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../../../components/Pressable';
import { useTabBar } from '../../../components/TabBar';
import { searchStories } from '../../../lib/hn';
import { isHidden } from '../../../lib/moderation';
import { rememberStory } from '../../../lib/storyCache';
import type { Story } from '../../../reco/types';
import { useStore } from '../../../state/store';
import { compact, FONT, themed, timeAgo, useTheme, type Palette } from '../../../theme';

type Sort = 'relevance' | 'new';
type Results = { key: string; stories?: Story[]; error?: string };

/** Wait this long after the last keystroke before searching. */
const DEBOUNCE_MS = 300;

/**
 * Search Hacker News stories (Algolia's HN Search API, straight from the
 * phone). Results open in the same reader as the feed.
 *
 * iOS: the native header search bar. Android: its header search hides behind
 * an icon, so the field sits at the top, always open.
 */
const ANDROID = Platform.OS === 'android';

export default function SearchScreen() {
  const C = useTheme();
  const s = styles(C);
  const { settings } = useStore();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('relevance');
  const [results, setResults] = useState<Results | null>(null);
  const insets = useSafeAreaInsets();
  const { space } = useTabBar();
  const q = query.trim();
  const key = `${sort}|${q}`;

  useEffect(() => {
    if (!q) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      searchStories(q, sort, ctrl.signal)
        .then((stories) => setResults({ key, stories }))
        .catch((e: Error) => {
          if (!ctrl.signal.aborted) setResults({ key, error: e.message || 'Network error' });
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, sort, key]);

  const current = results?.key === key ? results : null;
  const open = (story: Story) => {
    rememberStory(story);
    router.push({ pathname: '/story/[id]', params: { id: story.id } });
  };

  return (
    <>
      {ANDROID ? (
        <>
          <Stack.Screen options={{ headerShown: false }} />
          <View style={[s.field, { marginTop: insets.top + 12 }]}>
            <Ionicons name="search" size={20} color={C.dim} />
            <TextInput
              style={s.input}
              value={query}
              onChangeText={setQuery}
              placeholder="Search Hacker News"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              selectionColor={C.accent}
              cursorColor={C.accent}
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color={C.faint} />
              </Pressable>
            ) : null}
          </View>
        </>
      ) : (
        <>
          <Stack.Screen options={{ title: 'Search', headerLargeTitle: true }} />
          <Stack.SearchBar
            placement="automatic"
            placeholder="Search Hacker News"
            autoCapitalize="none"
            onChangeText={(e) => setQuery(e.nativeEvent.text)}
            onCancelButtonPress={() => setQuery('')}
          />
        </>
      )}
      <FlatList
        data={q ? (current?.stories ?? []).filter((x) => !isHidden(x, settings)) : []}
        keyExtractor={(x) => x.id}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        // Android: our tab bar floats over the list. iOS insets for its bar itself.
        contentContainerStyle={[s.list, { paddingBottom: ANDROID ? space + 30 : 30 }]}
        ListHeaderComponent={
          q ? (
            <View style={s.sorts}>
              {(['relevance', 'new'] as const).map((k) => (
                <Pressable key={k} onPress={() => setSort(k)} style={[s.sort, sort === k && s.sortOn]} accessibilityState={{ selected: sort === k }}>
                  <Text style={[s.sortText, sort === k && s.sortTextOn]}>{k === 'relevance' ? 'Relevant' : 'Newest'}</Text>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={s.empty}>
            {!q ? (
              <>
                <Ionicons name="search" size={34} color={C.faint} />
                <Text style={s.emptyText}>Search every story on Hacker News.</Text>
              </>
            ) : !current ? (
              <ActivityIndicator color={C.dim} />
            ) : current.error ? (
              <Text style={s.emptyText}>Could not search: {current.error}</Text>
            ) : (
              <Text style={s.emptyText}>No stories match “{q}”.</Text>
            )}
          </View>
        }
        renderItem={({ item: x }) => (
          <Pressable style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]} onPress={() => open(x)}>
            <Text style={s.title} numberOfLines={3}>
              {x.title}
            </Text>
            <View style={s.metaRow}>
              {x.domain ? (
                // White tile: dark site icons vanish on the dark page.
                <View style={s.faviconTile}>
                  <Image source={{ uri: `https://icons.duckduckgo.com/ip3/${x.domain}.ico` }} style={s.favicon} />
                </View>
              ) : null}
              <Text style={s.meta} numberOfLines={1}>
                {x.domain ?? 'news.ycombinator.com'} · {compact(x.points)} points · {compact(x.comments)} comments · {timeAgo(x.time)}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    list: { paddingHorizontal: 16 },
    field: {
      marginHorizontal: 16,
      marginBottom: 4,
      height: 52,
      borderRadius: 26,
      paddingHorizontal: 18,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: C.surface2,
    },
    input: { flex: 1, fontFamily: FONT, fontSize: 16.5, color: C.text, paddingVertical: 0 },
    sorts: { flexDirection: 'row', gap: 8, paddingVertical: 10 },
    sort: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: C.surface2 },
    sortOn: { backgroundColor: C.text },
    sortText: { fontFamily: FONT, color: C.dim, fontSize: 13.5 },
    sortTextOn: { color: C.page },
    row: { gap: 5, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    title: { fontFamily: FONT, color: C.text, fontSize: 15, lineHeight: 21 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    faviconTile: { width: 16, height: 16, borderRadius: 4, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
    favicon: { width: 12, height: 12, borderRadius: 2 },
    meta: { fontFamily: FONT, color: C.faint, fontSize: 12.5, flexShrink: 1 },
    empty: { alignItems: 'center', gap: 12, paddingTop: 80, paddingHorizontal: 30 },
    emptyText: { fontFamily: FONT, color: C.dim, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  }),
);
