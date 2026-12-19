import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openLink } from '../lib/openLink';
import { paywallSiteFor, siteOf, type Paywall } from '../lib/paywall';
import type { Source } from '../lib/sources';
import type { Story } from '../reco/types';
import { useSources } from '../state/useSources';
import { FONT, themed, useTheme, type Palette } from '../theme';
import { Pressable } from './Pressable';

type Props = { story: Story; selected: Source | null; wall: Paywall | null; active: boolean; choose: (source: Source | null) => void };

export function SourceNotice({ story, selected, wall, active, choose }: Props) {
  const [shown, show] = useState(false);
  const C = useTheme(),
    s = styles(C);
  const insets = useSafeAreaInsets();
  const { sources, pending, failed, retry } = useSources(story, active || shown);
  const site = paywallSiteFor(story.url!)!;
  const options = sources.filter((o) => o.url !== selected?.url);
  const close = () => show(false);
  const original: Source = { url: story.url!, title: story.title, label: 'Original HN link', score: 0 };
  function select(o: Source) {
    close();
    if (o.commentId) router.push({ pathname: '/thread/[id]', params: { story: story.id, id: o.commentId } });
    else if (o.gift) openLink(o.url);
    else choose(o === original ? null : o);
  }
  function row(o: Source, current = false) {
    const external = !!o.commentId || o.gift;
    const host = siteOf(o.url);
    return (
      <Pressable
        key={o.url}
        disabled={current}
        accessibilityRole="button"
        accessibilityState={{ selected: current }}
        onPress={() => select(o)}
        style={({ pressed }) => [s.row, current && s.current, pressed && { opacity: 0.65 }]}
      >
        <View style={s.icon}>
          <Ionicons
            name={o.commentId ? 'chatbubble-ellipses-outline' : o === original ? 'link-outline' : 'document-text-outline'}
            size={19}
            color={current ? C.link : C.body}
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.bold}>{host}</Text>
          {o.title !== o.label && (
            <Text numberOfLines={2} style={s.description}>
              {o.title}
            </Text>
          )}
          <Text style={s.detail}>{o === original && !current ? 'Switch to original' : o.label}</Text>
        </View>
        <Ionicons
          name={current ? 'checkmark-circle' : external ? 'open-outline' : 'chevron-forward'}
          size={current ? 22 : 18}
          color={current ? C.link : C.dim}
        />
      </Pressable>
    );
  }
  return (
    <>
      <View style={s.notice}>
        <Ionicons name={selected ? 'swap-horizontal' : 'lock-closed-outline'} size={19} color={C.link} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.bold}>{selected ? 'Not the original source' : 'Possible paywall'}</Text>
          <Text style={s.description}>
            {selected
              ? wall
                ? 'This alternative may also require a subscription.'
                : 'We found another source to help you avoid a paywall.'
              : wall === 'metered'
                ? site + ' limits free reads.'
                : site + ' may require a subscription.'}
          </Text>
          <View style={s.actions}>
            <Pressable accessibilityRole="button" onPress={() => show(true)} style={s.action}>
              <Text style={s.cta}>
                {selected
                  ? 'Learn more'
                  : sources.length
                    ? 'View ' + sources.length + (sources.length === 1 ? ' alternative' : ' alternatives')
                    : pending
                      ? 'Finding sources…'
                      : 'Find other sources'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={C.link} />
            </Pressable>
            {!selected && (
              <Pressable
                accessibilityRole="button"
                style={s.action}
                onPress={() => router.push({ pathname: '/signin', params: { site } })}
              >
                <Text style={s.secondary}>Sign in</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
      {shown && (
        <Modal transparent visible animationType="fade" onRequestClose={close}>
          <View style={s.scrim}>
            <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Dismiss sources" />
            <View style={[s.sheet, { paddingBottom: Math.max(14, insets.bottom) }]}>
              <View style={s.header}>
                <Text accessibilityRole="header" style={s.heading}>
                  Story sources
                </Text>
                <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close sources" style={s.close}>
                  <Ionicons name="close" color={C.text} size={20} />
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 10 }}>
                <Text style={s.description}>
                  {selected
                    ? 'You switched from ' + site + ' to ' + siteOf(selected.url) + '. The coverage may differ.'
                    : 'These links come from HN discussions, related submissions or research archives. Access may vary.'}
                </Text>
                <Text style={s.section}>Reading now</Text>
                {row(selected ?? original, true)}
                {selected && (
                  <>
                    <Text style={s.section}>Original source</Text>
                    {row(original)}
                  </>
                )}
                <Text style={s.section}>Other sources</Text>
                {options.map((o) => row(o))}
                {pending ? (
                  <Text style={s.status}>Checking for more sources…</Text>
                ) : !options.length && !failed ? (
                  <Text style={s.status}>No other matches found.</Text>
                ) : null}
                {failed && (
                  <Pressable style={s.action} onPress={retry}>
                    <Text style={s.cta}>Some sources didn’t load. Retry</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="link"
                  style={[s.action, { gap: 8, marginTop: 8 }]}
                  onPress={() => {
                    close();
                    openLink('https://duckduckgo.com/?q=' + encodeURIComponent(story.title));
                  }}
                >
                  <Ionicons name="search-outline" size={17} color={C.link} />
                  <Text style={s.cta}>Search the web for this story</Text>
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    notice: {
      flexDirection: 'row',
      gap: 10,
      paddingHorizontal: 14,
      paddingTop: 13,
      paddingBottom: 3,
      borderRadius: 14,
      backgroundColor: C.accent + '0D',
      borderColor: C.accent + '48',
      borderWidth: 1,
    },
    actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22 },
    action: { minHeight: 42, alignItems: 'center', flexDirection: 'row', gap: 2 },
    cta: { fontFamily: FONT, fontSize: 14, fontWeight: '700', color: C.link },
    secondary: { fontFamily: FONT, fontSize: 14, fontWeight: '600', color: C.body },
    scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,.46)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: C.page, maxHeight: '87%', borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: 'hidden' },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 8,
    },
    heading: { fontFamily: FONT, fontSize: 23, fontWeight: '700', letterSpacing: -0.45, color: C.text },
    close: { backgroundColor: C.surface2, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    section: {
      fontFamily: FONT,
      fontSize: 12,
      letterSpacing: 1,
      fontWeight: '700',
      textTransform: 'uppercase',
      color: C.dim,
      marginTop: 21,
      marginBottom: 7,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      padding: 12,
      borderRadius: 14,
      marginBottom: 6,
      backgroundColor: C.surface,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    current: { backgroundColor: C.accent + '0D', borderColor: C.accent + '60' },
    icon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.page },
    bold: { fontFamily: FONT, color: C.text, fontSize: 15, fontWeight: '700' },
    description: { fontFamily: FONT, color: C.body, fontSize: 14, lineHeight: 19 },
    detail: { fontFamily: FONT, color: C.dim, fontSize: 12.5, lineHeight: 17 },
    status: { fontFamily: FONT, color: C.dim, fontSize: 14, paddingVertical: 8 },
  }),
);
