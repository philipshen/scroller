import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Pressable, tapFeedback } from '../components/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '../components/Toast';
import { Segmented } from '../components/ui';
import { MAX_CACHE_BYTES, clearStorage, folderUsage, storageUsage } from '../lib/storage';
import { POST_TYPES } from '../reco/features';
import { calibration, calibrationLabel, hitRate, interests, type LogEntry, type Model } from '../reco/model';
import { effectiveDiscovery } from '../reco/rank';
import { TOPICS, topicFeatures } from '../reco/topics';
import type { SignalType } from '../reco/types';
import { useStore } from '../state/store';
import { COLUMN, FONT, themed, timeAgo, useTheme, type Palette } from '../theme';

/**
 * Recommender settings: a few knobs for the For You tab, what it learned,
 * and (below the settings) how well it knows you and what moved it.
 */

const SIGNAL_LABEL: Record<SignalType, string> = {
  like: 'Liked',
  unlike: 'Unliked',
  save: 'Saved',
  open: 'Opened',
  comments: 'Read the comments of',
  hide: 'Not for me',
  linger: 'Stayed on',
  read: 'Read most of',
  skip: 'Skipped',
  seed: 'Boosted',
};

/** Popularity weight stops: label and value (how much HN votes and freshness count against your taste). */
const POPULARITY = [
  { label: 'None', value: 0 },
  { label: 'Low', value: 0.15 },
  { label: 'Some', value: 0.3 },
  { label: 'High', value: 0.6 },
  { label: 'All', value: 1 },
];
const nearestPopularity = (v: number) =>
  POPULARITY.reduce((best, p, i) => (Math.abs(p.value - v) < Math.abs(POPULARITY[best].value - v) ? i : best), 0);

/** A boost shows as on while the model already leans toward it. */
function leansToward(model: Model, label: string): boolean {
  const feats = topicFeatures(label);
  if (!feats.length) return false;
  const avg = feats.reduce((n, f) => n + (model.w[f] ?? 0), 0) / feats.length;
  return avg > 0.15;
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export default function SettingsScreen() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const { settings, model } = st;
  const insets = useSafeAreaInsets();

  return (
    <View style={s.root}>
      <ScrollView
        style={s.column}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 22 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text style={s.intro}>These shape the For You tab. Top and New always show HN&apos;s own order.</Text>

        <Card title="Fresh content" hint="How many posts out of ten are something you don't usually read.">
          <FreshSlider />
        </Card>

        <Card title="Popularity weight" hint="How much HN votes and freshness count against your taste.">
          <PopularitySlider />
        </Card>

        <Card title="Minimum points" hint="Hide stories with fewer upvotes than this.">
          <Segmented
            value={settings.minPoints}
            onChange={(minPoints) => st.setSettings({ minPoints })}
            options={[1, 5, 20, 50, 100].map((v) => ({ value: v, label: String(v) }))}
          />
        </Card>

        <Card title="Muted words & sites" hint="A word (crypto), a phrase (elon musk), or a site (example.com). Muted stories never show, in any tab.">
          <Mutes />
        </Card>

        <Card title="Blocked users" hint="Their stories and comments never show. To block someone, tap ••• on a comment. Tap a name here to unblock.">
          <Blocked />
        </Card>

        <Card title="Boost topics" hint="Tap to push the feed toward a topic. Lit up: For You already leans that way.">
          <View style={s.chips}>
            {TOPICS.map((t) => (
              <Boost key={t.label} label={t.label} on={leansToward(model, t.label)} />
            ))}
          </View>
        </Card>

        <Card title="Boost post types" hint="The same, for kinds of posts.">
          <View style={s.chips}>
            {POST_TYPES.map((t) => (
              <Boost key={t.label} label={t.label} on={leansToward(model, t.label)} />
            ))}
          </View>
        </Card>

        <Learned />

        {/* Below the settings: how it is doing. */}
        <Text style={s.groupTitle}>How it&apos;s doing</Text>
        <Calibration />
        <SignalLog />

        <Text style={s.groupTitle}>Storage & reset</Text>
        <Storage />
        <Card title="Reset">
          <Confirm label="Forget everything it learned" onConfirm={st.resetLearning} />
          <Confirm label={`Show ${st.seen.length} seen stories again`} onConfirm={st.resetSeen} />
        </Card>
      </ScrollView>
    </View>
  );
}

