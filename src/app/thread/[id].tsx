import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ThreadView } from '../../components/CommentsSheet';
import { fetchStoryById } from '../../lib/hn';
import { recallStory } from '../../lib/storyCache';
import type { Story } from '../../reco/types';
import { useStore } from '../../state/store';
import { useTheme } from '../../theme';

/** "Continue this thread": one comment and its replies, nested from the top again. */
export default function ThreadScreen() {
  const C = useTheme();
  const { id, story: storyId } = useLocalSearchParams<{ id: string; story: string }>();
  const store = useStore();
  const known = recallStory(storyId) ?? store.history[storyId]?.story ?? store.saved[storyId] ?? store.liked[storyId] ?? null;
  const [fetched, setFetched] = useState<Story | null>(null);
  useEffect(() => {
    if (known || !storyId) return;
    let live = true;
    fetchStoryById(storyId)
      .then((st) => live && setFetched(st))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [known, storyId]);
  const story = known ?? fetched;
  if (!story)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.page }}>
        <ActivityIndicator color={C.dim} />
      </View>
    );
  return <ThreadView story={story} commentId={id} />;
}
