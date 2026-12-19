import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Pressable } from './Pressable';
import { FONT, themed, useTheme, type Palette } from '../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** A rounded group of rows (iOS Settings style), with an optional small heading (capitals unless `caps` is false). */
export function Group({ title, caps = true, children }: { title?: ReactNode; caps?: boolean; children: ReactNode }) {
  const s = styles(useTheme());
  return (
    <View style={{ gap: 8 }}>
      {title ? <Text style={[s.groupTitle, !caps && s.groupTitlePlain]}>{title}</Text> : null}
      <View style={s.card}>{children}</View>
    </View>
  );
}

/**
 * One row: an icon tile, a label, a quiet detail, and a chevron (or an
 * arrow for links that leave the app). Without `tint`, the tile is neutral.
 */
export function Row({
  icon,
  tint,
  label,
  detail,
  onPress,
  external = false,
  toggle,
  last = false,
}: {
  icon: IconName | ReactNode;
  tint?: string;
  label: string;
  detail?: string;
  onPress: () => void;
  external?: boolean;
  /** A setting: on or off, with a switch instead of the chevron */
  toggle?: boolean;
  last?: boolean;
}) {
  const C = useTheme();
  const s = styles(C);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: C.surface2 }]}
      accessibilityRole={toggle !== undefined ? 'switch' : external ? 'link' : 'button'}
      accessibilityState={toggle !== undefined ? { checked: toggle } : undefined}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
    >
      <View style={[s.tile, { backgroundColor: tint ?? C.surface2 }]}>
        {typeof icon === 'string' ? <Ionicons name={icon as IconName} size={17} color={tint ? '#fff' : C.text} /> : icon}
      </View>
      <View style={[s.rowBody, !last && s.rowLine]}>
        <Text style={s.rowLabel} numberOfLines={1}>
          {label}
        </Text>
        {detail ? (
          <Text style={s.rowDetail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
        {toggle !== undefined ? (
          // The whole row is the control; the switch shows its state.
          <View pointerEvents="none" style={s.rowSwitch}>
            <Switch value={toggle} trackColor={{ true: C.accent }} />
          </View>
        ) : (
          <Ionicons name={external ? 'open-outline' : 'chevron-forward'} size={external ? 15 : 17} color={C.faint} />
        )}
      </View>
    </Pressable>
  );
}

/** A plain block of text inside a group: a heading line and a paragraph. */
export function Note({ title, children, last = false }: { title: string; children: ReactNode; last?: boolean }) {
  const s = styles(useTheme());
  return (
    <View style={[s.note, !last && s.rowLine]}>
      <Text style={s.noteTitle}>{title}</Text>
      <Text style={s.noteText}>{children}</Text>
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    card: { backgroundColor: C.surface, borderRadius: 14, overflow: 'hidden' },
    groupTitle: { fontFamily: FONT, color: C.faint, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 6 },
    groupTitlePlain: { textTransform: 'none', letterSpacing: 0, fontSize: 13 },
    row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, gap: 12 },
    tile: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, paddingRight: 12 },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    rowLabel: { flex: 1, fontFamily: FONT, color: C.text, fontSize: 15 },
    rowDetail: { fontFamily: FONT, color: C.dim, fontSize: 14, maxWidth: '45%' },
    // As tall as a plain row, whatever the system's switch measures.
    rowSwitch: { marginVertical: -8 },
    note: { paddingHorizontal: 14, paddingVertical: 13, gap: 5 },
    noteTitle: { fontFamily: FONT, color: C.text, fontSize: 15 },
    noteText: { fontFamily: FONT, color: C.dim, fontSize: 13.5, lineHeight: 20 },
  }),
);
