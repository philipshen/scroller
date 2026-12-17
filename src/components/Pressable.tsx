import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { Pressable as RNPressable } from 'react-native';

/** A light tick, for every button press. */
export function tapFeedback() {
  Haptics.selectionAsync().catch(() => {});
}

/**
 * React Native's Pressable with a light haptic on every press. Every button in
 * the app uses this one. `haptic={false}` for presses that give their own
 * (opening or closing a story has a stronger one).
 */
export function Pressable({ onPress, haptic = true, ...rest }: ComponentProps<typeof RNPressable> & { haptic?: boolean }) {
  return (
    <RNPressable
      {...rest}
      onPress={
        onPress
          ? (e) => {
              if (haptic) tapFeedback();
              onPress(e);
            }
          : undefined
      }
    />
  );
}
