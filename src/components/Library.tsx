import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { FlatList, Image, StyleSheet, Text, TextInput, View } from 'react-native';
import { Pressable } from './Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from './Toast';
import type { Story } from '../reco/types';
import { useStore, type HistoryKind } from '../state/store';
import { useReadwiseSync } from '../state/useReadwiseSync';
import { COLUMN, FONT, themed, timeAgo, useTheme, type Palette } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
export type Filter = 'both' | 'liked' | 'saved' | 'read';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'both', label: 'Liked & Saved' },
  { key: 'liked', label: 'Liked' },
  { key: 'saved', label: 'Saved' },
  { key: 'read', label: 'Read' },
];

type Row = { story: Story; at: number; did: HistoryKind[] };
type Item = { kind: 'day'; label: string } | { kind: 'story'; row: Row };

function dayLabel(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(today) - start(d)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: days < 7 ? 'long' : undefined, month: 'short', day: 'numeric' });
}

/**
 * Saves & likes: the stories you liked or saved, newest first and grouped by
 * day, plus Read (what you opened, read, or highlighted), with a search over
 * all of it (titles, sites, authors, your highlights and notes), on the device.
 * Tap a story to read it in the app.
 */
export function Library({ initialFilter = 'both' }: { initialFilter?: Filter }) {
  const C = useTheme();
  const s = styles(C);
  const store = useStore();
  const insets = useSafeAreaInsets();
  const sync = useReadwiseSync();
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [query, setQuery] = useState('');

  // History, plus liked and saved stories from before history existed.
  const rows = new Map<string, Row>();
  for (const [id, h] of Object.entries(store.history)) rows.set(id, { story: h.story, at: h.at, did: h.did });
  for (const x of Object.values(store.saved)) if (!rows.has(x.id)) rows.set(x.id, { story: x, at: x.savedAt ?? 0, did: ['saved'] });
  for (const x of Object.values(store.liked)) if (!rows.has(x.id)) rows.set(x.id, { story: x, at: 0, did: ['liked'] });
  for (const h of Object.values(store.highlights))
    if (!rows.has(h.story.id)) rows.set(h.story.id, { story: h.story, at: h.items[h.items.length - 1]?.at ?? 0, did: [] });

  const keep = (r: Row) => {
    const id = r.story.id;
    switch (filter) {
      case 'both':
        return !!store.liked[id] || !!store.saved[id];
      case 'liked':
        return !!store.liked[id];
      case 'saved':
        return !!store.saved[id];
      case 'read':
        // Opened or read, or highlighted (you read it to highlight it).
        return r.did.includes('read') || r.did.includes('opened') || !!store.highlights[id];
    }
  };
  // Every word must appear somewhere in the story or in what you wrote on it.
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (r: Row) => {
    if (!terms.length) return true;
    const x = r.story;
    const marks = store.highlights[x.id]?.items.flatMap((h) => [h.text, h.note ?? '']) ?? [];
    const text = [x.title, x.domain ?? '', x.author, x.url ?? '', ...marks].join('\n').toLowerCase();
    return terms.every((t) => text.includes(t));
  };
  const list = [...rows.values()].filter((r) => keep(r) && matches(r)).sort((a, b) => b.at - a.at);
  const items: Item[] = [];
  let last = '';
  for (const row of list) {
    const label = row.at ? dayLabel(row.at) : 'Earlier';
    if (label !== last) items.push({ kind: 'day', label });
    last = label;
    items.push({ kind: 'story', row });
  }

  const unsave = (x: Story) => {
    store.toggleSave(x);
    toast('Removed from saved.', { label: 'Undo', onPress: () => store.toggleSave(x) });
  };

  /** The strongest thing you did, shown as one quiet icon. */
  const badge = (r: Row): { icon: IconName; color: string; label: string } | null => {
    const id = r.story.id;
    const hl = store.highlights[id]?.items.length;
    if (hl) return { icon: 'color-wand-outline', color: C.accent, label: `${hl} highlight${hl === 1 ? '' : 's'}` };
    if (store.saved[id]) return { icon: 'bookmark', color: C.accent, label: 'Saved' };
    if (store.liked[id]) return { icon: 'heart', color: C.accent, label: 'Liked' };
    if (r.did.includes('read')) return { icon: 'book-outline', color: C.dim, label: 'Read' };
    if (r.did.includes('opened')) return { icon: 'reader-outline', color: C.dim, label: 'Opened' };
    if (r.did.includes('hidden')) return { icon: 'eye-off-outline', color: C.faint, label: 'Hidden' };
    return null;
  };

  const header = (
    <View style={{ gap: 12, marginBottom: 6 }}>
      <View style={s.search}>
        <Ionicons name="search" size={17} color={C.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles, sites, highlights"
          placeholderTextColor={C.faint}
          style={s.searchInput}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="never"
          accessibilityLabel="Search bookmarks and history"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={17} color={C.faint} />
          </Pressable>
        ) : null}
      </View>
      {/* A wrapping row, not a horizontal scroll view: that kept a fixed height and cut the pills off with larger text sizes. */}
      <View style={s.filters}>
        {FILTERS.map((f) => (
          <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[s.filter, filter === f.key && s.filterOn]}>
            <Text style={[s.filterText, filter === f.key && s.filterTextOn]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>
      {filter === 'saved' ? (
        <Pressable style={s.rw} onPress={() => router.push('/readwise')}>
          <Ionicons name="library-outline" size={22} color={store.readwise ? C.accent : C.dim} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.rwTitle}>Readwise Reader</Text>
            <Text style={s.small}>
              {!store.readwise
                ? 'Send your saves to Reader.'
                : sync.progress
                  ? `Sending ${sync.progress.done + 1} of ${sync.progress.total}…`
                  : sync.pending
                    ? `Connected · ${sync.pending} not sent yet`
                    : 'Connected · new saves go to Reader'}
            </Text>
          </View>
          {store.readwise && sync.pending > 0 && !sync.progress ? (
            <Pressable onPress={sync.start} style={s.rwBtn} hitSlop={6}>
              <Text style={s.rwBtnText}>Send {sync.pending}</Text>
            </Pressable>
          ) : (
            <Ionicons name="chevron-forward" size={18} color={C.faint} />
          )}
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={s.root}>
      <FlatList
        style={s.column}
        data={items}
        keyExtractor={(it) => (it.kind === 'day' ? `day:${it.label}` : it.row.story.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={s.empty}>
            <Ionicons name={terms.length ? 'search' : 'time-outline'} size={34} color={C.faint} />
            <Text style={s.emptyText}>
              {terms.length
                ? `Nothing matches “${query.trim()}”.`
                : filter === 'saved'
                  ? 'Nothing saved yet. Tap Save on a story to keep it here.'
                  : filter === 'liked'
                    ? 'Nothing liked yet. Tap the heart on a story.'
                    : filter === 'read'
                      ? 'Stories you open show up here.'
                      : 'Stories you like or save show up here.'}
            </Text>
          </View>
        }
        renderItem={({ item: it }) => {
          if (it.kind === 'day') return <Text style={s.day}>{it.label}</Text>;
          const { story: x, at } = it.row;
          const b = badge(it.row);
          return (
            <Pressable style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]} onPress={() => router.push({ pathname: '/story/[id]', params: { id: x.id } })}>
              <View style={{ flex: 1, gap: 4 }}>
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
                  <Text style={s.small} numberOfLines={1}>
                    {x.domain ?? 'news.ycombinator.com'}
                    {at ? ` · ${timeAgo(at / 1000) === 'now' ? 'just now' : `${timeAgo(at / 1000)} ago`}` : ''}
                    {b ? ` · ${b.label}` : ''}
                  </Text>
                  {store.readwiseDocs[x.id] ? <Ionicons name="checkmark-circle" size={14} color={C.faint} accessibilityLabel="In Readwise" /> : null}
                </View>
              </View>
              {store.saved[x.id] ? (
                <Pressable onPress={() => unsave(x)} hitSlop={10} accessibilityLabel="Remove from saved">
                  <Ionicons name="bookmark" size={21} color={C.accent} />
                </Pressable>
              ) : b ? (
                <Ionicons name={b.icon} size={19} color={b.color} />
              ) : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
    column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.page },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface2, borderRadius: 11, paddingHorizontal: 11, height: 40 },
    searchInput: { flex: 1, fontFamily: FONT, color: C.text, fontSize: 15, paddingVertical: 0, height: 40, outlineStyle: 'none' } as object,
    filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    filter: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: C.surface2 },
    filterOn: { backgroundColor: C.text },
    filterText: { fontFamily: FONT, color: C.dim, fontSize: 13.5 },
    filterTextOn: { color: C.page },
    rw: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 12, padding: 14 },
    rwTitle: { fontFamily: FONT, color: C.text, fontSize: 15 },
    rwBtn: { backgroundColor: C.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    rwBtnText: { fontFamily: FONT, color: C.onAccent, fontSize: 13, fontWeight: '700' },
    day: { fontFamily: FONT, color: C.faint, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', paddingTop: 18, paddingBottom: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    title: { fontFamily: FONT, color: C.text, fontSize: 15, lineHeight: 21 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    faviconTile: { width: 16, height: 16, borderRadius: 4, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
    favicon: { width: 12, height: 12, borderRadius: 2 },
    small: { fontFamily: FONT, color: C.faint, fontSize: 12.5, flexShrink: 1 },
    empty: { alignItems: 'center', gap: 12, paddingTop: 80, paddingHorizontal: 30 },
    emptyText: { fontFamily: FONT, color: C.dim, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  }),
);
