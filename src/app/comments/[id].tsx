import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { CommentsView } from '../../components/CommentsSheet';
import { ToastHost } from '../../components/Toast';
import { recallStory } from '../../lib/storyCache';
import { useStore } from '../../state/store';

/**
 * Comments in a native sheet (phones). Swipe it down to close. The web uses
 * the in-page sheet or the side panel instead (see FeedScreen).
 */
export default function CommentsScreen() {
  const { id, reply, compose } = useLocalSearchParams<{ id: string; reply?: string; compose?: string }>();
  const store = useStore();
  const story = recallStory(id) ?? store.history[id]?.story ?? store.saved[id] ?? store.liked[id] ?? null;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View style={{ flex: 1 }}>
      <CommentsView story={story} variant="native" onClose={close} replyId={reply} compose={!!compose} />
      {/* The sheet covers the app's own toasts: show them in here. */}
      <ToastHost bottom={64} />
    </View>
  );
}