/** A rounded group: a title, an optional hint, and its controls. */
function Card({ title, hint, right, children }: { title: string; hint?: string; right?: ReactNode; children?: ReactNode }) {
  const s = styles(useTheme());
  return (
    <View style={s.card}>
      <View style={s.cardHead}>
        <Text style={s.cardTitle}>{title}</Text>
        {right}
      </View>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      {children}
    </View>
  );
}

function FreshSlider() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const saved = Math.round(st.settings.discovery * 10);
  // While dragging, show the value; save it when the finger lifts (each change re-ranks the feed).
  const [live, setLive] = useState<number | null>(null);
  const n = live ?? saved;
  const floor = Math.round(effectiveDiscovery(st.model, st.settings) * 10);
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.value}>
        {n} of 10 {n === 1 ? 'post' : 'posts'}
      </Text>
      <Slider
        minimumValue={0}
        maximumValue={10}
        step={1}
        value={saved}
        onValueChange={(v) => {
          // A tick at each step.
          if (v !== (live ?? saved)) tapFeedback();
          setLive(v);
        }}
        onSlidingComplete={(v) => {
          setLive(null);
          st.setSettings({ discovery: v / 10 });
        }}
        minimumTrackTintColor={C.accent}
        maximumTrackTintColor={C.border}
        thumbTintColor="#fff"
        accessibilityLabel="Fresh content, posts out of ten"
      />
      {floor > n ? <Text style={s.hint}>While it is still learning you, at least {floor} of 10 are fresh.</Text> : null}
    </View>
  );
}

