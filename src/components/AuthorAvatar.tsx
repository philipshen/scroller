import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { avatarColor, FONT, themed, useTheme, type Palette } from '../theme';

/** A round photo; without one, the initial on the name's color; without a name, a plain person. */
export function AuthorAvatar({ name, photo, org = false, size }: { name: string | null; photo: string | null; org?: boolean; size: number }) {
  const C = useTheme();
  const s = styles(C);
  const [broken, setBroken] = useState<string | null>(null);
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (photo && broken !== photo) return <Image source={{ uri: photo }} style={[s.base, round]} onError={() => setBroken(photo)} accessibilityIgnoresInvertColors />;
  if (!name)
    return (
      <View style={[s.base, round]}>
        <Ionicons name="person" size={size * 0.5} color={C.dim} />
      </View>
    );
  return (
    <View style={[s.base, round, { backgroundColor: avatarColor(name) }]}>
      {org ? (
        <Ionicons name="business" size={size * 0.48} color="#fff" />
      ) : (
        <Text style={[s.initial, { fontSize: size * 0.42 }]} allowFontScaling={false}>
          {[...name.replace(/^@/, '')][0]?.toUpperCase()}
        </Text>
      )}
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    base: { backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    initial: { fontFamily: FONT, color: '#fff', fontWeight: '700' },
  }),
);
