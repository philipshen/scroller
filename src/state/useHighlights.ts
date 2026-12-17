import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useMemo } from 'react';
import { Share } from 'react-native';
import { askText, showMenu } from '../components/ActionMenu';
import { toast } from '../components/Toast';
import { hnItemUrl } from '../lib/hn';
import { readwise } from '../lib/readwise';
import type { Story } from '../reco/types';
import { useStore, type Highlight } from './store';

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/**
 * Highlights in one story: long-press a paragraph for the options (highlight,
 * highlight with a note, copy, share). With Readwise connected, highlights
 * and their notes go to Readwise too, and removing one removes it there.
 */
export function useHighlights(story: Story, author: string | null) {
  const store = useStore();
  const items = store.highlights[story.id]?.items;
  const marks = useMemo(() => new Map((items ?? []).map((h) => [h.block, h])), [items]);
  const token = store.readwise;

  const send = async (h: Highlight) => {
    if (!token) return;
    try {
      const rw = await readwise.highlight(token, story, author, h);
      if (rw) store.updateHighlight(story.id, h.id, { rw });
    } catch (e) {
      toast(`Readwise: ${(e as Error).message}`);
    }
  };

  const add = (block: number, text: string, note?: string) => {
    const h: Highlight = { id: newId(), block, text, note: note || undefined, at: Date.now() };
    store.addHighlight(story, author, h);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    toast(`${note ? 'Highlighted with a note.' : 'Highlighted.'}${token ? ' Sent to Readwise.' : ''}`);
    void send(h);
  };

  const editNote = async (h: Highlight) => {
    const note = await askText({ title: h.note ? 'Edit note' : 'Add a note', message: h.text.slice(0, 140), initial: h.note, placeholder: 'Your note' });
    if (note === null) return;
    store.updateHighlight(story.id, h.id, { note: note || undefined });
    if (!token) return;
    if (h.rw) readwise.highlightNote(token, h.rw, note).catch((e: Error) => toast(`Readwise: ${e.message}`));
    else void send({ ...h, note });
  };

  const remove = (h: Highlight) => {
    store.removeHighlight(story.id, h.id);
    if (token && h.rw) readwise.highlightDelete(token, h.rw).catch((e: Error) => toast(`Readwise: ${e.message}`));
    toast('Highlight removed.', {
      label: 'Undo',
      onPress: () => {
        const back = { ...h, rw: undefined };
        store.addHighlight(story, author, back);
        void send(back);
      },
    });
  };

  const copy = (text: string) => Clipboard.setStringAsync(text).then(() => toast('Copied.'));
  const share = (text: string) => Share.share({ message: `“${text}”\n\n${story.title}\n${story.url ?? hnItemUrl(story.id)}` }).catch(() => {});

  /** Long-press on paragraph `block`. */
  const onLongPressBlock = (block: number, text: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const h = marks.get(block);
    const excerpt = text.length > 120 ? `${text.slice(0, 117)}…` : text;
    showMenu({
      title: excerpt,
      options: h
        ? [
            { label: h.note ? 'Edit note' : 'Add a note', onPress: () => void editNote(h) },
            { label: 'Remove highlight', destructive: true, onPress: () => remove(h) },
            { label: 'Copy', onPress: () => void copy(text) },
            { label: 'Share quote', onPress: () => void share(text) },
          ]
        : [
            { label: 'Highlight', onPress: () => add(block, text) },
            {
              label: 'Highlight with a note',
              onPress: async () => {
                const note = await askText({ title: 'Add a note', message: excerpt, placeholder: 'Your note' });
                if (note !== null) add(block, text, note);
              },
            },
            { label: 'Copy', onPress: () => void copy(text) },
            { label: 'Share quote', onPress: () => void share(text) },
          ],
    });
  };

  return { marks, onLongPressBlock };
}
