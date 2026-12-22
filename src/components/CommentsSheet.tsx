import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, FlatList, Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Pressable, tapFeedback } from './Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Comment } from '../lib/hn';
import { hn } from '../lib/hnClient';
import { htmlToPlain } from '../lib/html';
import { withoutHidden } from '../lib/moderation';
import { rememberStory } from '../lib/storyCache';
import type { Story } from '../reco/types';
import { useStore } from '../state/store';
import { useModeration } from '../state/useModeration';
import { useThread } from '../state/useThread';
import { compact, DARK as C, FONT, themed, timeAgo, useTheme } from '../theme';
import { HtmlText } from './HtmlText';
import { toast } from './Toast';

/** Comment colors, from the app palette (dark or light). */
type Palette = {
  bg: string;
  text: string;
  dim: string;
  line: string;
  link: string;
  quote: string;
  composerBg: string;
  inputBg: string;
  badgeBg: string;
  voteIdle: string;
  sendIdle: string;
};
const paletteFor = themed(
  (c): Palette => ({
    bg: c.page,
    text: c.body,
    dim: c.faint,
    line: c.border,
    link: c.link,
    quote: c.dim,
    composerBg: c.page,
    inputBg: c.surface2,
    badgeBg: c.surface2,
    voteIdle: c.faint,
    sendIdle: c.border,
  }),
);


/** Put comments you just posted into the tree (HN's search index lags a minute). */
function withLocal(list: Comment[], posted: { parent: string; c: Comment }[], storyId: string): Comment[] {
  let out = list;
  for (const { parent, c } of posted) {
    if (parent === storyId) {
      out = [c, ...out];
      continue;
    }
    const insert = (nodes: Comment[]): [Comment[], boolean] => {
      let hit = false;
      const next = nodes.map((n) => {
        if (hit) return n;
        if (n.id === parent) {
          hit = true;
          return { ...n, children: [...n.children, c], descendants: n.descendants + 1 };
        }
        const [kids, found] = insert(n.children);
        if (!found) return n;
        hit = true;
        return { ...n, children: kids, descendants: n.descendants + 1 };
      });
      return [next, hit];
    };
    out = insert(out)[0];
  }
  return out;
}

type Ctx = {
  op: string;
  /** The story these comments are on (for "Continue this thread") */
  storyId: string;
  /** Buttons work (Reply, upvote, View replies). Off on a feed card: a tap there opens the story; only links work. */
  interactive: boolean;
  p: Palette;
  voted: ReadonlySet<string>;
  local: ReadonlySet<string>;
  onVote: (c: Comment) => void;
  onReply: (c: Comment) => void;
  /** Report the comment, or block its author */
  onMenu: (c: Comment) => void;
  /** Your HN name: your own comments have no such menu */
  me: string | null;
  onEngage: () => void;
};
const CommentCtx = createContext<Ctx | null>(null);

