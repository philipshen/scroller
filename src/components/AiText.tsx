import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { FONT, themed, useTheme, type Palette } from '../theme';

/**
 * Text written by the phone's own model: always in this box, always labelled.
 * While it is being written, gray lines keep its place, so the page below
 * moves as little as possible.
 */
export function AiText({ label, note, text, pending, lines = 6 }: { label: string; note: string; text: string | null; pending: boolean; lines?: number }) {
  const C = useTheme();
  const s = styles(C);
  if (!text && !pending) return null;
  return (
    <View style={s.box} accessible accessibilityLabel={text ? `${label}. ${text} ${note}` : `${label}, being written`}>
      <View style={s.head}>
        <Ionicons name="sparkles" size={13} color={C.dim} />
        <Text style={s.label}>{label}</Text>
      </View>
      {text ? (
        <Text style={s.text}>{text}</Text>
      ) : (
        <View style={s.wait}>
          {Array.from({ length: lines }, (_, i) => (
            <View key={i} style={[s.line, i === lines - 1 && { width: '55%' }]} />
          ))}
        </View>
      )}
      <Text style={s.note}>{note}</Text>
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    box: { backgroundColor: C.surface, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    label: { fontFamily: FONT, color: C.dim, fontSize: 12.5, fontWeight: '700' },
    text: { fontFamily: FONT, color: C.body, fontSize: 15, lineHeight: 22.5 },
    wait: { gap: 11, paddingVertical: 5 },
    line: { height: 13, borderRadius: 4, backgroundColor: C.well },
    // A disclaimer must be easy to read: not the faintest gray.
    note: { fontFamily: FONT, color: C.dim, fontSize: 12, lineHeight: 17 },
  }),
);
