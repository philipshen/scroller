import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Pressable } from './Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT, themed, useTheme, type Palette } from '../theme';

/** Toast text: plain, or parts where a part can be a tappable word (a link). */
export type ToastText = string | (string | { link: string; onPress: () => void })[];
type Msg = { id: number; text: ToastText; action?: { label: string; onPress: () => void }; ms: number };
let listeners: ((m: Msg) => void)[] = [];
let n = 0;

/**
 * Show a short message at the bottom of the screen. Only the newest host
 * shows it, so a host inside an open sheet or modal wins over the root one.
 */
export function toast(text: ToastText, action?: Msg['action'], ms = 3800) {
  listeners[listeners.length - 1]?.({ id: ++n, text, action, ms });
}

/** A longer toast for tutorial tips. */
export function tip(text: string) {
  toast(text, undefined, 6500);
}

/**
 * `bottom`: space to keep free under the toast (e.g. a comment box).
 * `right`: space to keep free on the right (the feed's action column).
 */
export function ToastHost({ bottom = 0, right = 0 }: { bottom?: number; right?: number }) {
  const C = useTheme();
  const s = styles(C);
  const [msg, setMsg] = useState<Msg | null>(null);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const l = (m: Msg) => setMsg(m);
    listeners.push(l);
    return () => {
      listeners = listeners.filter((x) => x !== l);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg((m) => (m?.id === msg.id ? null : m)), msg.ms);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: insets.bottom + 6 + bottom, paddingRight: 16 + right }]}>
      <View style={s.toast}>
        <Text style={s.text}>
          {typeof msg.text === 'string'
            ? msg.text
            : msg.text.map((part, i) =>
                typeof part === 'string' ? (
                  part
                ) : (
                  <Text
                    key={i}
                    style={s.link}
                    accessibilityRole="link"
                    onPress={() => {
                      part.onPress();
                      setMsg(null);
                    }}
                  >
                    {part.link}
                  </Text>
                ),
              )}
        </Text>
        {msg.action ? (
          <Pressable
            onPress={() => {
              msg.action!.onPress();
              setMsg(null);
            }}
            hitSlop={8}
          >
            <Text style={s.action}>{msg.action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    maxWidth: 520,
    backgroundColor: C.scheme === 'dark' ? '#2b2b2f' : '#1f1f22',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: C.scheme === 'dark' ? C.border : '#1f1f22',
  },
  text: { fontFamily: FONT, color: '#f2f2f2', fontSize: 14, flexShrink: 1 },
  action: { fontFamily: FONT, color: C.accent, fontSize: 14, fontWeight: '700' },
  link: { fontFamily: FONT, color: C.accent, fontWeight: '600' },
}),
);
