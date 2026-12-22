import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { Pressable } from './Pressable';
import { useArticle } from '../lib/article';
import type { ABlock, ArticleResult } from '../lib/articleTypes';
import { paywallFromDomain, siteOf } from '../lib/paywall';
import type { Source } from '../lib/sources';
import { SourceNotice } from './SourceNotice';
import { linkParts } from '../lib/linkify';
import { openLink, openVideo } from '../lib/openLink';
import { reportStory } from '../lib/readerReport';
import { setGrip, tapsHeld } from '../lib/tapHold';
import type { FeedItem, Story } from '../reco/types';
import { useStore } from '../state/store';
import { avatarColor, compact, FONT, themed, timeAgo, useTheme, type Palette } from '../theme';
import { router } from 'expo-router';
import { ArticleBody, AutoImage, LeadImage } from './ArticleBody';
import { InlineComments } from './CommentsSheet';
import { RevealInput } from './storyScroll';
import { HtmlText } from './HtmlText';

const useStyles = () => styles(useTheme());

type IconName = ComponentProps<typeof Ionicons>['name'];

export type PageActions = {
  onUpvote: () => void;
  onSave: () => void;
  onShare: () => void;
  onOpen: () => void;
  onComments: () => void;
  onHide: () => void;
  /** Open (true) or close (false) the story full screen */
  onRead: (on: boolean) => void;
  /** Read most of the article */
  onDeepRead: () => void;
  onNext: () => void;
  onFocusTag: (featureKey: string) => void;
};

type Common = PageActions & {
  item: FeedItem;
  liked: boolean;
  saved: boolean;
};

const KIND_BADGE: Record<string, string> = { show: 'Show HN', ask: 'Ask HN', launch: 'Launch HN', job: 'Hiring' };
const NETWORK: Record<'x' | 'bluesky' | 'mastodon', { label: string; icon: IconName }> = {
  x: { label: 'X', icon: 'logo-x' },
  bluesky: { label: 'Bluesky', icon: 'cloud-outline' },
  mastodon: { label: 'Mastodon', icon: 'logo-mastodon' },
};
/** Scroll-driven animations run on the native side, except on the web (no native driver there). */

/** What the focused story hands the focus bar. */
export type FocusControls = {
  /** 0..1 through the story */
  progress: Animated.AnimatedInterpolation<number>;
  /** Scroll to this fraction of the story */
  seek: (fraction: number) => void;
};

/** iOS: pull this far past the top of the text to unfocus. */
const PULL = 24;
/** After focusing, render the rest of the article this much later (the top is already there). */
const FULL_MS = 120;
/** Unfocusing scrolls back to the top over about this long. */
export const UNFOCUS_MS = 280;
/** After the full article renders, wait this long before gliding back to where you left off. */
const RESUME_MS = 60;
const READ_SHARE = 0.6;
const LONG_PRESS_MS = 350;
/** Focused: long-press, then move the finger this far up (next story) or down (previous story). */
const FLIP_PX = 36;
/** A finger that moves this far before the long-press time is scrolling, not holding. */
const HOLD_SLOP = 10;
/** Blocks rendered on a card (and in the reader while it grows); the rest is clipped anyway. */
const CARD_BLOCKS = 10;
/** Width of the action column on the right. */
export const RAIL_W = 72;
/** Space under the action column. */
export const RAIL_BOTTOM = 16;
/** Above the tab bar; Android's focus progress bar sits on the screen's bottom edge, so clear it there. */
const PROJECT_BOTTOM = Platform.OS === 'android' ? 34 : 16;


