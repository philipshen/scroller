import { useLocalSearchParams } from 'expo-router';
import { Library, type Filter } from '../components/Library';

const FILTERS: Filter[] = ['both', 'liked', 'saved', 'read'];

/** Saves & likes (from Profile), with what you read as a filter. `filter` picks the list to start on. */
export default function LibraryScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const start = FILTERS.find((f) => f === filter) ?? 'both';
  return <Library initialFilter={start} />;
}
