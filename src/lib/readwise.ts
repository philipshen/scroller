/**
 * Readwise, straight from the phone: saves go to Reader ("Later"), highlights
 * (with notes) to Readwise. The user's access token stays on the device and
 * is only sent to readwise.io.
 */
import type { Story } from '../reco/types';
import { hnItemUrl } from './hn';
import { fetchWithin } from './net';

/** Where users find their access token. */
export const READWISE_TOKEN_URL = 'https://readwise.io/access_token';

const API = 'https://readwise.io/api';
const TIMEOUT_MS = 15_000;

/** An error the screens show, with the HTTP status (401: bad token, 429: busy). */
function fail(message: string, status: number, extra: object = {}): never {
  throw Object.assign(new Error(message), { status, ...extra });
}

const clip = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : undefined);

async function call(token: string, path: string, init: { method?: string; body?: object } = {}): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(token.trim())) fail('Add your Readwise access token first.', 401);
  let r: Response;
  try {
    r = await fetchWithin(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Token ${token.trim()}`, 'content-type': 'application/json' },
      body: init.body ? JSON.stringify(init.body) : undefined,
      timeoutMs: TIMEOUT_MS,
    });
  } catch {
    fail('Could not reach Readwise.', 502);
  }
  if (r.status === 401 || r.status === 403) fail('Readwise did not accept this token.', 401);
  if (r.status === 429) fail('Readwise is busy. Try again in a minute.', 429, { retryAfter: Number(r.headers.get('retry-after')) || 60 });
  return r;
}

export type HighlightIn = { text: string; note?: string; at: number };

export const readwise = {
  check: async (token: string): Promise<{ ok: true }> => {
    const r = await call(token, '/v2/auth/');
    if (r.status !== 204) fail('Readwise did not accept this token.', 401);
    return { ok: true };
  },

  /** Save a story to Reader's "Later". Returns the Reader document id. */
  save: async (token: string, s: Story): Promise<string> => {
    const discussion = hnItemUrl(s.id);
    const r = await call(token, '/v3/save/', {
      method: 'POST',
      body: {
        url: s.url ?? discussion,
        title: clip(s.title, 500),
        notes: `Hacker News discussion (${s.points} points, ${s.comments} comments): ${discussion}`,
        tags: ['hacker-news'],
        location: 'later',
        saved_using: 'Scroller',
      },
    });
    if (r.status !== 200 && r.status !== 201) fail(`Readwise error ${r.status}.`, 502);
    const doc = (await r.json()) as { id?: string };
    return doc.id ?? '';
  },

  /** A highlight (with its note) into Readwise. Returns the Readwise highlight id. */
  highlight: async (token: string, s: Story, author: string | null, h: HighlightIn): Promise<number | null> => {
    const r = await call(token, '/v2/highlights/', {
      method: 'POST',
      body: {
        highlights: [
          {
            text: h.text.slice(0, 8000),
            title: clip(s.title, 500),
            author: clip(author ?? s.domain ?? s.author, 300),
            source_url: s.url ?? hnItemUrl(s.id),
            source_type: 'hn_scroll',
            category: 'articles',
            note: clip(h.note, 8000),
            highlighted_at: new Date(h.at).toISOString(),
          },
        ],
      },
    });
    if (r.status !== 200 && r.status !== 201) fail(`Readwise error ${r.status}.`, 502);
    // One "book" per source; its modified_highlights holds the new highlight's id.
    const books = (await r.json()) as { modified_highlights?: number[] }[];
    return books.flatMap((b) => b.modified_highlights ?? []).pop() ?? null;
  },

  highlightNote: async (token: string, id: number, note: string): Promise<{ ok: true }> => {
    const r = await call(token, `/v2/highlights/${id}/`, { method: 'PATCH', body: { note: note.slice(0, 8000) } });
    if (!r.ok && r.status !== 404) fail(`Readwise error ${r.status}.`, 502);
    return { ok: true };
  },

  highlightDelete: async (token: string, id: number): Promise<{ ok: true }> => {
    const r = await call(token, `/v2/highlights/${id}/`, { method: 'DELETE' });
    // Already gone in Readwise: fine.
    if (!r.ok && r.status !== 404) fail(`Readwise error ${r.status}.`, 502);
    return { ok: true };
  },
};
