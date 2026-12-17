import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable } from './Pressable';
import { FONT, themed, useTheme, type Palette } from '../theme';

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const C = useTheme();
  const s = styles(C);
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      <View style={{ gap: 14 }}>{children}</View>
    </View>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const C = useTheme();
  const s = styles(C);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      {children}
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const C = useTheme();
  const s = styles(C);
  return (
    <View style={s.seg}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            style={[s.segItem, on && s.segOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({
  label,
  on,
  onPress,
  right,
  style,
}: {
  label: string;
  on?: boolean;
  onPress?: () => void;
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const C = useTheme();
  const s = styles(C);
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn, style]} disabled={!onPress}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
      {right}
    </Pressable>
  );
}

export function Button({ label, onPress, kind = 'primary' }: { label: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger' }) {
  const C = useTheme();
  const s = styles(C);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.btn, kind === 'ghost' && s.btnGhost, kind === 'danger' && s.btnDanger, pressed && { opacity: 0.7 }]}
    >
      <Text style={[s.btnText, kind !== 'primary' && { color: kind === 'danger' ? C.danger : C.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
  section: { paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border, gap: 10 },
  sectionTitle: { fontFamily: FONT, color: C.text, fontSize: 17, fontWeight: '700' },
  label: { fontFamily: FONT, color: C.text, fontSize: 14, fontWeight: '600' },
  hint: { fontFamily: FONT, color: C.faint, fontSize: 12.5, lineHeight: 17 },
  seg: { flexDirection: 'row', backgroundColor: C.surface2, borderRadius: 10, padding: 3 },
  segItem: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segOn: { backgroundColor: C.page, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  segText: { fontFamily: FONT, color: C.dim, fontSize: 13, fontWeight: '500' },
  segTextOn: { color: C.text, fontWeight: '700' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: C.surface2,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { fontFamily: FONT, color: C.dim, fontSize: 13.5, fontWeight: '500' },
  chipTextOn: { color: C.onAccent, fontWeight: '700' },
  btn: { backgroundColor: C.accent, borderRadius: 8, paddingVertical: 13, alignItems: 'center' },
  btnGhost: { backgroundColor: C.surface2 },
  btnDanger: { backgroundColor: C.surface2 },
  btnText: { fontFamily: FONT, color: C.onAccent, fontSize: 15, fontWeight: '700' },
}),
);
