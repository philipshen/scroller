import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT, themed, useTheme, type Palette } from '../theme';
import { Pressable } from './Pressable';
import { TAB_BAR_ANDROID, TAB_GAP_ANDROID, TABS } from './TabBar';

const H = TAB_BAR_ANDROID;
/** Material 3 active indicator behind the selected icon. */
const PILL_W = 56;
const PILL_H = 30;

/**
 * Android's tab bar: it floats over the screen like the iOS one, without the
 * glass. The feeds and Profile sit in a rounded bar; Search sits apart in a
 * circle on the right (as iOS 26 does). While a story is focused, it slides
 * away and the focus capsule (FocusBar) takes its place.
 */
export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, hidden }: BottomTabBarProps & { hidden: boolean }) {
  const C = useTheme();
  const s = styles(C);
  const insets = useSafeAreaInsets();
  const [shown] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.timing(shown, { toValue: hidden ? 0 : 1, duration: 200, useNativeDriver: true }).start();
  }, [hidden, shown]);

  const bottom = insets.bottom + TAB_GAP_ANDROID;
  const item = (name: string) => {
    const index = state.routes.findIndex((r) => r.name === name);
    const route = state.routes[index];
    const tab = TABS.find((t) => t.name === name);
    if (!route || !tab || !descriptors[route.key]) return null;
    const on = index === state.index;
    const press = () => {
      const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!on && !e.defaultPrevented) navigateToTab(route.key);
    };
    return { tab, on, press, key: route.key };
  };

  const main = TABS.filter((t) => t.name !== 'search')
    .map((t) => item(t.name))
    .filter((x) => x !== null);
  const search = item('search');

  return (
    <Animated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      style={[
        s.wrap,
        { bottom, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [H + bottom, 0] }) }] },
      ]}
    >
      <View style={[s.bar, s.raised]} role="tablist">
        {main.map(({ tab, on, press, key }) => (
          <Pressable key={key} onPress={press} style={s.tab} role="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: on }}>
            <View style={[s.pill, on && s.pillOn]}>
              <Ionicons name={on ? tab.on : tab.icon} size={21} color={on ? C.accent : C.dim} />
            </View>
            <Text style={[s.label, on && s.labelOn]} numberOfLines={1}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {search ? (
        <Pressable
          onPress={search.press}
          style={[s.search, s.raised]}
          role="tab"
          accessibilityLabel={search.tab.label}
          accessibilityState={{ selected: search.on }}
        >
          <Ionicons name={search.on ? search.tab.on : search.tab.icon} size={23} color={search.on ? C.accent : C.text} />
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    wrap: { position: 'absolute', left: 12, right: 12, height: H, flexDirection: 'row', gap: 10, zIndex: 40 },
    raised: {
      backgroundColor: C.surface2,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: C.border,
      elevation: 8,
      shadowColor: '#000',
      shadowOpacity: 0.18,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
    },
    bar: { flex: 1, height: H, borderRadius: H / 2, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
    tab: { flex: 1, height: H, alignItems: 'center', justifyContent: 'center', gap: 3 },
    pill: { width: PILL_W, height: PILL_H, borderRadius: PILL_H / 2, alignItems: 'center', justifyContent: 'center' },
    pillOn: { backgroundColor: C.accent + '26' },
    label: { fontFamily: FONT, fontSize: 11.5, fontWeight: '500', color: C.dim },
    labelOn: { color: C.text, fontWeight: '700' },
    search: { width: H, height: H, borderRadius: H / 2, alignItems: 'center', justifyContent: 'center' },
  }),
);