function PopularitySlider() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const saved = nearestPopularity(st.settings.popularity);
  const [live, setLive] = useState<number | null>(null);
  const i = live ?? saved;
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.value}>{POPULARITY[i].label}</Text>
      <Slider
        minimumValue={0}
        maximumValue={POPULARITY.length - 1}
        step={1}
        value={saved}
        onValueChange={(v) => {
          // A tick at each step.
          if (v !== (live ?? saved)) tapFeedback();
          setLive(v);
        }}
        onSlidingComplete={(v) => {
          setLive(null);
          st.setSettings({ popularity: POPULARITY[v].value });
        }}
        minimumTrackTintColor={C.accent}
        maximumTrackTintColor={C.border}
        thumbTintColor="#fff"
        accessibilityLabel="Popularity weight"
      />
      <View style={s.ticks}>
        {POPULARITY.map((p) => (
          <Text key={p.label} style={s.tick}>
            {p.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Mutes() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const [text, setText] = useState('');
  const muted = st.settings.muted;
  const add = () => {
    const v = text.trim().toLowerCase();
    if (v && !muted.includes(v)) st.setSettings({ muted: [...muted, v] });
    setText('');
  };
  return (
    <>
      <View style={s.inputBox}>
        <Ionicons name="volume-mute-outline" size={17} color={C.faint} />
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={add}
          placeholder="Add a word or site"
          placeholderTextColor={C.faint}
          style={s.input}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          submitBehavior="submit"
        />
        {text.trim() ? (
          <Pressable onPress={add} hitSlop={10} style={s.addBtn} accessibilityLabel={`Mute ${text.trim()}`}>
            <Text style={s.addText}>Mute</Text>
          </Pressable>
        ) : null}
      </View>
      {muted.length ? (
        <View style={s.chips}>
          {muted.map((m) => (
            <Pressable
              key={m}
              style={s.chip}
              onPress={() => st.setSettings({ muted: muted.filter((x) => x !== m) })}
              accessibilityLabel={`Unmute ${m}`}
            >
              <Text style={s.chipText}>{m}</Text>
              <Ionicons name="close" size={14} color={C.faint} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

function Blocked() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const { blocked } = st.settings;
  if (!blocked.length) return <Text style={[s.chipText, { color: C.faint }]}>Nobody blocked.</Text>;
  return (
    <View style={s.chips}>
      {blocked.map((b) => (
        <Pressable key={b} style={s.chip} onPress={() => st.setSettings({ blocked: blocked.filter((x) => x !== b) })} accessibilityLabel={`Unblock ${b}`}>
          <Text style={s.chipText}>{b}</Text>
          <Ionicons name="close" size={14} color={C.faint} />
        </Pressable>
      ))}
    </View>
  );
}

function Boost({ label, on }: { label: string; on: boolean }) {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  return (
    <Pressable
      style={[s.chip, on && s.chipOn]}
      onPress={() => {
        st.seedTopics([label]);
        toast(`More ${label} in For You.`);
      }}
      accessibilityLabel={`Boost ${label}`}
      accessibilityState={{ selected: on }}
    >
      <Text style={[s.chipText, on && { color: C.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

function Learned() {
  const C = useTheme();
  const s = styles(C);
  const st = useStore();
  const { likes, dislikes } = interests(st.model, 14);
  const list = (items: typeof likes) =>
    items.length ? (
      <View style={s.chips}>
        {items.map((i) => (
          <Pressable key={i.key} style={s.chip} onPress={() => st.forget(i.key)} accessibilityLabel={`Forget ${i.label}`}>
            <Text style={s.chipText}>{i.label}</Text>
            <Ionicons name="close" size={14} color={C.faint} />
          </Pressable>
        ))}
      </View>
    ) : (
      <Text style={s.hint}>Nothing yet.</Text>
    );
  return (
    <>
      <Card title="You like" hint="Learned from what you read, like, and save. Tap one to make it forget.">
        {list(likes)}
      </Card>
      <Card title="You don't like" hint="Learned from what you skip and mark Not for me.">
        {list(dislikes)}
      </Card>
    </>
  );
}

function Calibration() {
  const C = useTheme();
  const s = styles(C);
  const { model } = useStore();
  const cal = calibration(model);
  const hits = hitRate(model);
  const c = model.counts;
  const strong = (c.like ?? 0) + (c.save ?? 0) + (c.open ?? 0) + (c.read ?? 0) + (c.comments ?? 0) + (c.hide ?? 0);
  const passive = (c.skip ?? 0) + (c.linger ?? 0);
  return (
    <Card title="Calibration" right={<Text style={s.value}>{calibrationLabel(cal)} · {Math.round(cal * 100)}%</Text>}>
      <View style={s.track}>
        <View style={[s.fill, { width: `${Math.max(2, cal * 100)}%` }, cal >= 0.85 && { backgroundColor: C.good }]} />
      </View>
      <Text style={s.hint}>
        {strong} strong signals (likes, saves, reads, comments, Not for me) · {passive} passive (quick skips, long stays).{' '}
        {hits === null
          ? 'Not enough reactions yet to check its guesses.'
          : `It guessed the direction of your last ${model.hits.length} reactions right ${Math.round(hits * 100)}% of the time (50% is chance).`}{' '}
        Until it is calibrated, For You leans on HN popularity and fresh content.
      </Text>
    </Card>
  );
}

function SignalLog() {
  const s = styles(useTheme());
  const { model } = useStore();
  const [all, setAll] = useState(false);
  const rows = all ? model.log : model.log.slice(0, 6);
  return (
    <Card title="Recent signals" hint="What you did, and what it changed in the model.">
      {model.log.length === 0 ? <Text style={s.hint}>No signals yet.</Text> : null}
      {rows.map((e, i) => (
        <LogRow key={`${e.t}-${i}`} e={e} />
      ))}
      {model.log.length > 6 ? (
        <Text style={s.link} onPress={() => setAll((v) => !v)}>
          {all ? 'Show less' : `Show all ${model.log.length}`}
        </Text>
      ) : null}
    </Card>
  );
}

function LogRow({ e }: { e: LogEntry }) {
  const s = styles(useTheme());
  const changes = e.changes
    .filter((c) => Math.abs(c.delta) >= 0.005)
    .map((c) => `${c.delta > 0 ? '+' : '−'}${c.label}`)
    .join('  ');
  return (
    <View style={s.logRow}>
      <Text style={s.logType}>
        {SIGNAL_LABEL[e.type]} <Text style={s.hint}>· {timeAgo(e.t / 1000)}</Text>
      </Text>
      <Text style={s.logTitle} numberOfLines={1}>
        {e.title}
      </Text>
      {changes ? <Text style={s.logChanges}>{changes}</Text> : null}
    </View>
  );
}

function Storage() {
  const s = styles(useTheme());
  const st = useStore();
  // Read once per visit (listing the cache folders); refreshed after clearing.
  const read = () => ({ total: storageUsage(), history: folderUsage('history') });
  const [used, setUsed] = useState(read);
  return (
    <Card
      title="On this phone"
      hint={`Stories are kept so they open at once, with what you read (Read in Saves & likes). Together they stay under ${mb(MAX_CACHE_BYTES)}: the oldest go first. Bookmarks, likes, and highlights are never dropped.`}
      right={<Text style={s.value}>{mb(used.total)}</Text>}
    >
      <Confirm
        label={`Clear saved stories (${mb(used.total - used.history)})`}
        onConfirm={() => {
          clearStorage();
          setUsed(read());
          toast('Cleared. Stories load again when you open them.');
        }}
      />
      <Confirm
        label={`Clear reading history (${mb(used.history)})`}
        onConfirm={() => {
          st.clearHistory();
          setUsed(read());
          toast('Reading history cleared.');
        }}
      />
    </Card>
  );
}

/** Two taps to confirm, so there is no blocking dialog. */
function Confirm({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const C = useTheme();
  const s = styles(C);
  const [armed, setArmed] = useState(false);
  return (
    <Pressable
      style={s.danger}
      onPress={() => {
        if (armed) {
          onConfirm();
          setArmed(false);
        } else {
          setArmed(true);
          setTimeout(() => setArmed(false), 3000);
        }
      }}
    >
      <Text style={[s.dangerText, armed && { color: C.accent }]}>{armed ? 'Tap again to confirm' : label}</Text>
    </Pressable>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
    column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.page },
    intro: { fontFamily: FONT, color: C.dim, fontSize: 13.5, lineHeight: 19, paddingHorizontal: 4 },
    groupTitle: { fontFamily: FONT, color: C.faint, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 6, marginTop: 8, marginBottom: -12 },
    card: { backgroundColor: C.surface, borderRadius: 14, padding: 14, gap: 10 },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    cardTitle: { fontFamily: FONT, color: C.text, fontSize: 15.5 },
    hint: { fontFamily: FONT, color: C.faint, fontSize: 12.5, lineHeight: 18 },
    value: { fontFamily: FONT, color: C.accent, fontSize: 14 },
    ticks: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 2 },
    tick: { fontFamily: FONT, color: C.faint, fontSize: 11 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: C.surface2,
    },
    chipOn: { backgroundColor: C.accent },
    chipText: { fontFamily: FONT, color: C.text, fontSize: 13.5 },
    inputBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface2, borderRadius: 11, paddingLeft: 11, paddingRight: 6, height: 42 },
    input: { flex: 1, fontFamily: FONT, color: C.text, fontSize: 15, paddingVertical: 0, height: 42 },
    addBtn: { backgroundColor: C.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
    addText: { fontFamily: FONT, color: C.onAccent, fontSize: 13.5 },
    track: { height: 6, borderRadius: 3, backgroundColor: C.surface2, overflow: 'hidden' },
    fill: { height: 6, borderRadius: 3, backgroundColor: C.accent },
    link: { fontFamily: FONT, color: C.accent, fontSize: 13.5 },
    logRow: { gap: 2 },
    logType: { fontFamily: FONT, color: C.text, fontSize: 13 },
    logTitle: { fontFamily: FONT, color: C.dim, fontSize: 13 },
    logChanges: { fontFamily: FONT, color: C.faint, fontSize: 12 },
    danger: { backgroundColor: C.surface2, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
    dangerText: { fontFamily: FONT, color: C.text, fontSize: 14.5 },
  }),
);
