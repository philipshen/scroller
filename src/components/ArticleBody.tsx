import { createContext, memo, useContext, useRef, type ComponentRef, type ReactElement } from 'react';
import { Image, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { Pressable } from './Pressable';
import type { ABlock, ASpan } from '../lib/articleTypes';
import { linkifySpans } from '../lib/linkify';
import { openLink } from '../lib/openLink';
import { gripped } from '../lib/tapHold';
import { FONT, MONO, themed, useTheme, type Palette } from '../theme';
import { viewImage } from './ImageViewer';
import { useImageSize } from './imageSize';

function spanStyle(s: ASpan, C: Palette): TextStyle | null {
  if (s.code) return { fontFamily: MONO, fontSize: 15, backgroundColor: C.well };
  if (!s.b && !s.i) return null;
  return { fontWeight: s.b ? '700' : undefined, fontStyle: s.i ? 'italic' : undefined };
}

/** Links work only when the text is interactive (not on a feed card, where a tap opens the story). */
const LinksOn = createContext(true);

function Spans({ spans }: { spans: ASpan[] }) {
  const links = useContext(LinksOn);
  const C = useTheme();
  const st = styles(C);
  return (
    <>
      {linkifySpans(spans).map((s, i) => (
        <Text
          key={i}
          style={[spanStyle(s, C), s.href ? st.link : null]}
          onPress={s.href && links ? () => !gripped() && openLink(s.href!) : undefined}
        >
          {s.text}
        </Text>
      ))}
    </>
  );
}

/**
 * Image that sizes itself to the picture's real aspect ratio. Tiny images
 * (icons) are left out; small ones (avatars) keep their own size instead of
 * being blown up to the full width.
 */
export function AutoImage({ uri, ratio: given, radius = 6, zoomable = false }: { uri: string; ratio?: number; radius?: number; zoomable?: boolean }) {
  const C = useTheme();
  const { size, failed, fail } = useImageSize(uri);
  const ref = useRef<ComponentRef<typeof Image>>(null);
  if (failed || (size && (size.w < TINY || size.h < TINY))) return null;
  // The picture's own shape: never cropped. Very tall ones get a shorter box and show whole inside it.
  const real = size ? size.w / size.h : (given ?? 16 / 9);
  const ratio = Math.max(TALLEST, real);
  const small = size && size.w < SMALL;
  const img = (
    <Image
      ref={ref}
      source={{ uri }}
      style={[
        { aspectRatio: ratio, borderRadius: radius, backgroundColor: C.well },
        small ? { width: size.w, maxWidth: '100%', alignSelf: 'flex-start' } : { width: '100%' },
      ]}
      resizeMode={real < TALLEST ? 'contain' : 'cover'}
      onError={fail}
    />
  );
  // Always the same wrapper, only switched on or off: swapping it would remount the image (it flashed on focus).
  return (
    <Pressable
      onPress={() => zoomFrom(ref.current, uri)}
      disabled={!zoomable}
      accessibilityRole={zoomable ? 'imagebutton' : undefined}
      accessibilityLabel="Show the image full screen"
    >
      {img}
    </Pressable>
  );
}

/** Open the full-screen viewer, growing out of where the picture sits on screen. */
function zoomFrom(image: ComponentRef<typeof Image> | null, uri: string) {
  if (!image) return viewImage(uri);
  image.measureInWindow((x, y, w, h) => viewImage(uri, w > 0 ? { x, y, w, h } : null));
}

/**
 * The large picture under a title, in its own shape (never cropped; very tall
 * ones show whole in a shorter box). Left out when it fails, or is too small
 * to fill the space (a logo, an avatar). `height` holds its place until the
 * real size is known.
 */
export function LeadImage({ uri, height, style, zoomable = false }: { uri: string; height: number; style?: object; zoomable?: boolean }) {
  const { size, failed, fail } = useImageSize(uri);
  const ref = useRef<ComponentRef<typeof Image>>(null);
  if (failed || (size && size.w < SMALL)) return null;
  const real = size ? size.w / size.h : null;
  const img = (
    <Image
      ref={ref}
      source={{ uri }}
      style={[style, real ? { height: undefined, aspectRatio: Math.max(TALLEST, real) } : { height }]}
      resizeMode={real && real < TALLEST ? 'contain' : 'cover'}
      onError={fail}
    />
  );
  return (
    <Pressable
      onPress={() => zoomFrom(ref.current, uri)}
      disabled={!zoomable}
      accessibilityRole={zoomable ? 'imagebutton' : undefined}
      accessibilityLabel="Show the image full screen"
    >
      {img}
    </Pressable>
  );
}

/** Below this many pixels wide (or high) an image is an icon or a tracking pixel: not shown. */
const TINY = 64;
/** Below this width an image (an avatar, a badge, a small diagram) shows at its own size, not stretched. */
const SMALL = 320;
/** The tallest box an image gets (width / height); taller pictures show whole inside it. */
const TALLEST = 0.6;

export const ArticleBody = memo(function ArticleBody({
  blocks,
  skipImage,
  links = true,
  zoomImages = false,
  marks,
  onLongPressBlock,
  onPressText,
}: {
  blocks: ABlock[];
  skipImage?: string | null;
  /** Links open when tapped (orange; on cards too) */
  links?: boolean;
  /** The story is open: a tap on a picture shows it full screen (on a card it opens the story) */
  zoomImages?: boolean;
  /** Highlighted blocks, by index (a marker background; a pencil when there is a note) */
  marks?: Map<number, { note?: string }>;
  /** Long-press on a paragraph (options: highlight, note, copy, share) */
  onLongPressBlock?: (index: number, text: string) => void;
  /** A plain tap on text (the text takes the touch, so it passes the tap on) */
  onPressText?: () => void;
}) {
  const C = useTheme();
  const st = styles(C);
  /**
   * Long-press on a text block (and plain taps passed on). A Pressable, not
   * Text's own handlers: the web's Text has no long-press.
   */
  const press = (i: number, spans: ASpan[], node: ReactElement) =>
    onLongPressBlock ? (
      <Pressable key={i} onLongPress={() => onLongPressBlock(i, spans.map((x) => x.text).join('').trim())} onPress={onPressText} haptic={false} delayLongPress={380}>
        {node}
      </Pressable>
    ) : (
      node
    );
  const body = (i: number, spans: ASpan[]) => {
    const m = marks?.get(i);
    if (!m) return <Spans spans={spans} />;
    return (
      <>
        <Text style={{ backgroundColor: C.accent + '40' }}>
          <Spans spans={spans} />
        </Text>
        {m.note ? <Text style={{ color: C.accent }}> ✎</Text> : null}
      </>
    );
  };
  // The lead image is already shown above the article.
  const skipIndex = skipImage ? blocks.findIndex((b) => b.t === 'img' && b.src === skipImage) : -1;
  return (
    <LinksOn.Provider value={links}>
    <View style={{ gap: 18 }}>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h':
            return (
              press(
                i,
                b.spans,
                <Text key={i} style={[st.h, { fontFamily: FONT, fontSize: b.level <= 2 ? 20 : 17.5 }]}>
                  {body(i, b.spans)}
                </Text>,
              )
            );
          case 'p':
            return (
              press(
                i,
                b.spans,
                <Text key={i} style={st.p}>
                  {body(i, b.spans)}
                </Text>,
              )
            );
          case 'quote':
            return (
              press(
                i,
                b.spans,
                <View key={i} style={st.quote}>
                  <Text style={[st.p, { fontStyle: 'italic', color: C.dim }]}>{body(i, b.spans)}</Text>
                </View>,
              )
            );
          case 'li':
            return (
              press(
                i,
                b.spans,
                <View key={i} style={[st.li, { paddingLeft: 6 + b.depth * 20 }]}>
                  <Text style={st.bullet}>{b.ordered ? `${b.n}.` : '•'}</Text>
                  <Text style={[st.p, { flex: 1 }]}>{body(i, b.spans)}</Text>
                </View>,
              )
            );
          case 'pre':
            return (
              <ScrollView key={i} horizontal style={st.pre} contentContainerStyle={{ padding: 12 }}>
                <Text style={st.preText}>{b.text}</Text>
              </ScrollView>
            );
          case 'img':
            if (i === skipIndex) return null;
            return (
              <View key={i} style={{ gap: 6 }}>
                <AutoImage uri={b.src} ratio={b.ratio} zoomable={zoomImages} />
                {b.caption ? <Text style={st.caption}>{b.caption}</Text> : null}
              </View>
            );
          case 'hr':
            return <View key={i} style={st.hr} />;
        }
      })}
    </View>
    </LinksOn.Provider>
  );
});

const styles = themed((C: Palette) =>
  StyleSheet.create({
  p: { color: C.body, fontFamily: FONT, fontSize: 17, lineHeight: 29 },
  h: { color: C.text, fontFamily: FONT, fontWeight: '700', lineHeight: 28, marginTop: 10 },
  link: { color: C.link, textDecorationLine: 'underline' },
  quote: { borderLeftWidth: 3, borderLeftColor: C.border, paddingLeft: 14 },
  li: { flexDirection: 'row', gap: 8 },
  bullet: { color: C.faint, fontFamily: FONT, fontSize: 17, lineHeight: 29, minWidth: 18 },
  pre: { backgroundColor: C.well, borderRadius: 8 },
  preText: { color: C.body, fontFamily: MONO, fontSize: 13.5, lineHeight: 20 },
  caption: { fontFamily: FONT, color: C.faint, fontSize: 13, lineHeight: 18 },
  hr: { height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginVertical: 6 },
}),
);
