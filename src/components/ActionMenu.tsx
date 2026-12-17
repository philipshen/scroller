import { useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Pressable } from './Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';

/**
 * Option menus and text prompts. On iOS these are the system's own (action
 * sheet, Alert.prompt). Elsewhere, MenuHost (mounted once at the root) draws
 * a plain equivalent.
 */
export type MenuOption = { label: string; destructive?: boolean; onPress: () => void };
type Menu = { kind: 'menu'; title?: string; message?: string; options: MenuOption[] };
type Prompt = { kind: 'prompt'; title: string; message?: string; initial?: string; placeholder?: string; action?: string; resolve: (v: string | null) => void };

let show: ((x: Menu | Prompt) => void) | null = null;

export function showMenu(m: Omit<Menu, 'kind'>) {
  if (Platform.OS === 'ios') {
    const labels = [...m.options.map((o) => o.label), 'Cancel'];
    const destructive = m.options.findIndex((o) => o.destructive);
    ActionSheetIOS.showActionSheetWithOptions(
      { options: labels, cancelButtonIndex: labels.length - 1, destructiveButtonIndex: destructive >= 0 ? destructive : undefined, title: m.title, message: m.message },
      (i) => {
        if (i < m.options.length) m.options[i].onPress();
      },
    );
    return;
  }
  show?.({ kind: 'menu', ...m });
}

/** Ask for a line or paragraph of text. Resolves null on Cancel. */
export function askText(q: Omit<Prompt, 'kind' | 'resolve'>): Promise<string | null> {
  if (Platform.OS === 'ios')
    return new Promise((resolve) =>
      Alert.prompt(
        q.title,
        q.message,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
          { text: q.action ?? 'Save', onPress: (v?: string) => resolve(v ?? '') },
        ],
        'plain-text',
        q.initial ?? '',
      ),
    );
  return new Promise((resolve) => (show ? show({ kind: 'prompt', ...q, resolve }) : resolve(null)));
}

/** Android and web: draws menus and prompts. iOS uses the system's. */
export function MenuHost() {
  const C = useTheme();
  const s = styles(C);
  const insets = useSafeAreaInsets();
  const [cur, setCur] = useState<Menu | Prompt | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    show = (x) => {
      setText(x.kind === 'prompt' ? (x.initial ?? '') : '');
      setCur(x);
    };
    return () => {
      show = null;
    };
  }, []);
  if (Platform.OS === 'ios' || !cur) return null;

  const close = () => {
    if (cur.kind === 'prompt') cur.resolve(null);
    setCur(null);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={s.backdrop} onPress={close} accessibilityLabel="Close" />
      {cur.kind === 'menu' ? (
        <View style={[s.sheet, { paddingBottom: insets.bottom + 10 }]}>
          {cur.title ? (
            <Text style={s.title} numberOfLines={3}>
              {cur.title}
            </Text>
          ) : null}
          {cur.options.map((o) => (
            <Pressable
              key={o.label}
              style={({ pressed }) => [s.option, pressed && { backgroundColor: C.surface2 }]}
              onPress={() => {
                setCur(null);
                o.onPress();
              }}
            >
              <Text style={[s.optionText, o.destructive && { color: C.danger }]}>{o.label}</Text>
            </Pressable>
          ))}
          <Pressable style={s.option} onPress={close}>
            <Text style={[s.optionText, { color: C.dim }]}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <View style={s.center} pointerEvents="box-none">
          <View style={s.prompt}>
            <Text style={s.promptTitle}>{cur.title}</Text>
            {cur.message ? <Text style={s.promptMsg}>{cur.message}</Text> : null}
            <TextInput value={text} onChangeText={setText} placeholder={cur.placeholder} placeholderTextColor={C.faint} multiline autoFocus style={s.input} />
            <View style={s.promptRow}>
              <Pressable style={s.promptBtn} onPress={close}>
                <Text style={[s.optionText, { color: C.dim }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={s.promptBtn}
                onPress={() => {
                  cur.resolve(text);
                  setCur(null);
                }}
              >
                <Text style={[s.optionText, { color: C.accent, fontWeight: '700' }]}>{cur.action ?? 'Save'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </Modal>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, alignSelf: 'center', width: '100%', maxWidth: COLUMN, backgroundColor: C.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 8 },
    title: { fontFamily: FONT, color: C.dim, fontSize: 13, lineHeight: 18, paddingHorizontal: 20, paddingVertical: 10, textAlign: 'center' },
    option: { paddingVertical: 15, paddingHorizontal: 20, alignItems: 'center' },
    optionText: { fontFamily: FONT, color: C.text, fontSize: 16 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    prompt: { width: '100%', maxWidth: 420, backgroundColor: C.surface, borderRadius: 16, padding: 18, gap: 10 },
    promptTitle: { fontFamily: FONT, color: C.text, fontSize: 17, fontWeight: '700' },
    promptMsg: { fontFamily: FONT, color: C.dim, fontSize: 14, lineHeight: 20 },
    input: { fontFamily: FONT, color: C.text, fontSize: 15, minHeight: 90, textAlignVertical: 'top', backgroundColor: C.page, borderRadius: 10, padding: 10 },
    promptRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6 },
    promptBtn: { paddingVertical: 8, paddingHorizontal: 14 },
  }),
);
