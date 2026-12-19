import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AiText } from '../../components/AiText';
import { AuthorAvatar } from '../../components/AuthorAvatar';
import { Group, Row } from '../../components/ListRows';
import { useShownArticle } from '../../lib/article';
import { useAuthor, useIntro } from '../../lib/author';
import { useLocalModel } from '../../lib/localModel';
import { openLink } from '../../lib/openLink';
import { paywallFromDomain, siteOf } from '../../lib/paywall';
import { recallStory } from '../../lib/storyCache';
import type { Story } from '../../reco/types';
import { useStore } from '../../state/store';
import { FONT, themed, useTheme, type Palette } from '../../theme';

const LINK_ICON: Record<string, 'logo-x' | 'logo-github' | 'logo-linkedin' | 'logo-youtube' | 'logo-instagram' | 'logo-facebook' | 'logo-mastodon' | 'school-outline'> = {
  X: 'logo-x',
  GitHub: 'logo-github',
  LinkedIn: 'logo-linkedin',
  YouTube: 'logo-youtube',
  Instagram: 'logo-instagram',
  Facebook: 'logo-facebook',
  Mastodon: 'logo-mastodon',
  ORCID: 'school-outline',
  'Google Scholar': 'school-outline',
};
/** The source's own words: this many lines, then "Show all". */
const BIO_LINES = 6;

/** About the author of a story, in a native half sheet. */
export default function AuthorSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const story = recallStory(id) ?? store.history[id]?.story ?? store.saved[id] ?? store.liked[id] ?? null;
  return story ? <About story={story} /> : null;
}

function About({ story }: { story: Story }) {
  const C = useTheme();
  const s = styles(C);
  const insets = useSafeAreaInsets();
  const { settings } = useStore();
  const model = useLocalModel();
  const { key, article } = useShownArticle(story.id);
  const { author, loading: looking } = useAuthor(story, key, article, 0);
  // Known paywall sites load only once the story is opened (see StoryPage).
  const unopened = !!story.url && !article && !!paywallFromDomain(story.url);
  const loading = looking && !unopened;
  const intro = useIntro(key, loading ? null : author, settings.aiSummaries && model.status === 'ready');
  const [all, setAll] = useState(false);
  const [long, setLong] = useState(false);
  const source = author?.sources[0];
  const host = source ? siteOf(source) : null;

  if (!author)
    return (
      <View style={[s.root, s.center]}>
        {loading ? (
          <ActivityIndicator color={C.dim} />
        ) : (
          <>
            <AuthorAvatar name={null} photo={null} size={72} />
            <Text style={s.name}>Author unknown</Text>
            <Text style={[s.sub, { textAlign: 'center' }]}>
              {unopened ? 'Open the story first: the app loads this site only when you ask.' : `${story.domain ?? 'This page'} does not say who wrote this in a way the app can read.`}
            </Text>
          </>
        )}
      </View>
    );

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
      <View style={s.head}>
        <AuthorAvatar name={author.name} photo={author.photo} org={author.org} size={72} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.sub}>About the author</Text>
          <Text style={s.name} accessibilityRole="header">
            {author.name}
          </Text>
          {author.role ? <Text style={s.sub}>{author.role}</Text> : null}
          {author.others.length ? (
            <Text style={s.sub} numberOfLines={3}>
              With {author.others.join(', ')}
            </Text>
          ) : null}
        </View>
      </View>

      <AiText
        label="AI introduction"
        note={`Written by AI on your phone${host ? `, from ${host}` : ''}. It can be wrong about this person: check the source.`}
        text={intro.text}
        pending={intro.pending}
        lines={3}
      />

      {author.bio ? (
        <View style={{ gap: 8 }}>
          <Text style={s.label}>{host ? `From ${host}` : 'From the source'}</Text>
          <Text style={s.bio} numberOfLines={all ? undefined : BIO_LINES} onTextLayout={(e) => !all && setLong(e.nativeEvent.lines.length >= BIO_LINES)}>
            {author.bio}
          </Text>
          {long && !all ? (
            <Text style={s.more} onPress={() => setAll(true)} accessibilityRole="button">
              Show all
            </Text>
          ) : null}
        </View>
      ) : loading ? (
        <ActivityIndicator color={C.dim} style={{ alignSelf: 'flex-start' }} />
      ) : (
        <Text style={s.sub}>No biography found{host ? ` on ${host}` : ''}.</Text>
      )}

      {source || author.links.length ? (
        <Group>
          {source ? (
            <Row icon="globe-outline" label={author.sources.length > 1 ? 'Author’s page' : 'Source'} detail={host ?? undefined} external onPress={() => openLink(source)} last={!author.links.length} />
          ) : null}
          {author.links.map((l, i) => (
            <Row key={l.url} icon={LINK_ICON[l.label] ?? 'link-outline'} label={l.label} external onPress={() => openLink(l.url)} last={i === author.links.length - 1} />
          ))}
        </Group>
      ) : null}

      <Text style={s.foot}>Found automatically on the pages above. The app never searches for a name, but the photo and details can still be wrong or out of date.</Text>
      {story.url ? (
        <Text style={s.foot}>
          Posted on Hacker News by{' '}
          <Text style={s.more} onPress={() => router.push({ pathname: '/site', params: { url: `https://news.ycombinator.com/user?id=${encodeURIComponent(story.author)}` } })}>
            {story.author}
          </Text>
          .
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.page },
    center: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
    content: { padding: 20, paddingTop: 28, gap: 20 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    name: { fontFamily: FONT, color: C.text, fontSize: 21, lineHeight: 27, fontWeight: '700' },
    sub: { fontFamily: FONT, color: C.dim, fontSize: 13.5, lineHeight: 19 },
    label: { fontFamily: FONT, color: C.dim, fontSize: 12.5, fontWeight: '700' },
    bio: { fontFamily: FONT, color: C.body, fontSize: 15, lineHeight: 23 },
    more: { fontFamily: FONT, color: C.link, fontSize: 13.5 },
    foot: { fontFamily: FONT, color: C.dim, fontSize: 12, lineHeight: 17 },
  }),
);
