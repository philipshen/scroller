import { useLocalSearchParams } from 'expo-router';
import { Library, type Filter } from '../components/Library';

const FILTERS: Filter[] = ['all', 'read', 'liked', 'saved', 'highlights', 'hidden'];

/** Bookmarks & likes (from Profile), with your reading history as filters. `filter` picks the list to start on. */
export default function LibraryScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const start = FILTERS.find((f) => f === filter) ?? 'all';
  return <Library initialFilter={start} />;
}
