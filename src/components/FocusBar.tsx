import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View, type ViewInstance } from 'react-native';
import { themed, useTheme, type Palette } from '../theme';

/** Touch area of the progress bar (the bar itself is thin). */
const HIT = 22;

/**
 * While a story is focused: a progress bar just above the tab bar, like
 * Instagram. Drag along it to scrub through the story; it thickens while you
 * drag. The bar straddles the line `lift` above the bottom (the tab bar's top).
 */
export function FocusBar({
  progress,
  lift,
  onSeek,
}: {
  /** 0..1 through the story, driven natively by its scroll */
  progress: Animated.AnimatedInterpolation<number>;
  lift: number;
  /** Scrub to this fraction of the story */
  onSeek: (fraction: number) => void;
}) {
  const s = styles(useTheme());
  const [touch] = useState(() => new Animated.Value(0));
  const [shown] = useState(() => new Animated.Value(0));
  const track = useRef<ViewInstance>(null);
  const box = useRef({ x: 0, w: 1 });
  const seek = useRef(onSeek);
  useEffect(() => {
    seek.current = onSeek;
  });
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 220, useNativeDriver: false }).start();
  }, [shown]);

  // The responder only reads the refs inside its gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    const move = (pageX: number) => {
      // The bar follows the story's scroll, so scrolling the story moves it.
      seek.current(Math.max(0, Math.min(1, (pageX - box.current.x) / box.current.w)));
    };
    const thick = (on: boolean) => Animated.timing(touch, { toValue: on ? 1 : 0, duration: 140, useNativeDriver: false }).start();
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        thick(true);
        move(e.nativeEvent.pageX);
      },
      onPanResponderMove: (e) => move(e.nativeEvent.pageX),
      onPanResponderRelease: () => thick(false),
      onPanResponderTerminate: () => thick(false),
    });
  });

  const measure = () =>
    track.current?.measureInWindow((x, _y, w) => {
      if (w > 0) box.current = { x, w };
    });

  return (
    <Animated.View style={[s.wrap, { height: HIT, bottom: Math.max(0, lift - HIT / 2), opacity: shown }]} pointerEvents="box-none">
      <View ref={track} onLayout={measure} style={s.hit} {...pan.panHandlers} accessibilityRole="adjustable" accessibilityLabel="Reading progress. Drag to scrub.">
        <Animated.View style={[s.track, { height: touch.interpolate({ inputRange: [0, 1], outputRange: [3, 7] }) }]}>
          {/* Scaled, not resized: a transform the native side updates every frame without layout. */}
          <Animated.View style={[s.fill, { transform: [{ scaleX: progress }] }]} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, zIndex: 30 },
    hit: { height: HIT, justifyContent: 'center', paddingHorizontal: 16 },
    track: { borderRadius: 4, backgroundColor: C.border, overflow: 'hidden' },
    fill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: C.accent, transformOrigin: 'left' },
  }),
);
