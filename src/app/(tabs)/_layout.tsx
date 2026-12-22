import { Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingTabBar } from '../../components/FloatingTabBar';
import { TAB_BAR_ANDROID, TAB_BAR_IOS, TAB_GAP_ANDROID, TabBarContext, TABS } from '../../components/TabBar';
import { FONT, useTheme } from '../../theme';

/**
 * The tab bar: the three feeds, then you, then Search. It floats over the
 * screens, which keep clear of it on their own (`space`, see FeedScreen).
 * - iOS: the system bar (Liquid Glass on iOS 26).
 * - Android: our own floating bar (FloatingTabBar). The system bar there is
 *   a flat Material strip that takes its own space and cannot float or hide.
 * While a story is focused, the bar hides and a small capsule of the same
 * tabs takes its place, under the story's progress bar (FocusBar).
 */
export default function TabsLayout() {
  const C = useTheme();
  const insets = useSafeAreaInsets();
  const [hidden, setHidden] = useState(false);
  const ios = Platform.OS === 'ios';
  const space = ios ? TAB_BAR_IOS + insets.bottom : TAB_BAR_ANDROID + TAB_GAP_ANDROID + insets.bottom;
  const bar = useMemo(() => ({ setHidden, space }), [space]);
  const page = { backgroundColor: C.page };

  if (!ios)
    return (
      <TabBarContext.Provider value={bar}>
        <Tabs
          tabBar={(props) => <FloatingTabBar {...props} hidden={hidden} />}
          screenOptions={{ headerShown: false, sceneStyle: page }}
        >
          {TABS.map((t) => (
            <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
          ))}
        </Tabs>
      </TabBarContext.Provider>
    );

  return (
    <TabBarContext.Provider value={bar}>
      <NativeTabs
        tintColor={C.accent}
        hidden={hidden}
        minimizeBehavior="never"
        labelStyle={{ fontFamily: FONT }}
        backgroundColor={C.page}
      >
        <NativeTabs.Trigger name="index" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'sparkles', selected: 'sparkles' }} />
          <NativeTabs.Trigger.Label>For You</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="top" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'flame', selected: 'flame.fill' }} />
          <NativeTabs.Trigger.Label>Top</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="new" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} />
          <NativeTabs.Trigger.Label>New</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="profile" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'person.crop.circle', selected: 'person.crop.circle.fill' }} />
          <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        {/* Search sits apart, on the right of the bar (iOS 26). Its screen keeps the
            automatic insets: it has a native header with a search field. */}
        <NativeTabs.Trigger name="search" role="search" contentStyle={page}>
          <NativeTabs.Trigger.Icon sf="magnifyingglass" />
          <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    </TabBarContext.Provider>
  );
}
