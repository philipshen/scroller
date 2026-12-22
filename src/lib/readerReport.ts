/**
 * Reader view problems -> GitHub issues. There is no server to send reports
 * to, so the app opens a pre-filled "new issue" page on GitHub; the user
 * submits it (a GitHub account is needed). Failures the app notices by itself
 * are kept on the phone (the last 50) and go into "Report a problem" (About).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

/** The app's GitHub repository (owner/name), where issues go. */
export const REPO = 'philipshen/scroller';

const KEY = 'hnscroll.readerFailures.v1';
const KEEP = 50;
/** GitHub's form takes long links, but keep well under browser limits. */
const MAX_BODY = 6000;

export type Failure = { id: string; url: string; reason: string; at: number };

let recent: Failure[] | null = null;

async function load(): Promise<Failure[]> {
  if (recent) return recent;
  try {
    recent = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Failure[];
  } catch {
    recent = [];
  }
  return recent;
}

/** A story the reader view could not read. Kept on the phone for "Report a problem". */
export function noteFailure(f: Omit<Failure, 'at'>) {
  console.warn(`[reader] ${f.reason} ${f.url}`);
  void load().then((list) => {
    recent = [{ ...f, at: Date.now() }, ...list.filter((x) => x.id !== f.id)].slice(0, KEEP);
    AsyncStorage.setItem(KEY, JSON.stringify(recent)).catch(() => {});
  });
}

export async function recentFailures(): Promise<Failure[]> {
  return load();
}

export function device(): string {
  return `Scroller ${Constants.expoConfig?.version ?? ''} · ${Platform.OS} ${String(Platform.Version)}`;
}

function openIssue(title: string, body: string, labels: string[]) {
  const q = new URLSearchParams({ title, body: body.slice(0, MAX_BODY), labels: labels.join(',') });
  Linking.openURL(`https://github.com/${REPO}/issues/new?${q}`).catch(() => {});
}

/** "Reader view look wrong? Report it." on a story. */
export function reportStory(s: { id: string; url: string; title: string }) {
  let host = s.url;
  try {
    host = new URL(s.url).hostname.replace(/^www\./, '');
  } catch {}
  openIssue(
    `Reader view: ${host}`,
    [
      `**Story:** ${s.title}`,
      `**Link:** ${s.url}`,
      `**HN:** https://news.ycombinator.com/item?id=${s.id}`,
      '',
      '**What looks wrong?**',
      '',
      '',
      '---',
      device(),
    ].join('\n'),
    ['reader-view'],
  );
}

/** A report on GitHub's own page: what the user wrote, with the recent failures attached. */
export async function reportProblem(text = '') {
  const list = await load();
  const lines = list.slice(0, 25).map((f) => `- ${f.reason}: ${f.url} (HN ${f.id}, ${new Date(f.at).toISOString().slice(0, 10)})`);
  openIssue(
    text ? text.split('\n')[0].slice(0, 80) : 'Problem: ',
    ['**What happened?**', '', text, ...(lines.length ? ['', '**Stories the reader could not read lately:**', ...lines] : []), '', '---', device()].join('\n'),
    [],
  );
}
