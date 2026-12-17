import Constants from 'expo-constants';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Group, Note, Row } from '../components/ListRows';
import { REPO, reportProblem } from '../lib/readerReport';
import { COLUMN, FONT, themed, useTheme, type Palette } from '../theme';

const AUTHOR = {
  email: 'philipshen13@gmail.com',
  x: 'thicc_cheney',
};

/** Open a link; on the phone, try the app first (`app`), then the web page. */
async function open(web: string, app?: string) {
  if (app) {
    try {
      await Linking.openURL(app);
      return;
    } catch {
      // The app is not installed: use the web page.
    }
  }
  await Linking.openURL(web).catch(() => {});
}

/** What the app is, how it treats your data, and who made it. */
export default function AboutScreen() {
  const C = useTheme();
  const s = styles(C);
  const insets = useSafeAreaInsets();
  const version = Constants.expoConfig?.version;
  return (
    <View style={s.root}>
      <ScrollView style={s.column} contentContainerStyle={{ padding: 16, paddingTop: 20, paddingBottom: insets.bottom + 40, gap: 26 }}>
        <View style={s.head}>
          <View style={s.logo}>
            <Text style={s.logoText}>Y</Text>
          </View>
          <Text style={s.name}>Scroller</Text>
          <Text style={s.version}>for Hacker News{version ? ` · Version ${version}` : ''}</Text>
        </View>

        <Group title="Vibe coded with ❤️ by Phil" caps={false}>
          <Note title="Fully private">
            There is literally no backend. The app gets everything straight from Hacker News, and integrations (like Readwise) run entirely on this phone.
            Your history, likes, saves, and highlights are stored on the phone, and deleted when you delete the app.
          </Note>
          <Note title="Open source">The code is public. Read it, fork it, or send a fix.</Note>
          <Row icon="logo-github" label="Source code" detail="GitHub" onPress={() => open(`https://github.com/${REPO}`)} external />
          <Note title="Free forever" last>
            The app costs nothing to run, so it is free to use.
          </Note>
        </Group>

        <Group title="About Phil" caps={false}>
          <Row icon="mail" label={AUTHOR.email} onPress={() => open(`mailto:${AUTHOR.email}`)} external />
          <Row
            icon="logo-x"
            label={`@${AUTHOR.x}`}
            detail="X"
            onPress={() => open(`https://x.com/${AUTHOR.x}`, `twitter://user?screen_name=${AUTHOR.x}`)}
            external
            last
          />
        </Group>

        <Group>
          {/* A pre-filled GitHub issue, with the stories the reader could not read lately. */}
          <Row icon="bug" tint="#ff453a" label="Report a problem" detail="GitHub" onPress={() => void reportProblem()} external last />
        </Group>

        <Text style={s.fine}>Not affiliated with Y Combinator or Hacker News.</Text>
      </ScrollView>
    </View>
  );
}

const styles = themed((C: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
    column: { flex: 1, width: '100%', maxWidth: COLUMN, backgroundColor: C.page },
    head: { alignItems: 'center', gap: 6 },
    logo: { width: 64, height: 64, borderRadius: 15, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
    logoText: { fontFamily: FONT, color: '#fff', fontSize: 32, fontWeight: '700' },
    name: { fontFamily: FONT, color: C.text, fontSize: 20, fontWeight: '700' },
    version: { fontFamily: FONT, color: C.dim, fontSize: 13 },
    fine: { fontFamily: FONT, color: C.faint, fontSize: 12, textAlign: 'center' },
  }),
);
