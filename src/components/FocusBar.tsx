import { Ionicons } from '@expo/vector-icons';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Animated, PanResponder, StyleSheet, View, type ViewInstance } from 'react-native';
import type { FeedMode } from '../reco/types';
import { themed, useTheme, type Palette } from '../theme';
import { Pressable } from './Pressable';

type IconName = ComponentProps<typeof Ionicons>['name'];
export type TabRoute = '/' | '/top' | '/new' | '/profile' | '/search';

const TABS: { route: TabRoute; mode: FeedMode | null; icon: IconName; on: IconName; label: string }[] = [
  { route: '/', mode: 'forYou', icon: 'sparkles-outline', on: 'sparkles', label: 'For You' },
  { route: '/top', mode: 'top', icon: 'flame-outline', on: 'flame', label: 'Top' },
  { route: '/new', mode: 'new', icon: 'time-outline', on: 'time', label: 'New' },
  { route: '/profile', mode: null, icon: 'person-circle-outline', on: 'person-circle', label: 'Profile' },
  { route: '/search', mode: null, icon: 'search-outline', on: 'search', label: 'Search' },
];

/** Touch area of the progress bar (the bar itself is thin). */
const HIT = 22;
const CAPSULE_H = 38;

/**
 * While a story is focused, the tab bar shrinks to a small capsule of the same
 * tabs (icons only), with the story's progress bar just above it, like
 * Instagram. Drag along the bar to scrub; it thickens while you drag.
 *
 * `space`: the tab bar's area at the bottom of the screen (iOS: the system bar
 * hides and this takes its place). 0 (Android, whose system bar stays): just
 * the progress bar, `lift` above the bottom.
 */
export function FocusBar({
  mode,
  progress,
  space,
  lift = 0,
  bottomInset,
  onSeek,
  onTab,
}: {
  mode: FeedMode;
  /** 0..1 through the story, driven natively by its scroll */
  progress: Animated.AnimatedInterpolation<number>;
  space: number;
  lift?: number;
  bottomInset: number;
  /** Scrub to this fraction of the story */
  onSeek: (fraction: number) => void;
  onTab: (route: TabRoute) => void;
}) {
  const C = useTheme();
  const s = styles(C);
  const [touch] = useState(() => new Animated.Value(0));
  const [shown] = useState(() => new Animated.Value(0));
  const track = useRef<ViewInstance>(null);
  const box = useRef({ x: 0, w: 1 });
  const seek = useRef(onSeek);
  useEffect(() => {
    seek.current = onSeek;
  });
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 240, useNativeDriver: true }).start();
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

  const bar = (
    <View ref={track} onLayout={measure} style={s.hit} {...pan.panHandlers} accessibilityRole="adjustable" accessibilityLabel="Reading progress. Drag to scrub.">
      <Animated.View style={[s.track, { height: touch.interpolate({ inputRange: [0, 1], outputRange: [3, 7] }) }]}>
        {/* Scaled, not resized: a transform the native side updates every frame without layout. */}
        <Animated.View style={[s.fill, { transform: [{ scaleX: progress }] }]} />
      </Animated.View>
    </View>
  );

  if (space <= 0)
    return (
      <Animated.View style={[s.wrap, { height: HIT, bottom: Math.max(0, lift - HIT / 2), opacity: shown }]} pointerEvents="box-none">
        {bar}
      </Animated.View>
    );

  const icons = TABS.map((t) => {
    const on = t.mode === mode;
    return (
      <Pressable key={t.route} onPress={() => onTab(t.route)} hitSlop={8} style={s.tab} accessibilityLabel={t.label} accessibilityState={{ selected: on }}>
        <Ionicons name={on ? t.on : t.icon} size={21} color={on ? C.accent : C.text} />
      </Pressable>
    );
  });

  return (
    <Animated.View
      style={[
        s.wrap,
        { bottom: 0, height: space, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }, { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] }) }] },
      ]}
      pointerEvents="box-none"
    >
      {bar}
      <View style={[s.capsuleRow, { bottom: Math.max(4, bottomInset - 8) }]} pointerEvents="box-none">
        {isLiquidGlassAvailable() ? (
          <GlassView style={s.capsule} glassEffectStyle="regular" isInteractive>
            {icons}
          </GlassView>
        ) : (
          <View style={[s.capsule, s.capsuleFlat]}>{icons}</View>
        )}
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
    capsuleRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
    capsule: { height: CAPSULE_H, borderRadius: CAPSULE_H / 2, flexDirection: 'row', alignItems: 'center', gap: 26, paddingHorizontal: 22, overflow: 'hidden' },
    capsuleFlat: { backgroundColor: C.surface2, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
    tab: { alignItems: 'center', justifyContent: 'center' },
  }),
);