/** Every open and close gets a haptic: firmer to open, lighter to close. */
function haptic(open: boolean) {
  Haptics.impactAsync(open ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** The picture under the title: the article's lead image, or else its first image. */
function leadOf(article: Extract<ArticleResult, { kind: 'article' }>): string | null {
  if (article.leadImage) return article.leadImage;
  const first = article.blocks.slice(0, CARD_BLOCKS).find((b): b is Extract<ABlock, { t: 'img' }> => b.t === 'img');
  return first?.src ?? null;
}

// ---------------------------------------------------------------------------
// One layout for every story, on the card and in the reader alike, so the
// eye always knows where to look: the title at the top (same place, same
// font), the source line, the first image, then the text. Social posts have
// no headline: their author and words take the title's place.

function Favicon({ domain }: { domain: string | null }) {
  const C = useTheme();
  const s = useStyles();
  const [ok, setOk] = useState(true);
  // On a small white tile: many site icons are black and vanish on the dark page.
  if (domain && ok)
    return (
      <View style={s.faviconTile}>
        <Image source={{ uri: `https://icons.duckduckgo.com/ip3/${domain}.ico` }} style={s.favicon} onError={() => setOk(false)} />
      </View>
    );
  return <Ionicons name={domain ? 'globe-outline' : 'chatbubbles-outline'} size={15} color={C.faint} />;
}

/**
 * The author's (or site's) home page, in a native half sheet.
 * HN text posts go to the poster's HN profile.
 */
function openHome(url: string) {
  router.push({ pathname: '/site', params: { url } });
}

function homeOf(story: Story): string {
  if (!story.domain) return `https://news.ycombinator.com/user?id=${encodeURIComponent(story.author)}`;
  try {
    return `https://${new URL(story.url ?? '').host}/`;
  } catch {
    return `https://${story.domain}/`;
  }
}

/** Title and source line. */
function Head({
  item,
  article,
  links,
  interactive,
  notice,
}: {
  item: FeedItem;
  article: ArticleResult | null;
  links: boolean;
  /** The story is open: the site name opens its home page (on a card, a tap there opens the story) */
  interactive: boolean;
  notice: ReactNode;
}) {
  const { story } = item;
  const s = useStyles();
  return (
    <View style={s.head}>
      <Text style={s.title}>
        {KIND_BADGE[story.kind] ? <Text style={s.kind}>{KIND_BADGE[story.kind]} · </Text> : null}
        <Linked text={story.title.replace(/^(Show|Ask|Launch|Tell) HN:\s*/i, '')} links={links} />
      </Text>
      <View style={s.metaRow}>
        <Pressable
          onPress={() => openHome(homeOf(story))}
          disabled={!interactive}
          style={s.source}
          hitSlop={6}
          accessibilityLabel={`About ${story.domain ?? story.author}`}
        >
          <Favicon domain={story.domain} />
          <Text style={s.meta} numberOfLines={1}>
            <Text style={s.metaStrong}>{story.domain ?? story.author}</Text>
            {article?.kind === 'article' ? ` · ${article.minutes} min read` : ''}
            {story.hnRank ? (
              <>
                {' · '}
                <Text style={s.rank}>#{story.hnRank} on HN</Text>
              </>
            ) : null}
          </Text>
        </Pressable>
      </View>
      {notice}
    </View>
  );
}

/** The PDF behind a story, if it has one (a PDF link, or an arXiv paper). */
function pdfOf(a: ArticleResult | null): string | null {
  if (a?.kind === 'pdf') return a.url;
  if (a?.kind === 'article' && a.pdfUrl) return a.pdfUrl;
  return null;
}

/** The PDF itself: a sheet on iOS (its web view shows PDFs); Android hands it to a PDF app or the browser. */
function openPdf(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (Platform.OS === 'ios') router.push({ pathname: '/site', params: { url } });
  else Linking.openURL(url).catch(() => {});
}

/** X's blue, for the "View on X" button. */
const X_BLUE = '#1D9BF0';

/** A post on X: in the X app when the phone has it, else x.com (which iOS also hands to the app). */
async function openOnX(url: string) {
  const id = /\/status(?:es)?\/(\d+)/.exec(url)?.[1];
  if (id) {
    try {
      await Linking.openURL(`twitter://status?id=${id}`);
      return;
    } catch {
      // No X app: fall through to the web link.
    }
  }
  await Linking.openURL(url.replace(/^https?:\/\/(www\.|mobile\.)?twitter\.com\//, 'https://x.com/')).catch(() => {});
}

/**
 * Text with its plain links made real (lib/linkify). Links open only when
 * `links` is on: on a feed card a tap opens the story instead.
 */
function Linked({ text, links }: { text: string; links: boolean }) {
  const s = useStyles();
  const parts = linkParts(text);
  if (parts.length === 1 && !parts[0].href) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) =>
        p.href ? (
          <Text key={i} style={s.inlineLink} onPress={links ? () => openLink(p.href!) : undefined}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/** The author's profile page on their network. */
function profileOf(post: Extract<ArticleResult, { kind: 'post' }>): string {
  const handle = post.handle.replace(/^@/, '');
  if (post.network === 'x') return `https://x.com/${handle}`;
  if (post.network === 'bluesky') return `https://bsky.app/profile/${handle}`;
  const [user, host] = handle.split('@');
  return `https://${host}/@${user}`;
}

/** A social post: the author where the title goes, then the words, big. */
function PostContent({
  item,
  post,
  links,
  zoomImages,
  a,
}: {
  item: FeedItem;
  post: Extract<ArticleResult, { kind: 'post' }>;
  links: boolean;
  /** The story is open: pictures open full screen */
  zoomImages: boolean;
  a: PageActions;
}) {
  const C = useTheme();
  const s = useStyles();
  const [avatarOk, setAvatarOk] = useState(true);
  const net = NETWORK[post.network];
  return (
    <>
      <View style={s.postHead}>
        {post.avatar && avatarOk ? (
          <Image source={{ uri: post.avatar }} style={s.avatar} onError={() => setAvatarOk(false)} />
        ) : (
          <View style={[s.avatar, { backgroundColor: avatarColor(post.handle) }]}>
            <Text style={s.avatarText}>{post.author.slice(0, 1).toUpperCase()}</Text>
          </View>
        )}
        <Pressable onPress={() => openHome(profileOf(post))} style={{ flex: 1 }} hitSlop={6} accessibilityLabel={`${post.author} on ${net.label}`}>
          <Text style={s.postAuthor} numberOfLines={1}>
            {post.author}
          </Text>
          <Text style={s.meta} numberOfLines={1}>
            {post.handle} · {post.time ? timeAgo(post.time) : timeAgo(item.story.time)}
            {item.story.hnRank ? (
              <>
                {' · '}
                <Text style={s.rank}>#{item.story.hnRank} on HN</Text>
              </>
            ) : null}
          </Text>
        </Pressable>
        <Ionicons name={net.icon} size={18} color={C.faint} accessibilityLabel={net.label} />
      </View>
      {post.text ? (
        <Text style={s.postText}>
          <Linked text={post.text} links={links} />
        </Text>
      ) : null}
      {post.images.slice(0, 4).map((im) => (
        <AutoImage key={im.src} uri={im.src} ratio={im.ratio} radius={10} zoomable={zoomImages} />
      ))}
      {post.quote ? (
        <View style={s.quote}>
          <Text style={s.quoteAuthor} numberOfLines={1}>
            {post.quote.author} <Text style={s.meta}>{post.quote.handle}</Text>
          </Text>
          <Text style={s.quoteText}>{post.quote.text}</Text>
        </View>
      ) : null}
      <Text style={s.meta}>
        {[post.likes != null ? `${compact(post.likes)} likes` : null, post.replies != null ? `${compact(post.replies)} replies` : null, `on ${net.label}`]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </>
  );
}

function Skeleton() {
  const s = useStyles();
  return (
    <View style={{ gap: 12, paddingTop: 6 }}>
      {[1, 0.97, 0.93, 1, 0.6].map((w, i) => (
        <View key={i} style={[s.skel, { width: `${w * 100}%` }]} />
      ))}
    </View>
  );
}

/**
 * The end of every story, on the card as well as open: its Hacker News
 * discussion (the top comments) and where to go next. On iOS 26 it sits on
 * Liquid Glass with a hint of HN orange; elsewhere, on a quiet surface.
 */
/**
 * The end of a story: where it came from, the next post, then the discussion.
 * Open (`full`), the whole comment section follows here; on a card, a short
 * preview that opens the comments sheet.
 */
function StoryFooter({
  item,
  article,
  interactive,
  onHeight,
  a,
}: {
  item: FeedItem;
  article: ArticleResult | null;
  /** The story is open: comment controls and the report link work (on a card, only links do) */
  interactive: boolean;
  /** Its height, with its top margin (the part of the page that is not the article) */
  onHeight?: (h: number) => void;
  a: PageActions;
}) {
  const { story } = item;
  const s = useStyles();
  const source =
    article?.kind === 'article'
      ? [article.byline ? `By ${article.byline}` : null, article.siteName ?? story.domain, `${article.minutes} min read`].filter(Boolean).join(' · ')
      : null;

  return (
    <View style={s.footer} onLayout={onHeight ? (e) => onHeight(e.nativeEvent.layout.height + FOOTER_MARGIN) : undefined}>
      {source ? <Text style={s.endSource}>{source}</Text> : null}
      {/* The end of the article: an orange rule with the comment count, then the comments. */}
      <View style={s.endRule} accessibilityRole="header">
        <View style={s.endLine} />
        <Text style={s.endLabel}>{story.comments ? `${compact(story.comments)} ${story.comments === 1 ? 'comment' : 'comments'}` : 'No comments yet'}</Text>
        <View style={s.endLine} />
      </View>
      <InlineComments story={story} interactive={interactive} />
      {story.url ? (
        <Text
          style={s.report}
          // Opens a pre-filled GitHub issue.
          onPress={interactive ? () => reportStory({ id: story.id, url: story.url!, title: story.title }) : undefined}
        >
          Reader view look wrong? Report it.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Everything in a story's column, the same on the card and in the reader.
 * `all`: every block (the reader once it is full screen); otherwise the top only.
 * `reader`: the open story (plays videos, links work, more comments).
 */
function Body({
  item,
  display,
  notice,
  article,
  loading,
  all,
  reader,
  onTap,
  onFooterHeight,
  a,
}: {
  item: FeedItem;
  display: FeedItem;
  notice: ReactNode;
  article: ArticleResult | null;
  loading: boolean;
  all: boolean;
  reader: boolean;
  /** A tap on the text (focused: unfocus) */
  onTap?: () => void;
  /** The end of the story (Next post, comments) changed height: it is left out of the progress bar */
  onFooterHeight?: (h: number) => void;
  a: PageActions;
}) {
  const { story } = display;
  // Paragraphs you highlighted earlier keep their marker (there is no long-press menu any more).
  const highlights = useStore().highlights[story.id]?.items;
  const marks = useMemo(() => new Map((highlights ?? []).map((h) => [h.block, h])), [highlights]);
  const C = useTheme();
  const s = useStyles();
  const winH = useWindowDimensions().height;
  const leadH = Math.round(Math.min(winH * 0.28, 260));

  // The footer goes after the last of the story: shown once everything is rendered
  // (a card shows all of a short story, so its footer too).
  const complete = all || (article?.kind === 'article' ? article.blocks.length <= CARD_BLOCKS : !loading);
  const footer = complete ? (
    <StoryFooter item={item} article={article} interactive={reader} onHeight={onFooterHeight} a={a} />
  ) : null;

  if (article?.kind === 'post')
    return (
      <>
        {notice}
        <PostContent item={display} post={article} links zoomImages={reader} a={a} />
        {footer}
      </>
    );

  let rest: ReactNode;
  if (story.text) rest = <HtmlText html={story.text} color={C.body} linkColor={C.link} quoteColor={C.faint} fontSize={17} links />;
  else if (article?.kind === 'article') {
    const lead = leadOf(article);
    rest = (
      <>
        {lead ? <LeadImage uri={lead} height={leadH} style={s.lead} zoomable={reader} /> : null}
        <ArticleBody
          blocks={all ? article.blocks : article.blocks.slice(0, CARD_BLOCKS)}
          skipImage={lead ?? undefined}
          // Links work on a card too: a tap on a link opens it; a tap on the text focuses the story.
          links
          // Pictures: on a card a tap opens the story; open, it shows the picture full screen.
          zoomImages={reader}
          marks={display === item ? marks : undefined}
        />
      </>
    );
  } else if (article?.kind === 'video')
    rest = (
      <>
        {/* Videos play in their own app (YouTube, Vimeo), never embedded: tap the picture, on a card or open. */}
        <Pressable
          onPress={() => openVideo(article.url)}
          style={s.videoWrap}
          accessibilityRole="button"
          accessibilityLabel="Watch the video"
        >
          {article.thumbnail ? <Image source={{ uri: article.thumbnail }} style={[s.lead, { aspectRatio: 16 / 9 }]} resizeMode="cover" /> : <View style={[s.lead, { aspectRatio: 16 / 9 }]} />}
          <View style={s.play}>
            <Ionicons name="play" size={30} color="#fff" />
          </View>
        </Pressable>
      </>
    );
  else if (article?.kind === 'page' || article?.kind === 'pdf')
    rest = (
      <>
        {article.kind === 'page' && article.leadImage ? (
          <LeadImage uri={article.leadImage} height={leadH} style={s.lead} zoomable={reader} />
        ) : null}
        {article.kind === 'page' && article.excerpt ? (
          <Text style={s.excerpt} numberOfLines={6}>
            {article.excerpt}
          </Text>
        ) : null}
        {article.kind === 'page' ? (
          // The reader could not show this page: an obvious button opens the original (on a card too).
          <Pressable onPress={article.paywall && story.url?.startsWith('https://') ? () => openHome(story.url!) : a.onOpen} style={({ pressed }) => [s.readOnSite, pressed && { opacity: 0.7 }]} accessibilityRole="link">
            <Ionicons name="open-outline" size={17} color={C.text} />
            <Text style={s.readOnSiteText} numberOfLines={1}>
              Read on {story.domain ?? 'the site'}
            </Text>
          </Pressable>
        ) : null}
      </>
    );
  else if (loading) rest = <Skeleton />;
  else rest = null;

  return (
    <>
      <Head item={display} article={article} links interactive={reader} notice={notice} />
      {rest}
      {footer}
    </>
  );
}

/** How long the card's bottom fade takes to clear on focus (and to come back). */
const FADE_MS = 300;

/**
 * The text fading out at the bottom of a card. On focus it clears from the top
 * down: the gradient slides down by its own height (the page clips it) while
 * it fades out. It stays mounted, and never takes a tap.
 */
function Fade({ shown }: { shown: boolean }) {
  const C = useTheme();
  const s = useStyles();
  const [h, setH] = useState(0);
  /** 0: shown, 1: cleared */
  const [cleared] = useState(() => new Animated.Value(shown ? 0 : 1));
  useEffect(() => {
    const anim = Animated.timing(cleared, { toValue: shown ? 0 : 1, duration: FADE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [shown, cleared]);
  return (
    <Animated.View
      pointerEvents="none"
      onLayout={(e) => setH(e.nativeEvent.layout.height)}
      style={[
        s.fade,
        {
          opacity: cleared.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ translateY: cleared.interpolate({ inputRange: [0, 1], outputRange: [0, h] }) }],
        },
      ]}
    >
      <LinearGradient colors={[C.page + '00', C.page + 'cc', C.page]} locations={[0, 0.6, 1]} style={s.fill} />
    </Animated.View>
  );
}

function RailButton({ icon, size = 36, label, color, onPress, a11y }: { icon: IconName; size?: number; label?: string; color?: string; onPress: () => void; a11y: string }) {
  const C = useTheme();
  const s = useStyles();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.railBtn, pressed && { transform: [{ scale: 0.86 }] }]} hitSlop={8} accessibilityLabel={a11y}>
      <Ionicons name={icon} size={size} color={color ?? C.text} style={s.railShadow} />
      {label ? <Text style={[s.railText, color ? { color } : null]}>{label}</Text> : null}
    </Pressable>
  );
}

/**
 * Actions on the right, like Instagram Reels: big outline icons, no
 * backgrounds, counts under the ones that have them. The feed draws one
 * column that stays put while stories swipe past under it.
 */
export function Rail({
  story,
  liked,
  saved,
  a,
  feed,
}: {
  story: Story;
  liked: boolean;
  saved: boolean;
  a: Pick<PageActions, 'onUpvote' | 'onComments' | 'onSave' | 'onShare'>;
  /** The feed only: one more button, below Share (see FeedButton). */
  feed?: FeedButtonProps;
}) {
  const C = useTheme();
  const s = useStyles();
  return (
    <View style={s.rail}>
      <RailButton
        icon={liked ? 'heart' : 'heart-outline'}
        size={38}
        label={compact(story.points + (liked ? 1 : 0))}
        color={liked ? C.accent : undefined}
        onPress={a.onUpvote}
        a11y={liked ? 'Remove upvote' : 'Upvote'}
      />
      <RailButton icon="chatbubble-outline" label={compact(story.comments)} onPress={a.onComments} a11y="Comments" />
      <RailButton icon={saved ? 'bookmark' : 'bookmark-outline'} color={saved ? C.accent : undefined} onPress={a.onSave} a11y={saved ? 'Remove from saved' : 'Save'} />
      <RailButton icon="paper-plane-outline" onPress={a.onShare} a11y="Share" />
      {feed ? <FeedButton {...feed} /> : null}
    </View>
  );
}

type FeedButtonProps = {
  /** A story is focused: the button goes to the next post. Otherwise it refreshes the feed. */
  focused: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onNext: () => void;
};

const SWAP_MS = 280;
/** Space above the end of a story (its footer). */
const FOOTER_MARGIN = 8;

/**
 * One button below Share. Browsing: a double arrow up (all the way back to the
 * top of the feed, with new stories). A story focused: it turns into one arrow
 * down (the next post).
 */
function FeedButton({ focused, refreshing, onRefresh, onNext }: FeedButtonProps) {
  const C = useTheme();
  const s = useStyles();
  const [t] = useState(() => new Animated.Value(focused ? 1 : 0));
  useEffect(() => {
    const anim = Animated.timing(t, { toValue: focused ? 1 : 0, duration: SWAP_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [focused, t]);
  if (refreshing && !focused) return <ActivityIndicator color={C.text} style={s.feedBtn} accessibilityLabel="Refreshing" />;
  return (
    <Pressable
      onPress={focused ? onNext : onRefresh}
      hitSlop={8}
      style={({ pressed }) => [s.feedBtn, pressed && { transform: [{ scale: 0.86 }] }]}
      accessibilityLabel={focused ? 'Next post' : 'Back to the top, with new stories'}
    >
      {/* Browsing: a double arrow up (all the way to the top). Focused: it turns into one arrow down. */}
      <Animated.View style={{ transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
        <Animated.View style={{ opacity: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 0] }) }}>
          <MaterialCommunityIcons name="chevron-double-up" size={40} color={C.text} style={s.railShadow} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', opacity: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0, 1] }) }]}>
          <Ionicons name="arrow-up" size={36} color={C.text} style={s.railShadow} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------

/**
 * One story. In the feed it is a card showing the top of the story; tap it to
 * focus it, and the same view starts scrolling: nothing is swapped or
 * re-mounted, so it is instant and images never reload. While unfocused it
 * fades out at the bottom; focused, it does not. Unfocus (tap, or swipe down
 * from the top) scrolls it back to the top. Focus it again and it glides back
 * to where you left off (`resumeY`).
 *
 * While focused the whole article renders, a moment after the tap (the top is
 * already there), and the page reports its progress for the progress bar.
 */
function StoryViewImpl({
  item,
  height,
  load = true,
  focused,
  resumeY = 0,
  onOffset,
  onFocusControls,
  tapToClose = true,
  rail = false,
  liked,
  saved,
  bottomSpace = 0,
  onFlip,
  ...a
}: Common & {
  /** Fixed height (a card in the feed); omit to fill the parent */
  height?: number;
  /** Start loading the article */
  load?: boolean;
  focused: boolean;
  /** Where you left off last time; scrolled to shortly after focusing */
  resumeY?: number;
  /** Reports the scroll position, to keep it when the story closes */
  onOffset?: (y: number) => void;
  /** While focused: hands out the progress (0..1, driven natively by the scroll) and a way to scrub (null when unfocused) */
  onFocusControls?: (c: FocusControls | null) => void;
  /** A tap on the focused story closes it (the feed); off on its own screen */
  tapToClose?: boolean;
  /** Draw the actions here (a story on its own screen; the feed draws its own) */
  rail?: boolean;
  /** Extra room at the very end (a home indicator, say) */
  bottomSpace?: number;
  /**
   * Focused: long-press, then swipe up (1) or down (-1) to move to the next or
   * previous story. Returns false when there is no story that way.
   */
  onFlip?: (dir: 1 | -1) => boolean;
}) {
  const { story } = item;
  const s = useStyles();
  const [choice, setChoice] = useState<{ id: string; source: Source } | null>(null);
  const selected = choice?.id === story.id ? choice.source : null;
  const url = selected?.url ?? story.url;
  const known = url ? paywallFromDomain(url) : null;
  const key = selected ? 'source:' + selected.url : story.id;
  const result = useArticle(key, url, load && (!known || focused || !!selected));
  const { loading } = result;
  const article: ArticleResult | null = result.article ?? (url && (known || (selected && result.error)) && !loading
    ? { kind: 'page', reason: 'open-site', url, excerpt: null, frameable: false, leadImage: null } : null);
  const wall = ((article?.kind === 'article' || article?.kind === 'page') && article.paywall) || known || null;
  const display = selected ? {
    ...item,
    story: {
      ...story, url, domain: siteOf(selected.url), text: null, hnRank: undefined,
      title: (article?.kind === 'article' && article.title) || selected.title,
    },
  } : item;
  const scroll = useRef<ScrollViewInstance>(null);
  const lastY = useRef(0);
  const dragFromTop = useRef(false);
  /**
   * Viewport and content heights, so the progress bar knows the range before the
   * first scroll. `footer` and `spacer` (the end of the story: Next post and the
   * comments, then room below) are not part of the article, so not of its progress.
   */
  const size = useRef({ view: 0, content: 0, footer: 0, spacer: 0 });
  const [full, setFull] = useState(focused);
  // Progress for the progress bar: the scroll position over the scroll range, on the
  // native side (no JavaScript per frame, so it never jitters).
  const [scrollY] = useState(() => new Animated.Value(0));
  const [maxY] = useState(() => new Animated.Value(1));
  const [progress] = useState(() => Animated.divide(scrollY, maxY).interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }));
  /** How far the article itself scrolls: until its end (the footer's top) reaches the bottom of the screen. */
  const articleRange = () => Math.max(0, size.current.content - size.current.footer - size.current.spacer - size.current.view);
  const measure = () => maxY.setValue(Math.max(1, articleRange()));
  /** The latest JavaScript scroll handler (the native event below calls it too). */
  const onScrollJs = useRef<(e: NativeSyntheticEvent<NativeScrollEvent>) => void>(() => {});
  // The handler is read only when a scroll event arrives, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [onScrollEvent] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
      listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => onScrollJs.current(e),
    }),
  );

  // Focused: render the whole article a moment after the tap. Unfocused: drop
  // back to the top part once it has scrolled up (cards stay light).
  useEffect(() => {
    if (focused === full) return;
    const t = setTimeout(
      () => {
        // Make sure the card ends exactly at the top, however the glide went.
        if (!focused) {
          scroll.current?.scrollTo({ y: 0, animated: false });
          // The room below the story goes away with the full view.
          size.current.spacer = 0;
        }
        setFull(focused);
      },
      focused ? FULL_MS : UNFOCUS_MS + 60,
    );
    return () => clearTimeout(t);
  }, [focused, full]);

  // Then glide back to where you left off (unless you already scrolled).
  useEffect(() => {
    if (!focused || !full || resumeY <= 0) return;
    const t = setTimeout(() => {
      if (lastY.current < 8) scroll.current?.scrollTo({ y: resumeY, animated: true });
    }, RESUME_MS);
    return () => clearTimeout(t);
  }, [focused, full, resumeY]);

  // The focus bar shows this story's progress and scrubs through it.
  useEffect(() => {
    if (!focused || !onFocusControls) return;
    onFocusControls({
      progress,
      seek: (f) => scroll.current?.scrollTo({ y: f * articleRange(), animated: false }),
    });
    return () => onFocusControls(null);
  }, [focused, onFocusControls, progress]);

  // Unfocused: back to the top, which is what a card shows.
  useEffect(() => {
    if (!focused && lastY.current > 0) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [focused]);

  /** Where the finger is now (page y), and where it was when a long-press took hold (null: no hold). */
  const touchY = useRef(0);
  const hold = useRef<number | null>(null);
  /** A finger down on the open story, waiting to become a hold: where it went down, and the timer. */
  const pending = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** A long-press holds the story: its text stops scrolling until the finger lifts. */
  const [held, setHeld] = useState(false);

  const tap = () => {
    // The tap that closed the share sheet (see tapHold).
    if (tapsHeld()) return;
    if (focused) {
      if (!tapToClose) return;
      haptic(false);
      a.onRead(false);
      return;
    }
    // Every story focuses, readable or not; the original opens only from its own button (Read on site).
    haptic(true);
    a.onRead(true);
  };

  const cancelPending = () => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
  };
  /**
   * Focused (in the feed): a long-press anywhere on the story, on text, a picture,
   * a link or a button alike, holds it, ready to swipe to the next or previous
   * one. A timer on this view, not a Pressable's long-press: whatever is under
   * the finger takes the touch, but this view still sees it.
   */
  const onTouchStart = (e: GestureResponderEvent) => {
    const { pageX, pageY, touches } = e.nativeEvent;
    touchY.current = pageY;
    cancelPending();
    if (!focused || !onFlip || touches.length > 1 || hold.current !== null) return;
    pending.current = {
      x: pageX,
      y: pageY,
      timer: setTimeout(() => {
        pending.current = null;
        if (tapsHeld()) return;
        hold.current = touchY.current;
        setGrip(true);
        setHeld(true);
        haptic(true);
      }, LONG_PRESS_MS),
    };
  };
  const onTouchMove = (e: GestureResponderEvent) => {
    touchY.current = e.nativeEvent.pageY;
    const p = pending.current;
    if (p && Math.hypot(e.nativeEvent.pageX - p.x, e.nativeEvent.pageY - p.y) > HOLD_SLOP) cancelPending();
    if (hold.current === null) return;
    const dy = touchY.current - hold.current;
    if (Math.abs(dy) < FLIP_PX) return;
    // One move per hold.
    hold.current = null;
    if (onFlip?.(dy < 0 ? 1 : -1)) haptic(false);
  };
  const release = () => {
    cancelPending();
    hold.current = null;
    setGrip(false);
    if (held) setHeld(false);
  };
  // Never leave a timer behind.
  useEffect(() => () => cancelPending(), []);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    lastY.current = contentOffset.y;
    if (!focused) return;
    onOffset?.(contentOffset.y);
    if ((contentOffset.y + layoutMeasurement.height) / contentSize.height >= READ_SHARE && contentSize.height > layoutMeasurement.height * 1.3) a.onDeepRead();
  };
  useEffect(() => {
    onScrollJs.current = onScroll;
  });
  const onDragStart = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    dragFromTop.current = e.nativeEvent.contentOffset.y <= 1;
  };
  // A swipe down that starts at the top unfocuses: iOS bounces past the top
  // (y < 0); Android cannot scroll above 0, so ending there means "down".
  const onDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    if (focused && tapToClose && dragFromTop.current && (Platform.OS === 'ios' ? y < -PULL : y <= 0)) {
      haptic(false);
      a.onRead(false);
    }
  };

  /** Scroll a text box (a reply in the comments) to just above the keyboard, once the keyboard is up. */
  const revealInput = (input: unknown) => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      sub.remove();
      (scroll.current as unknown as { scrollResponderScrollNativeHandleToKeyboard?: (n: unknown, offset: number, noNegative: boolean) => void } | null)?.scrollResponderScrollNativeHandleToKeyboard?.(
        input,
        24,
        true,
      );
    });
    setTimeout(() => sub.remove(), 1500);
  };

  return (
    <View
      style={[s.page, height ? { height } : s.fill]}
      // Touch events reach this view whoever handles the touch: they follow the finger for the long-press swipe.
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={release}
      onTouchCancel={release}
    >
      <Animated.ScrollView
        ref={scroll}
        // A reply box in the comments: the keyboard pushes the content up instead of covering it.
        automaticallyAdjustKeyboardInsets
        style={s.fill}
        // Still scrollable while it glides back to the top after unfocusing. Held (long-press): still.
        scrollEnabled={(focused || full) && !held}
        onScroll={onScrollEvent}
        onScrollBeginDrag={onDragStart}
        onScrollEndDrag={onDragEnd}
        onLayout={(e) => {
          size.current.view = e.nativeEvent.layout.height;
          measure();
        }}
        onContentSizeChange={(_w, h) => {
          size.current.content = h;
          measure();
        }}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={tap}
          // Focusing and unfocusing give their own, stronger haptic.
          haptic={false}
          // Unfocused: long-press opens it too. Focused: long-press never unfocuses (in the feed it holds
          // the story, for a swipe to the next or previous one: see onTouchStart).
          onLongPress={focused ? () => {} : tap}
          delayLongPress={LONG_PRESS_MS}
          style={s.content}
          accessibilityLabel={focused ? undefined : 'Read the story'}
          accessible={!focused}
        >
          <RevealInput.Provider value={revealInput}>
            <Body
              item={item}
              display={display}
              notice={story.url && (wall || selected) ? (
                <SourceNotice story={story} selected={selected} wall={wall} active={load} choose={(source) => {
                  setChoice(source ? { id: story.id, source } : null);
                  scroll.current?.scrollTo({ y: 0, animated: false });
                  onOffset?.(0);
                  if (!focused) a.onRead(true);
                }} />
              ) : null}
              article={article}
              loading={loading}
              all={full}
              reader={focused}
              onTap={tap}
              onFooterHeight={(h) => {
                size.current.footer = h;
                measure();
              }}
              a={selected ? { ...a, onOpen: () => openLink(selected.url) } : a}
            />
          </RevealInput.Provider>
        </Pressable>
        {/* Room to scroll the end clear of the actions. */}
        {full ? (
          <View
            style={{ height: 200 + bottomSpace }}
            onLayout={(e) => {
              size.current.spacer = e.nativeEvent.layout.height;
              measure();
            }}
          />
        ) : null}
      </Animated.ScrollView>
      <Fade shown={!focused} />
      {story.kind === 'show' && story.url ? (
        // Show HN: the project itself is the point. It floats at the bottom,
        // just above the tab bar, and opens in the in-app browser.
        <View style={[s.projectFloat, { bottom: PROJECT_BOTTOM + bottomSpace }]} pointerEvents="box-none">
          <Pressable onPress={a.onOpen} style={({ pressed }) => [s.project, pressed && { opacity: 0.8 }]} accessibilityLabel="Open the project">
            <Ionicons name="rocket" size={22} color="#fff" />
            <Text style={s.projectText}>Open project</Text>
          </Pressable>
        </View>
      ) : article?.kind === 'post' && article.network === 'x' ? (
        // A post on X: the same floating button, in X's blue, into the X app.
        <View style={[s.projectFloat, { bottom: PROJECT_BOTTOM + bottomSpace }]} pointerEvents="box-none">
          <Pressable
            onPress={() => openOnX(article.url)}
            style={({ pressed }) => [s.project, { backgroundColor: X_BLUE }, pressed && { opacity: 0.8 }]}
            accessibilityLabel="View on X"
          >
            <Ionicons name="logo-x" size={20} color="#fff" />
            <Text style={s.projectText}>View on X</Text>
          </Pressable>
        </View>
      ) : article?.kind === 'video' ? (
        // A video: the same floating button, in the service's color, into its app.
        <View style={[s.projectFloat, { bottom: PROJECT_BOTTOM + bottomSpace }]} pointerEvents="box-none">
          <Pressable
            onPress={() => openVideo(article.url)}
            style={({ pressed }) => [s.project, { backgroundColor: /vimeo/i.test(article.url) ? '#1AB7EA' : '#FF0033' }, pressed && { opacity: 0.8 }]}
            accessibilityLabel="Watch the video"
          >
            <Ionicons name={/vimeo/i.test(article.url) ? 'logo-vimeo' : 'logo-youtube'} size={21} color="#fff" />
            <Text style={s.projectText}>{/vimeo/i.test(article.url) ? 'Watch on Vimeo' : 'Watch on YouTube'}</Text>
          </Pressable>
        </View>
      ) : pdfOf(article) ? (
        // A PDF (or an arXiv paper): the reader shows its text; this shows the PDF itself, in a sheet.
        <View style={[s.projectFloat, { bottom: PROJECT_BOTTOM + bottomSpace }]} pointerEvents="box-none">
          <Pressable onPress={() => openPdf(pdfOf(article)!)} style={({ pressed }) => [s.project, pressed && { opacity: 0.8 }]} accessibilityLabel="View the PDF">
            <Ionicons name="document-text" size={21} color="#fff" />
            <Text style={s.projectText}>View PDF</Text>
          </Pressable>
        </View>
      ) : null}
      {rail ? (
        <View style={[s.railFloat, { bottom: RAIL_BOTTOM + bottomSpace }]} pointerEvents="box-none">
          <Rail story={story} liked={liked} saved={saved} a={a} />
        </View>
      ) : null}
    </View>
  );
}

export const StoryView = memo(StoryViewImpl);


const styles = themed((C: Palette) =>
  StyleSheet.create({
    page: { width: '100%', backgroundColor: C.page, overflow: 'hidden' },
    /** The story column: the same on the card and in the reader. */
    content: { paddingTop: 14, paddingHorizontal: 20, gap: 18 },
    fill: { flex: 1 },
    fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '28%' },
    head: { gap: 10 },
    title: { color: C.text, fontFamily: FONT, fontWeight: '700', fontSize: 23, lineHeight: 30, letterSpacing: -0.3 },
    kind: { color: C.accent },
    projectFloat: { position: 'absolute', left: 16, right: RAIL_W + 4, alignItems: 'flex-start' },
    project: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: C.accent,
      borderRadius: 999,
      paddingHorizontal: 22,
      paddingVertical: 14,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
      elevation: 4,
    },
    projectText: { fontFamily: FONT, color: '#fff', fontSize: 17, fontWeight: '700' },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    source: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
    faviconTile: { width: 18, height: 18, borderRadius: 4, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
    favicon: { width: 14, height: 14, borderRadius: 2 },
    meta: { fontFamily: FONT, color: C.faint, fontSize: 12.5, flexShrink: 1 },
    metaStrong: { color: C.dim, fontWeight: '600' },
    /** Where it sits on the real HN front page: the one colored bit of the line. */
    rank: { color: C.accent },
    postHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.well, alignItems: 'center', justifyContent: 'center' },
    avatarText: { fontFamily: FONT, color: '#fff', fontSize: 18, fontWeight: '800' },
    postAuthor: { fontFamily: FONT, color: C.text, fontSize: 15.5, fontWeight: '700' },
    postText: { fontFamily: FONT, color: C.text, fontSize: 20, lineHeight: 30 },
    inlineLink: { color: C.accent, textDecorationLine: 'underline' },
    quote: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, borderRadius: 12, padding: 12, gap: 6 },
    quoteAuthor: { fontFamily: FONT, color: C.text, fontSize: 14, fontWeight: '700' },
    quoteText: { fontFamily: FONT, color: C.body, fontSize: 15.5, lineHeight: 23 },
    railFloat: { position: 'absolute', right: 0, width: RAIL_W, alignItems: 'center' },
    rail: { alignItems: 'center', gap: 22 },
    // Sized like the other rail buttons (36 pt icons, same column width).
    feedBtn: { minWidth: 56, height: 36, alignItems: 'center', justifyContent: 'center' },
    railBtn: { alignItems: 'center', minWidth: 56 },
    // A soft halo in the page color keeps icons readable where text runs under them.
    railShadow: { textShadowColor: C.page, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } },
    railText: { fontFamily: FONT, color: C.text, fontSize: 13.5, fontWeight: '700', marginTop: 3, textShadowColor: C.page, textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
    lead: { width: '100%', borderRadius: 8, backgroundColor: C.well },
    // Clear of the action column, which floats over the bottom right.
    footer: { gap: 10, marginTop: FOOTER_MARGIN },
    endSource: { fontFamily: FONT, color: C.faint, fontSize: 13 },
    // "End of Post": an orange rule with the words in the middle.
    // Equal room above and below: 28 pt each side (with the footer's 10 pt gap).
    endRule: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18 },
    endLine: { flex: 1, height: StyleSheet.hairlineWidth * 2, backgroundColor: C.accent },
    endLabel: { fontFamily: FONT, color: C.accent, fontSize: 12.5, letterSpacing: 0.6, textTransform: 'uppercase' },
    preview: { gap: 10 },
    readOnSite: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'flex-start', paddingVertical: 11, paddingHorizontal: 18, borderRadius: 999, backgroundColor: C.surface2, marginTop: 4 },
    readOnSiteText: { fontFamily: FONT, color: C.text, fontSize: 15 },
    discComment: { gap: 3, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: C.accent + '66' },
    // Full-width buttons, stacked.
    endBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 11, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.surface2 },
    endBtnText: { fontFamily: FONT, color: C.text, fontSize: 14.5, fontWeight: '700' },
    report: { fontFamily: FONT, color: C.faint, fontSize: 12.5, textDecorationLine: 'underline', alignSelf: 'flex-start', paddingVertical: 4 },
    videoWrap: { justifyContent: 'center', alignItems: 'center' },
    play: { position: 'absolute', width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
    excerpt: { fontFamily: FONT, color: C.body, fontSize: 17, lineHeight: 29 },
    commentHead: { fontFamily: FONT, color: C.faint, fontSize: 12.5, fontWeight: '700' },
    commentText: { fontFamily: FONT, color: C.dim, fontSize: 15, lineHeight: 22 },
    skel: { height: 15, borderRadius: 4, backgroundColor: C.well },
  }),
);
