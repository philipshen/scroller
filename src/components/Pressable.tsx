import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { Pressable as RNPressable } from 'react-native';
import { gripped } from '../lib/tapHold';

/** A light tick, for every button press. */
export function tapFeedback() {
  Haptics.selectionAsync().catch(() => {});
}

/**
 * React Native's Pressable with a light haptic on every press. Every button in
 * the app uses this one. `haptic={false}` for presses that give their own
 * (opening or closing a story has a stronger one).
 */
export function Pressable({ onPress, onLongPress, haptic = true, ...rest }: ComponentProps<typeof RNPressable> & { haptic?: boolean }) {
  return (
    <RNPressable
      {...rest}
      // A long-press hold on an open story (see tapHold) is not a press of what is under the finger.
      onPress={
        onPress
          ? (e) => {
              if (gripped()) return;
              if (haptic) tapFeedback();
              onPress(e);
            }
          : undefined
      }
      onLongPress={
        onLongPress
          ? (e) => {
              if (!gripped()) onLongPress(e);
            }
          : undefined
      }
    />
  );
}