function CommentBody({ c, replyTo, small }: { c: Comment; replyTo: string | null; small?: boolean }) {
  const ctx = useContext(CommentCtx)!;
  const { p } = ctx;
  const voted = ctx.voted.has(c.id);
  return (
    <View style={s.row}>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={s.authorRow}>
          <Text style={[s.author, { color: p.dim }]}>{c.hidden ? 'Hidden' : (c.author ?? '[deleted]')}</Text>
          {c.author === ctx.op ? <Text style={[s.opBadge, { backgroundColor: p.badgeBg }]}>Author</Text> : null}
          {replyTo ? (
            <>
              <Ionicons name="caret-forward" size={10} color={p.dim} />
              <Text style={[s.author, { color: p.dim }]}>{replyTo}</Text>
            </>
          ) : null}
        </View>
        {c.html ? (
          <HtmlText html={c.html} color={p.text} linkColor={p.link} quoteColor={p.quote} fontSize={small ? 14 : 14.5} />
        ) : (
          <Text style={[s.metaText, { color: p.dim, fontStyle: 'italic' }]}>{c.hidden ? 'You blocked this user or reported this comment.' : '[deleted]'}</Text>
        )}
        <View style={s.metaRow}>
          <Text style={[s.metaText, { color: p.dim }]}>{ctx.local.has(c.id) ? 'just now' : timeAgo(c.time)}</Text>
          {c.html ? (
            <Text
              style={[s.metaAction, { color: p.dim }]}
              onPress={
                ctx.interactive
                  ? () => {
                      tapFeedback();
                      ctx.onReply(c);
                    }
                  : undefined
              }
            >
              Reply
            </Text>
          ) : null}
          {c.html && !ctx.local.has(c.id) && c.author !== ctx.me ? (
            <Pressable onPress={() => ctx.onMenu(c)} disabled={!ctx.interactive} hitSlop={10} accessibilityRole="button" accessibilityLabel="Report comment or block user">
              <Ionicons name="ellipsis-horizontal" size={15} color={p.dim} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {c.html && !ctx.local.has(c.id) ? (
        <Pressable onPress={() => ctx.onVote(c)} disabled={!ctx.interactive} hitSlop={10} style={s.vote} accessibilityLabel={voted ? 'Unvote comment' : 'Upvote comment'}>
          <Ionicons name={voted ? 'caret-up' : 'caret-up-outline'} size={20} color={voted ? C.accent : p.voteIdle} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Small discussions start with every thread open: folding only helps when there
 * is much more to show below. Above this many comments (replies included), threads
 * start folded behind "View N replies".
 */
const OPEN_ALL_UP_TO = 20;
const openAll = (top: readonly Comment[]) => top.reduce((n, c) => n + 1 + c.descendants, 0) <= OPEN_ALL_UP_TO;

/** Replies shown nested this deep; deeper ones open in their own screen ("Continue this thread"). */
const MAX_DEPTH = 5;

const hasLocal = (c: Comment, local: ReadonlySet<string>): boolean => local.has(c.id) || c.children.some((k) => hasLocal(k, local));

/** A comment and its replies, nested: each level indented behind a thread line. */
function CommentNode({ c, depth }: { c: Comment; depth: number }) {
  const ctx = useContext(CommentCtx)!;
  const { p } = ctx;
  const deeper = c.children.length > 0 && depth + 1 >= MAX_DEPTH;
  return (
    <View style={s.node}>
      <CommentBody c={c} replyTo={null} small />
      {deeper ? (
        <Text
          style={[s.continue, { color: C.accent }]}
          onPress={
            ctx.interactive
              ? () => {
                  tapFeedback();
                  router.push({ pathname: '/thread/[id]', params: { id: c.id, story: ctx.storyId } });
                }
              : undefined
          }
        >
          Continue this thread ({compact(c.descendants)} more) →
        </Text>
      ) : c.children.length ? (
        <View style={[s.replies, { borderLeftColor: p.line }]}>
          {c.children.map((k) => (
            <CommentNode key={k.id} c={k} depth={depth + 1} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A top-level comment. Its replies stay folded until you ask (unless `open`: a
 * small discussion, see OPEN_ALL_UP_TO); then they show as a nested tree (a few
 * at first, more on request).
 */
const TopComment = memo(function TopComment({ c, inset = 16, open = false }: { c: Comment; inset?: number; open?: boolean }) {
  const ctx = useContext(CommentCtx)!;
  const { p } = ctx;
  const kids = c.children;
  const [shown, setShown] = useState(open ? kids.length : 0);
  // Always show replies you just posted.
  const visible = kids.some((k) => hasLocal(k, ctx.local)) ? kids.length : shown;
  return (
    <View style={{ paddingHorizontal: inset, paddingVertical: 10 }}>
      <CommentBody c={c} replyTo={null} />
      {visible > 0 ? (
        <View style={[s.replies, { borderLeftColor: p.line }]}>
          {kids.slice(0, visible).map((k) => (
            <CommentNode key={k.id} c={k} depth={1} />
          ))}
        </View>
      ) : null}
      {kids.length > 0 ? (
        <View style={s.moreRow}>
          <View style={[s.moreLine, { backgroundColor: p.dim }]} />
          {visible < kids.length ? (
            <Text
              style={[s.more, { color: p.dim }]}
              onPress={
                ctx.interactive
                  ? () => {
                      tapFeedback();
                      ctx.onEngage();
                      setShown(visible + (visible === 0 ? 3 : 10));
                    }
                  : undefined
              }
            >
              {visible === 0
                ? `View ${compact(c.descendants)} ${c.descendants === 1 ? 'reply' : 'replies'}`
                : `View ${kids.length - visible} more ${kids.length - visible === 1 ? 'reply' : 'replies'}`}{' '}
              <Ionicons name="chevron-down" size={12} />
            </Text>
          ) : null}
          {visible > 0 ? (
            <Text
              style={[s.more, { color: p.dim }]}
              onPress={
                ctx.interactive
                  ? () => {
                      tapFeedback();
                      setShown(0);
                    }
                  : undefined
              }
            >
              Hide <Ionicons name="chevron-up" size={12} />
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

/** Your HN upvotes on a story's comments: which ones, and voting (optimistic). */
function useCommentVotes(story: Story | null, onEngage: () => void, onNeedLogin: () => void) {
  const { account } = useStore();
  const [votes, setVotes] = useState<{ id: string | null; set: ReadonlySet<string> }>({ id: null, set: new Set() });
  const voted = votes.id === story?.id ? votes.set : EMPTY;

  // Which comments you already upvoted on HN.
  useEffect(() => {
    if (!story || !account) return;
    let live = true;
    hn.state(account, story.id)
      .then((st) => live && setVotes({ id: story.id, set: new Set(st.voted) }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [story, account]);

  const vote = (c: Comment) => {
    onEngage();
    if (!account || !story) {
      toast('Log in to Hacker News to upvote comments.', { label: 'Log in', onPress: onNeedLogin });
      return;
    }
    const up = !voted.has(c.id);
    const flip = (on: boolean) =>
      setVotes((v) => {
        const n = new Set(v.id === story.id ? v.set : []);
        if (on) n.add(c.id);
        else n.delete(c.id);
        return { id: story.id, set: n };
      });
    flip(up);
    hn.vote(account, story.id, c.id, up).catch((e: Error) => {
      flip(!up);
      toast(`Could not ${up ? 'upvote' : 'unvote'}: ${e.message}`);
    });
  };
  return { voted, vote };
}

const EMPTY: ReadonlySet<string> = new Set();

/** A comment anywhere in the tree, by id. */
function findComment(nodes: Comment[], id: string): Comment | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findComment(n.children, id);
    if (hit) return hit;
  }
  return null;
}

/**
 * How much of the native sheet the keyboard covers. The sheet always reaches the
 * bottom of the screen, so this is the keyboard's height. Android too: with
 * edge-to-edge (Android 15+) the window no longer resizes for the keyboard, so
 * the box at the bottom of the sheet stayed under it.
 */
function useSheetKeyboard(enabled: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      if (ios) Keyboard.scheduleLayoutAnimation(e);
      // Android reports the keyboard without the navigation bar under it: measure from its top edge.
      setHeight(ios ? e.endCoordinates.height : Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      if (ios) Keyboard.scheduleLayoutAnimation(e);
      setHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return height;
}

type ViewProps = {
  /** null = nothing to show */
  story: Story | null;
  /** sheet: our own bottom sheet. native: inside a native sheet screen. panel: beside the story (wide screens). */
  variant: 'sheet' | 'native' | 'panel';
  /** Sheet only: close button and swipe-down handle */
  onClose?: () => void;
  /** Called the first time you interact with this story's comments */
  onEngage?: () => void;
  /** Reports the list's scroll position (the sheet closes on a swipe down only at the top) */
  onScrollY?: (y: number) => void;
  /** Open with the reply box set to this comment (a Reply tapped in the story's own comments) */
  replyId?: string;
  /** Open with the comment box ready, keyboard up ("Add a comment…" tapped in the story's own comments) */
  compose?: boolean;
};

/** The comment list, sorting, voting, and the reply box. Used by the sheet and the desktop panel. */
export function CommentsView({ story, variant, onClose, onEngage, onScrollY, replyId, compose }: ViewProps) {
  const p = paletteFor(useTheme());
  const store = useStore();
  const account = store.account;
  const [shown, setShown] = useState<Story | null>(story);
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const [posted, setPosted] = useState<{ parent: string; c: Comment }[]>([]);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  // A new story starts fresh. (The sheet keeps the last story while it animates out.)
  if (story && story !== shown) {
    setShown(story);
    setSort('top');
    setPosted([]);
    setReplyTo(null);
    setText('');
  }
  const { thread, error, retry } = useThread(shown?.id ?? null, !!story);
  const insets = useSafeAreaInsets();
  const keyboard = useSheetKeyboard(variant === 'native');
  const list = useRef<FlatList<Comment>>(null);
  const engaged = useRef<string | null>(null);

  const engage = () => {
    if (!shown || engaged.current === shown.id) return;
    engaged.current = shown.id;
    onEngage?.();
  };

  // Back to the top when the panel switches stories.
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    onScrollY?.(0);
  }, [shown?.id, onScrollY]);

  // A Reply tapped in the story's own comments: start with that comment's reply box.
  const [replied, setReplied] = useState<string | null>(null);
  if (replyId && thread && replied !== replyId) {
    setReplied(replyId);
    const c = findComment(thread.comments, replyId);
    if (c) setReplyTo(c);
  }

  const comments = useMemo(() => {
    if (!thread || !shown) return [];
    const visible = withoutHidden(thread.comments, store.settings);
    const sorted = sort === 'top' ? visible : [...visible].sort((a, b) => b.time - a.time);
    return withLocal(sorted, posted, shown.id);
  }, [thread, sort, posted, shown, store.settings]);
  const few = openAll(comments);

  const goLogin = () => {
    onClose?.();
    router.push('/login');
  };
  const { menu } = useModeration();
  const { voted, vote } = useCommentVotes(shown, engage, goLogin);

  const ctx = useMemo<Ctx>(
    () => ({
      op: shown?.author ?? '',
      storyId: shown?.id ?? '',
      interactive: true,
      p,
      voted,
      local: new Set(posted.map((x) => x.c.id)),
      onEngage: engage,
      onReply: (c) => {
        engage();
        setReplyTo(c);
      },
      onVote: vote,
      onMenu: (c) => menu(c, 'comment'),
      me: account?.user ?? null,
    }),
    // engage, vote and menu only use refs and the values listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, voted, posted, p, account, store.settings],
  );

  const send = async () => {
    if (!account || !shown || !text.trim() || sending) return;
    engage();
    const parent = replyTo?.id ?? shown.id;
    setSending(true);
    try {
      await hn.comment(account, shown.id, parent, text.trim());
      const escaped = text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split(/\n{2,}/).join('<p>');
      const c: Comment = { id: `local-${Date.now()}`, author: account.user, time: Date.now() / 1000, html: escaped, children: [], descendants: 0 };
      setPosted((x) => [...x, { parent, c }]);
      setText('');
      setReplyTo(null);
      toast(replyTo ? `Replied to ${replyTo.author}.` : 'Comment posted to Hacker News.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const total = (thread?.total ?? shown?.comments ?? 0) + posted.length;
  const sortRow = (
    <View style={s.sortRow}>
      {(['top', 'new'] as const).map((k) => (
        <Text
          key={k}
          onPress={() => {
            tapFeedback();
            engage();
            setSort(k);
          }}
          style={[s.sort, { color: sort === k ? p.text : p.dim }]}
        >
          {k === 'top' ? 'Top' : 'Newest'}
        </Text>
      ))}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {variant !== 'panel' ? (
        <View style={[s.header, { borderBottomColor: p.line }, variant === 'native' && { paddingTop: 18 }]}>
          {variant === 'sheet' ? <View style={s.handle} /> : null}
          {/* The title stays centered; the controls sit at the edges. */}
          <View style={s.headerRow}>
            <Text style={[s.count, { color: p.text }]} numberOfLines={1}>
              {shown ? `${compact(total)} ${total === 1 ? 'comment' : 'comments'}` : 'Comments'}
            </Text>
            <Pressable
              onPress={() => {
                engage();
                setSort(sort === 'top' ? 'new' : 'top');
              }}
              hitSlop={8}
              style={[s.edge, variant === 'native' ? { right: 14 } : { left: 14 }]}
              accessibilityRole="button"
              accessibilityLabel={`Sort: ${sort === 'top' ? 'Top' : 'Newest'}. Tap to change.`}
            >
              <View style={[s.sortChip, { borderColor: p.line }]}>
                <Ionicons name="swap-vertical" size={13} color={p.dim} />
                <Text style={[s.sortChipText, { color: p.text }]}>{sort === 'top' ? 'Top' : 'Newest'}</Text>
              </View>
            </Pressable>
            {/* The native sheet has its own grabber and swipe to close: no close button there. */}
            {variant === 'sheet' ? (
              <Pressable onPress={onClose} hitSlop={10} style={[s.edge, { right: 14 }]} accessibilityLabel="Close comments">
                <Ionicons name="close" size={24} color={p.text} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={[s.panelHeader, { borderBottomColor: p.line }]}>
          {shown ? (
            <Text style={[s.panelTitle, { color: p.text }]} numberOfLines={2}>
              {shown.title}
            </Text>
          ) : null}
          <View style={s.panelRow}>
            <Text style={[s.panelCount, { color: p.text }]}>{shown ? `${compact(total)} comments` : 'Comments'}</Text>
            {sortRow}
          </View>
        </View>
      )}

      <CommentCtx.Provider value={ctx}>
        {!shown ? (
          <View style={s.center} />
        ) : error ? (
          <View style={s.center}>
            <Text style={[s.metaText, { color: p.dim }]}>Could not load comments.</Text>
            <Text style={[s.more, { color: p.dim }]} onPress={retry}>
              Try again
            </Text>
          </View>
        ) : !thread ? (
          <View style={s.center}>
            <ActivityIndicator color={p.dim} />
          </View>
        ) : comments.length === 0 ? (
          <View style={s.center}>
            <Text style={[s.metaText, { color: p.dim }]}>No comments yet. Be the first.</Text>
          </View>
        ) : (
          // The list needs a native parent of its own (collapsable off). Without it, view
          // flattening makes the list a direct child of the native sheet, and
          // react-native-screens then sets its frame: the list got a height of 0, and went
          // blank, when the sheet was dragged to full height.
          <View collapsable={false} style={{ flex: 1 }}>
            <FlatList
              ref={list}
              style={{ flex: 1 }}
              data={comments}
              keyExtractor={(c) => c.id}
              renderItem={({ item }) => <TopComment c={item} open={few} />}
              extraData={ctx}
              initialNumToRender={8}
              windowSize={7}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={engage}
              onScroll={(e) => {
                if (variant === 'panel') engage();
                onScrollY?.(e.nativeEvent.contentOffset.y);
              }}
              scrollEventThrottle={32}
              // At the top, a swipe down moves the sheet instead of bouncing the list.
              bounces={variant !== 'sheet'}
              overScrollMode="never"
            />
          </View>
        )}
      </CommentCtx.Provider>

      <View
        style={[
          s.composer,
          { backgroundColor: p.composerBg, borderTopColor: p.line, paddingBottom: keyboard ? keyboard + 10 : variant !== 'panel' ? Math.max(insets.bottom, 10) : 14 },
        ]}
      >
        {account ? (
          <>
            {replyTo ? (
              // What you are answering, right above the box: who, and what they said.
              <View style={[s.replyingBox, { borderLeftColor: C.accent, backgroundColor: p.inputBg }]}>
                <View style={s.replyingRow}>
                  <Text style={[s.replying, { color: p.dim }]} numberOfLines={1}>
                    Replying to <Text style={{ fontWeight: '700' }}>{replyTo.author}</Text>
                  </Text>
                  <Pressable onPress={() => setReplyTo(null)} hitSlop={8} accessibilityLabel="Stop replying">
                    <Ionicons name="close-circle" size={18} color={p.dim} />
                  </Pressable>
                </View>
                <Text style={[s.replyingQuote, { color: p.text }]} numberOfLines={3}>
                  {htmlToPlain(replyTo.html ?? '')}
                </Text>
              </View>
            ) : null}
            <View style={s.inputRow}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={replyTo ? `Reply to ${replyTo.author}…` : 'Add a comment…'}
                placeholderTextColor={p.dim}
                style={[s.input, { backgroundColor: p.inputBg, color: p.text }]}
                multiline
                autoFocus={!!replyTo || !!compose}
                key={replyTo?.id ?? 'top'}
              />
              <Pressable onPress={send} disabled={!text.trim() || sending} hitSlop={8} accessibilityLabel="Post comment">
                {sending ? <ActivityIndicator color={C.accent} /> : <Ionicons name="arrow-up-circle" size={32} color={text.trim() ? C.accent : p.sendIdle} />}
              </Pressable>
            </View>
          </>
        ) : (
          <Pressable style={s.loginRow} onPress={goLogin}>
            <Text style={[s.loginText, { color: p.dim }]}>Log in to Hacker News to comment and vote</Text>
            <Ionicons name="chevron-forward" size={16} color={p.dim} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/**
 * One comment and everything under it, on its own screen ("Continue this
 * thread"): the same nesting, starting again at this comment. Reply opens the
 * comments sheet with its reply box ready.
 */
export function ThreadView({ story, commentId }: { story: Story; commentId: string }) {
  const p = paletteFor(useTheme());
  const insets = useSafeAreaInsets();
  const { thread, error, retry } = useThread(story.id, true);
  const { account, settings } = useStore();
  const root = thread ? findComment(withoutHidden(thread.comments, settings), commentId) : null;
  const { menu } = useModeration();
  const { voted, vote } = useCommentVotes(story, () => {}, () => router.push('/login'));
  const ctx = useMemo<Ctx>(
    () => ({
      op: story.author,
      storyId: story.id,
      interactive: true,
      p,
      voted,
      local: EMPTY,
      onEngage: () => {},
      onReply: (c) => {
        rememberStory(story);
        router.push({ pathname: '/comments/[id]', params: { id: story.id, reply: c.id } });
      },
      onVote: vote,
      onMenu: (c) => menu(c, 'comment'),
      me: account?.user ?? null,
    }),
    // vote and menu only use the values listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [story, voted, p, account, settings],
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.bg }} contentContainerStyle={{ paddingVertical: 12, paddingBottom: insets.bottom + 30 }}>
      <Text style={[s.threadOf, { color: p.dim }]} numberOfLines={2}>
        In “{story.title}”
      </Text>
      {root ? (
        <CommentCtx.Provider value={ctx}>
          <TopComment c={root} open />
        </CommentCtx.Provider>
      ) : error ? (
        <Text style={[s.more, { color: p.dim, padding: 16 }]} onPress={retry}>
          Could not load the thread. Try again
        </Text>
      ) : thread ? (
        <Text style={[s.metaText, { color: p.dim, padding: 16 }]}>This comment is gone.</Text>
      ) : (
        <ActivityIndicator color={p.dim} style={{ paddingVertical: 24 }} />
      )}
    </ScrollView>
  );
}

/** Top-level comments shown at a time in a story's own comments. */
const PAGE = 15;

/**
 * The whole discussion at the end of an open story (no separate sheet): every
 * comment, with replies folded, upvotes, and Reply. Writing (a comment or a
 * reply) happens in the comments sheet, which opens with its box ready and
 * pinned above the keyboard (a box in the middle of the story could end up
 * under the keyboard, with nothing below it to scroll).
 */
export function InlineComments({ story, inset = 0, interactive = true }: { story: Story; inset?: number; interactive?: boolean }) {
  const p = paletteFor(useTheme());
  const { account, settings } = useStore();
  const { thread, error, retry } = useThread(story.id, story.comments > 0);
  const [count, setCount] = useState(PAGE);
  const login = () => router.push('/login');
  /** Write a comment (parent = the story) or a reply, in the sheet; not logged in: log in first. */
  const write = (parent: string) => {
    if (!account) {
      toast('Log in to Hacker News to comment.', { label: 'Log in', onPress: login });
      login();
      return;
    }
    rememberStory(story);
    router.push({ pathname: '/comments/[id]', params: parent === story.id ? { id: story.id, compose: '1' } : { id: story.id, reply: parent } });
  };
  const { menu } = useModeration();
  const { voted, vote } = useCommentVotes(story, () => {}, login);
  const ctx = useMemo<Ctx>(
    () => ({
      op: story.author,
      storyId: story.id,
      interactive,
      p,
      voted,
      local: EMPTY,
      onEngage: () => {},
      onReply: (c) => write(c.id),
      onVote: vote,
      onMenu: (c) => menu(c, 'comment'),
      me: account?.user ?? null,
    }),
    // write, vote and menu only use the values listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [story, voted, p, account, settings, interactive],
  );
  const list = useMemo(() => withoutHidden(thread?.comments ?? [], settings).filter((c) => c.html || c.children.length), [thread, settings]);
  const few = openAll(list);

  return (
    <CommentCtx.Provider value={ctx}>
      <View style={{ gap: 4 }}>
        <Pressable onPress={() => write(story.id)} disabled={!interactive} style={[s.inlineAdd, { marginHorizontal: inset, backgroundColor: p.inputBg }]} accessibilityRole="button">
          <Ionicons name="chatbubble-outline" size={16} color={p.dim} />
          <Text style={[s.inlineAddText, { color: p.dim }]}>Add a comment…</Text>
        </Pressable>
        {story.comments === 0 ? (
          <Text style={[s.metaText, { color: p.dim, paddingHorizontal: inset, paddingVertical: 12 }]}>Start the discussion.</Text>
        ) : error ? (
          <Text style={[s.more, { color: p.dim, paddingHorizontal: inset, paddingVertical: 12 }]} onPress={retry}>
            Could not load comments. Try again
          </Text>
        ) : !thread ? (
          <ActivityIndicator color={p.dim} style={{ paddingVertical: 24 }} />
        ) : (
          <>
            {list.slice(0, count).map((c) => (
              <TopComment key={c.id} c={c} inset={inset} open={few} />
            ))}
            {count < list.length ? (
              <Pressable onPress={() => setCount(count + PAGE)} disabled={!interactive} style={[s.inlineMore, { marginHorizontal: inset, borderColor: p.line }]} accessibilityRole="button">
                <Text style={[s.inlineMoreText, { color: p.text }]}>
                  Show more comments ({compact(list.length - count)} more)
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
    </CommentCtx.Provider>
  );
}


const s = StyleSheet.create({
  inlineTitle: { fontFamily: FONT, fontSize: 15, marginTop: 6 },
  composerBox: { borderRadius: 16, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 6, marginVertical: 8, gap: 4 },
  composerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 16 },
  inlineAdd: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, paddingHorizontal: 14, height: 40, marginVertical: 8 },
  inlineAddText: { fontFamily: FONT, fontSize: 14 },
  inlineMore: { alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingVertical: 12, marginTop: 6 },
  inlineMoreText: { fontFamily: FONT, fontSize: 14 },
  header: { paddingTop: 8, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#d5d5d8', marginBottom: 8 },
  headerRow: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 104 },
  edge: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  sortChip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  sortChipText: { fontFamily: FONT, fontSize: 12.5, fontWeight: '600' },
  panelHeader: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  panelTitle: { fontFamily: FONT, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  panelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelCount: { fontFamily: FONT, fontSize: 13, fontWeight: '700' },
  sortRow: { flexDirection: 'row', gap: 12 },
  sort: { fontFamily: FONT, fontSize: 13, fontWeight: '600' },
  count: { fontFamily: FONT, textAlign: 'center', fontSize: 14.5, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: FONT, color: '#fff', fontWeight: '700' },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  author: { fontFamily: FONT, fontSize: 12.5, fontWeight: '600' },
  opBadge: { fontFamily: FONT, color: C.accent, fontSize: 11, fontWeight: '700', paddingHorizontal: 5, borderRadius: 3, overflow: 'hidden' },
  metaRow: { flexDirection: 'row', gap: 16, marginTop: 2 },
  metaText: { fontFamily: FONT, fontSize: 12 },
  metaAction: { fontFamily: FONT, fontSize: 12, fontWeight: '600' },
  vote: { paddingTop: 16, paddingLeft: 4, alignItems: 'center' },
  // Replies: indented behind a thin line per level, as on HN (no pictures: HN has none).
  replies: { marginLeft: 2, paddingLeft: 10, marginTop: 12, gap: 14, borderLeftWidth: 2 },
  node: { gap: 0 },
  continue: { fontFamily: FONT, fontSize: 13, marginTop: 8 },
  threadOf: { fontFamily: FONT, fontSize: 13, paddingHorizontal: 16, paddingBottom: 4 },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 4, paddingTop: 10 },
  moreLine: { width: 24, height: StyleSheet.hairlineWidth },
  more: { fontFamily: FONT, fontSize: 12.5, fontWeight: '600' },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingHorizontal: 14, gap: 6 },
  replyingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  replying: { fontFamily: FONT, fontSize: 12.5, flex: 1 },
  replyingBox: { borderLeftWidth: 3, borderRadius: 8, paddingVertical: 8, paddingLeft: 10, paddingRight: 8, gap: 4 },
  replyingQuote: { fontFamily: FONT, fontSize: 13.5, lineHeight: 19, opacity: 0.85 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { fontFamily: FONT, flex: 1, maxHeight: 120, minHeight: 38, borderRadius: 19, paddingHorizontal: 14, paddingVertical: 9, fontSize: 14.5 },
  loginRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
  loginText: { fontFamily: FONT, fontSize: 13.5, fontWeight: '600' },
});
