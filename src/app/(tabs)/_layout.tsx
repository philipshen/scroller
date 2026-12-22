import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { NativeTabs } from 'expo-router/native-tabs';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_IOS, TabBarContext } from '../../components/TabBar';
import { FONT, useTheme } from '../../theme';

/**
 * Android tab icon from the Material Icons font in @expo/vector-icons. The `md`
 * prop needs the native expo-symbols module, which this binary does not ship;
 * using it crashed Android on launch. iOS keeps its SF Symbols (`sf` wins there).
 */
function material(name: keyof typeof MaterialIcons.glyphMap) {
  return Platform.OS === 'android' ? <NativeTabs.Trigger.VectorIcon family={MaterialIcons} name={name} /> : undefined;
}

/**
 * The system tab bar (Liquid Glass on iOS 26): the three feeds, then you.
 * Screens turn off automatic insets: the feeds' paged lists size themselves
 * to the screen and keep clear of the bar on their own (see FeedScreen).
 */
export default function TabsLayout() {
  const C = useTheme();
  const insets = useSafeAreaInsets();
  const [hidden, setHidden] = useState(false);
  // The iOS bar floats over the screen; Android's takes its own space.
  const ios = Platform.OS === 'ios';
  const space = ios ? TAB_BAR_IOS + insets.bottom : 0;
  // While a story is focused, the system bar hides and a small capsule of the
  // same tabs takes its place, under the story's progress bar (FocusBar).
  const bar = useMemo(() => ({ setHidden: ios ? setHidden : () => {}, space }), [ios, space]);
  const page = { backgroundColor: C.page };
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
          <NativeTabs.Trigger.Icon sf={{ default: 'sparkles', selected: 'sparkles' }} src={material('auto-awesome')} />
          <NativeTabs.Trigger.Label>For You</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="top" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'flame', selected: 'flame.fill' }} src={material('local-fire-department')} />
          <NativeTabs.Trigger.Label>Top</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="new" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} src={material('schedule')} />
          <NativeTabs.Trigger.Label>New</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="profile" disableAutomaticContentInsets contentStyle={page}>
          <NativeTabs.Trigger.Icon sf={{ default: 'person.crop.circle', selected: 'person.crop.circle.fill' }} src={material('account-circle')} />
          <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        {/* Search sits apart, on the right of the bar (iOS 26). Its screen keeps the
            automatic insets: it has a native header with a search field. */}
        <NativeTabs.Trigger name="search" role="search" contentStyle={page}>
          <NativeTabs.Trigger.Icon sf="magnifyingglass" src={material('search')} />
          <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    </TabBarContext.Provider>
  );
}
