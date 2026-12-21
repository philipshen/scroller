import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rememberStory } from '../lib/storyCache';
import type { FeedItem, FeedMode, Story } from '../reco/types';
import { useStore } from '../state/store';
import { useFeed } from '../state/useFeed';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';
import { CommentsView } from './CommentsSheet';
import { prefetchStories } from '../lib/precache';
import { FocusBar, type TabRoute } from './FocusBar';
import { Rail, RAIL_BOTTOM, RAIL_W, StoryView, type FocusControls, type PageActions } from './StoryPage';
import { useTabBar } from './TabBar';
import { Button } from './ui';

/**
 * TikTok mechanics for text: one story per swipe, from the status bar to the
 * tab bar (no header). Tap a story to focus it: the same story, in the same
 * place, stops fading out at the bottom and its text scrolls. See StoryPage.
 * The actions on the right are one column that stays put, for the story on
 * screen, like Instagram Reels.
 *
 * Wide screens (desktop web, tablets) work like TikTok / YouTube Shorts on
 * desktop: the story on the left, its comments always open on the right.
 */
const WIDE = 980;
const PANEL = 420;

/** The focused story. */
type Open = { item: FeedItem; index: number };

/** One feed tab: For You, or HN's Top or New. */
export function FeedScreen({ mode }: { mode: FeedMode }) {
  const C = useTheme();
  const s = styles(C);
  const store = useStore();
  const feed = useFeed(mode);
  const insets = useSafeAreaInsets();
  const tabBar = useTabBar();
  const [listH, setListH] = useState(0);
  const list = useRef<FlatList<FeedItem>>(null);
  const scrollY = useRef(0);
  const wide = useWindowDimensions().width >= WIDE;
  // One story fills the space between the status bar and the tab bar; nothing
  // of the next one shows. The tab bar floats over the screen (iOS, web), so
  // the list stops above it.
  const barSpace = tabBar.space;
  const headerH = insets.top;
  /** Height of one story in the feed. */
  const height = listH > 200 ? listH : 0;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
    if (!height) return;
    const i = Math.round(e.nativeEvent.contentOffset.y / height);
    if (i !== feed.active && i >= 0 && i < feed.items.length) feed.setActive(i);
  };

  const goTo = useCallback(
    (i: number) => {
      if (i < 0 || i >= feed.items.length) return;
      list.current?.scrollToIndex({ index: i, animated: true });
    },
    [feed.items.length],
  );

  // ---- Focus: the card itself starts scrolling (see StoryView) ----
  const [open, setOpen] = useState<Open | null>(null);
  /** Where you left off in each story: focusing it again scrolls back there (cards always show the top). */
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const liveY = useRef(0);
  /** The focused story's progress (driven natively by its scroll) and scrubbing, handed out by StoryView. */
  const [controls, setControls] = useState<FocusControls | null>(null);

  const openStory = (index: number) => {
    const item = feed.items[index];
    if (!item || !height || open) return;
    liveY.current = 0;
    // Line the story up exactly with the screen first, if a swipe left it between two.
    if (Math.abs(index * height - scrollY.current) > 1) list.current?.scrollToIndex({ index, animated: false });
    setOpen({ item, index });
    // A progress bar appears above the tab bar (FocusBar). On the web the bar
    // also shrinks to a capsule; the iOS system bar stays as it is.
    tabBar.setHidden(true);
    feed.actions.setReading(item.story, true);
  };

  /** Unfocus (the story scrolls back to its top by itself), or (next) move on to the next story. */
  const closeStory = (next = false) => {
    if (!open) return;
    feed.actions.setReading(open.item.story, false);
    setOffsets((o) => ({ ...o, [open.item.story.id]: Math.max(0, Math.round(liveY.current)) }));
    setOpen(null);
    tabBar.setHidden(false);
    if (next) goTo(open.index + 1);
  };

  /** Long-press, then swipe, in the open story: close it and move to the next (1) or previous (-1) story. */
  const flip = (dir: 1 | -1) => {
    if (!open) return false;
    const to = open.index + dir;
    if (to < 0 || to >= feed.items.length) return false;
    closeStory();
    goTo(to);
    return true;
  };

  // Android back button closes the open story first.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeStory();
      return true;
    });
    return () => sub.remove();
  });

  // Fetch the next few stories' pages ahead of time (they open at once).
  const ahead = feed.items
    .slice(feed.active + 3, feed.active + 11)
    .map((i) => i.story.id)
    .join(',');
  useEffect(() => {
    if (!ahead) return;
    const byId = new Map(feed.items.map((i) => [i.story.id, i.story]));
    prefetchStories(ahead.split(',').map((id) => ({ id, url: byId.get(id)?.url ?? null })));
    // Only when the stories ahead change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ahead]);

  // Never leave the tab bar hidden behind us.
  useEffect(() => () => tabBar.setHidden(false), [tabBar]);

  /** A tab in the focus capsule: close the story, then go there. */
  const switchTab = (route: TabRoute) => {
    closeStory();
    if (route === (mode === 'forYou' ? '/' : `/${mode}`)) return;
    router.navigate(route);
  };

  /** Back to the top of the feed, then load fresh stories (same as pulling down at the top). */
  const refresh = () => {
    closeStory();
    list.current?.scrollToOffset({ offset: 0, animated: true });
    feed.refresh();
  };

  /** The double arrow. The first time, it says what it does (and asks) first. */
  const refreshFromButton = () => {
    if (store.tips.includes('refresh-button')) return refresh();
    Alert.alert(
      'Back to the top',
      "This button scrolls all the way to the top and refreshes your feed. Posts you've read will not appear in the updated feed.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Refresh',
          isPreferred: true,
          onPress: () => {
            store.markTip('refresh-button');
            refresh();
          },
        },
      ],
    );
  };

  const openComments = useCallback(
    (st: Story) => {
      feed.actions.comments(st);
      // On wide screens the comments are already open beside the story.
      if (wide) return;
      // A native sheet over everything (the tab bar too).
      rememberStory(st);
      router.push({ pathname: '/comments/[id]', params: { id: st.id } });
    },
    [feed.actions, wide],
  );

  const cur = feed.items[feed.active]?.story;

  // closeStory reads refs only when a handler runs (a tap), never while rendering.
  const actionsFor = (st: Story, index: number): PageActions => ({
    onUpvote: () => feed.actions.upvote(st),
    onSave: () => feed.actions.save(st),
    onShare: () => feed.actions.share(st),
    onOpen: () => feed.actions.open(st),
    onComments: () => openComments(st),
    onHide: () => {
      // eslint-disable-next-line react-hooks/refs -- runs on tap
      if (open?.item.story.id === st.id) closeStory();
      feed.actions.hide(st);
    },
    // eslint-disable-next-line react-hooks/refs -- runs on tap
    onRead: (on) => (on ? openStory(index) : closeStory()),
    onDeepRead: () => feed.actions.read(st),
    // eslint-disable-next-line react-hooks/refs -- runs on tap
    onNext: () => (open ? closeStory(true) : goTo(index + 1)),
    onFocusTag: (f) => {
      if (open) closeStory();
      feed.setFocus(f);
    },
  });

  const onOffset = (y: number) => {
    liveY.current = y;
  };
  const onFocusControls = useCallback((c: FocusControls | null) => setControls(c), []);

  const renderItem = ({ item, index }: { item: FeedItem; index: number }) => {
    const st = item.story;
    const isOpen = open?.item.story.id === st.id;
    return (
      <StoryView
        item={item}
        height={height}
        load={index >= feed.active - 1 && index <= feed.active + 2}
        focused={isOpen}
        resumeY={offsets[st.id] ?? 0}
        onOffset={isOpen ? onOffset : undefined}
        onFocusControls={isOpen ? onFocusControls : undefined}
        onFlip={isOpen ? flip : undefined}
        liked={!!store.liked[st.id]}
        saved={!!store.saved[st.id]}
        {...actionsFor(st, index)}
      />
    );
  };

  const footer =
    feed.exhausted && height ? (
      <View style={[s.end, { height }]}>
        <Ionicons name="checkmark-circle-outline" size={48} color={C.good} />
        <Text style={s.endTitle}>{"You're all caught up"}</Text>
        <Text style={s.endText}>
          {feed.focus
            ? 'That is every story on this topic in the time window.'
            : 'You have seen every story in this window. Widen the time window, lower the minimum points, or try another tab.'}
        </Text>
        <View style={{ width: 240, gap: 10 }}>
          {feed.focus ? (
            <Button label="Clear the topic" onPress={() => feed.setFocus(null)} />
          ) : (
            <Button label="Tune the algorithm" onPress={() => router.push('/settings')} />
          )}
          <Button kind="ghost" label="Show seen stories again" onPress={store.resetSeen} />
        </View>
      </View>
    ) : null;

  /** The story the actions act on: the open one, or the one on screen. */
  const railStory = open?.item.story ?? (height > 0 ? cur : undefined);
  return (
    <View style={[s.root, wide && s.rootWide]}>
      <View style={s.stage}>
        <View style={s.column}>
          {/* No header: just room for the status bar. */}
          <View style={{ height: headerH }} />
          <View style={[s.fill, { marginBottom: barSpace }]} onLayout={(e) => setListH(Math.floor(e.nativeEvent.layout.height))}>
            {height > 0 && feed.items.length > 0 ? (
              <FlatList
                key={`${mode}|${feed.focus ?? ''}`}
                ref={list}
                data={feed.items}
                keyExtractor={(i) => i.story.id}
                renderItem={renderItem}
                extraData={[store.liked, store.saved, open, offsets]}
                // While a story is focused, it scrolls; the feed holds still.
                scrollEnabled={!open}
                pagingEnabled
                decelerationRate="fast"
                snapToInterval={height}
                snapToAlignment="start"
                disableIntervalMomentum
                showsVerticalScrollIndicator={false}
                onScroll={onScroll}
                scrollEventThrottle={32}
                getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
                initialNumToRender={2}
                maxToRenderPerBatch={3}
                windowSize={5}
                ListFooterComponent={footer ?? undefined}
                // Pull down at the top: fresh stories.
                refreshControl={<RefreshControl refreshing={feed.refreshing} onRefresh={feed.refresh} tintColor={C.dim} colors={[C.accent]} />}
              />
            ) : (
              <View style={s.center}>
                {feed.error ? (
                  <>
                    <Text style={s.endText}>Could not reach Hacker News: {feed.error}</Text>
                    <Button label="Try again" onPress={feed.retry} />
                  </>
                ) : feed.exhausted ? (
                  footer
                ) : (
                  <ActivityIndicator color={C.dim} />
                )}
              </View>
            )}

          </View>

          {open && controls && !wide ? (
            <FocusBar
              mode={mode}
              progress={controls.progress}
              space={Platform.OS === 'ios' ? barSpace : 0}
              lift={barSpace}
              bottomInset={insets.bottom}
              onSeek={controls.seek}
              onTab={switchTab}
            />
          ) : null}

          {railStory ? (
            <View style={[s.rail, { bottom: barSpace + RAIL_BOTTOM }]} pointerEvents="box-none">
              <Rail
                story={railStory}
                liked={!!store.liked[railStory.id]}
                saved={!!store.saved[railStory.id]}
                a={actionsFor(railStory, open?.index ?? feed.active)}
                feed={{
                  focused: !!open,
                  refreshing: feed.refreshing,
                  onRefresh: refreshFromButton,
                  onNext: () => (open ? closeStory(true) : goTo(feed.active + 1)),
                }}
              />
            </View>
          ) : null}
        </View>
      </View>
      {wide ? (
        <View style={s.panel}>
          <CommentsView story={cur ?? null} variant="panel" onEngage={() => cur && feed.actions.comments(cur)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  rootWide: { flexDirection: 'row' },
  stage: { flex: 1, alignItems: 'center' },
  panel: { width: PANEL, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.border },
  column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.page },
  fill: { flex: 1 },
  rail: { position: 'absolute', right: 0, width: RAIL_W, alignItems: 'center', zIndex: 20 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  end: { alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 32 },
  endTitle: { fontFamily: FONT, color: C.text, fontSize: 24, fontWeight: '800' },
  endText: { fontFamily: FONT, color: C.dim, fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 340 },
}),
);
