import type { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, type ComponentProps } from 'react';
import { Platform } from 'react-native';
import type { FeedMode } from '../reco/types';

/**
 * The bottom tab bar. It floats over the screen on both platforms, so screens
 * keep clear of it themselves (`space`):
 * - iOS: the system bar (Liquid Glass on iOS 26).
 * - Android: our own floating bar (FloatingTabBar), flat, no glass.
 */

/** Height of the iOS tab bar above the bottom safe area. */
export const TAB_BAR_IOS = 49;

/** Android floating bar: its height, and its gap above the bottom safe area. */
export const TAB_BAR_ANDROID = 64;
export const TAB_GAP_ANDROID = 10;

/** How far toasts sit above the bottom safe area, to clear the tab bar. */
export const TAB_LIFT = Platform.select({ ios: TAB_BAR_IOS + 4, default: TAB_BAR_ANDROID + TAB_GAP_ANDROID + 6 });

type IconName = ComponentProps<typeof Ionicons>['name'];
export type TabRoute = '/' | '/top' | '/new' | '/profile' | '/search';

/** The tabs, in order. `name` is the route's file in app/(tabs). */
export const TABS: { name: string; route: TabRoute; mode: FeedMode | null; icon: IconName; on: IconName; label: string }[] = [
  { name: 'index', route: '/', mode: 'forYou', icon: 'sparkles-outline', on: 'sparkles', label: 'For You' },
  { name: 'top', route: '/top', mode: 'top', icon: 'flame-outline', on: 'flame', label: 'Top' },
  { name: 'new', route: '/new', mode: 'new', icon: 'time-outline', on: 'time', label: 'New' },
  { name: 'profile', route: '/profile', mode: null, icon: 'person-circle-outline', on: 'person-circle', label: 'Profile' },
  { name: 'search', route: '/search', mode: null, icon: 'search-outline', on: 'search', label: 'Search' },
];

type TabBar = {
  /** Hide the bar (a story is focused) or show it again. */
  setHidden: (hidden: boolean) => void;
  /** Space the bar covers at the bottom of the screen, safe area included. */
  space: number;
};
export const TabBarContext = createContext<TabBar>({ setHidden: () => {}, space: 0 });
export const useTabBar = () => useContext(TabBarContext);
