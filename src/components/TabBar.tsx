import { createContext, useContext } from 'react';
import { Platform } from 'react-native';

/**
 * The bottom tab bar: the system bar. On iOS (Liquid Glass) it floats over the
 * screen, so screens keep clear of it themselves; on Android it takes its own space.
 */

/** Height of the iOS tab bar above the bottom safe area. */
export const TAB_BAR_IOS = 49;

/** How far toasts sit above the bottom edge, to clear the tab bar. */
export const TAB_LIFT = Platform.select({ ios: TAB_BAR_IOS + 4, default: 80 });

type TabBar = {
  /** Hide the bar or show it again. The system bar never hides now (see (tabs)/_layout). */
  setHidden: (hidden: boolean) => void;
  /** Space the bar covers at the bottom of the screen; 0 when it takes its own space. */
  space: number;
};
export const TabBarContext = createContext<TabBar>({ setHidden: () => {}, space: 0 });
export const useTabBar = () => useContext(TabBarContext);
