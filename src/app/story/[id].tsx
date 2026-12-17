import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StoryView } from '../../components/StoryPage';
import { fetchStoryById } from '../../lib/hn';
import { recallStory, rememberStory } from '../../lib/storyCache';
import type { Story } from '../../reco/types';
import { useStore } from '../../state/store';
import { useStoryActions } from '../../state/useStoryActions';
import { FONT, useTheme } from '../../theme';

/** A story opened from Bookmarks & history, Search, or a link to an HN discussion: the same full-screen reader as the feed. */
export default function StoryScreen() {
  const C = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const insets = useSafeAreaInsets();
  const act = useStoryActions();
  // Keep the story on screen even if you unsave it while reading.
  const found = store.saved[id] ?? store.liked[id] ?? store.history[id]?.story ?? store.highlights[id]?.story ?? recallStory(id) ?? null;
  const [story, setStory] = useState<Story | null>(found);
  if (!story && found) setStory(found);
  // Not seen in the app yet (a link to an HN discussion): fetch it.
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (story || found || !store.hydrated) return;
    let live = true;
    fetchStoryById(id)
      .then((st) => {
        if (!live) return;
        if (st) {
          rememberStory(st);
          setStory(st);
        } else setMissing(true);
      })
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
    };
  }, [id, story, found, store.hydrated]);

  const storyId = story?.id;
  useEffect(() => {
    if (story) act.engage(story);
    // Once per story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId]);

  if (!story)
    return (
      <View style={[s.center, { backgroundColor: C.page }]}>
        {missing ? (
          <Text style={{ fontFamily: FONT, color: C.dim }}>Could not find this story on Hacker News.</Text>
        ) : (
          <ActivityIndicator color={C.dim} />
        )}
      </View>
    );

  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  return (
    <View style={{ flex: 1, backgroundColor: C.page }}>
      <StoryView
        item={{ story, reason: { kind: 'saved', because: [] } }}
        liked={!!store.liked[story.id]}
        saved={!!store.saved[story.id]}
        focused
        // The screen header already clears the status bar.
        bottomSpace={insets.bottom}
        nextLabel="Back"
        tapToClose={false}
        rail
        onUpvote={() => act.upvote(story)}
        onSave={() => act.save(story)}
        onShare={() => act.share(story)}
        onOpen={() => act.open(story)}
        onComments={() => {
          act.comments(story);
          // The native comments sheet.
          rememberStory(story);
          router.push({ pathname: '/comments/[id]', params: { id: story.id } });
        }}
        onHide={back}
        onRead={(on) => !on && back()}
        onDeepRead={() => act.read(story)}
        onNext={back}
        onFocusTag={() => {}}
      />
    </View>
  );
}

const s = StyleSheet.create({ center: { flex: 1, alignItems: 'center', justifyContent: 'center' } });
