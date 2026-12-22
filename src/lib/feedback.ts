/**
 * Feedback straight to GitHub issues, with a screenshot. There is no server of
 * ours, and a token inside the app would be public (anyone can unpack an app),
 * so the token is the user's own: pasted once, kept in the phone's Keychain or
 * Keystore, and sent only to api.github.com. Without one, feedback opens
 * GitHub's own pre-filled page (lib/readerReport).
 */
import * as SecureStore from 'expo-secure-store';
import { fetchWithin } from './net';
import { device, REPO } from './readerReport';

const TOKEN_KEY = 'github-feedback-token';
const API = `https://api.github.com/repos/${REPO}`;
/** GitHub's API cannot attach a picture to an issue: pictures go on this branch, and the issue links to them. */
const BRANCH = 'feedback-screenshots';

/** GitHub's new-token page, filled in. The repository itself must be picked by hand. */
export const GITHUB_TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: 'Scroller feedback',
  description: 'Lets the Scroller app on my phone open issues with screenshots.',
  target_name: REPO.split('/')[0],
  expires_in: '366',
  issues: 'write',
  contents: 'write',
})}`;

/** The screen when the phone was shaken: a JPEG in base64, and which screen it was. */
export type Shot = { jpeg: string; screen: string };
let shot: Shot | null = null;
export const setShot = (s: Shot | null) => {
  shot = s;
};
export const currentShot = () => shot;

export const feedbackToken = () => SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
export const forgetToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);

function fail(message: string, status: number): never {
  throw Object.assign(new Error(message), { status });
}

async function call<T>(token: string, path: string, init: { method?: string; body?: object } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetchWithin(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'content-type': 'application/json',
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      timeoutMs: 30_000,
    });
  } catch {
    fail('Could not reach GitHub.', 0);
  }
  if (r.status === 401) fail('GitHub did not accept this token. It may have expired.', 401);
  if (r.status === 403) fail('This token may not do that. It needs Issues and Contents: read and write.', 403);
  if (!r.ok) fail(`GitHub error ${r.status}.`, r.status);
  return (await r.json()) as T;
}

/** Check a pasted token, then keep it. */
export async function connectToken(raw: string): Promise<string> {
  const token = raw.trim();
  if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) fail('That does not look like a GitHub token.', 401);
  const repo = await call<{ permissions?: { push?: boolean } }>(token, '');
  if (!repo.permissions?.push) fail(`This token cannot write to ${REPO}.`, 403);
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  return token;
}

async function upload(token: string, jpeg: string): Promise<string> {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const put = () =>
    call<{ content: { download_url: string } }>(token, `/contents/screenshots/${name}`, {
      method: 'PUT',
      body: { message: `Feedback screenshot ${name}`, content: jpeg, branch: BRANCH },
    });
  try {
    return (await put()).content.download_url;
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e;
  }
  // The first screenshot: the branch is not there yet.
  const { default_branch } = await call<{ default_branch: string }>(token, '');
  const head = await call<{ object: { sha: string } }>(token, `/git/ref/heads/${default_branch}`);
  await call(token, '/git/refs', { method: 'POST', body: { ref: `refs/heads/${BRANCH}`, sha: head.object.sha } });
  return (await put()).content.download_url;
}

/** Open the issue. Returns its number and link. */
export async function sendFeedback(token: string, text: string, picture: Shot | null): Promise<{ number: number; url: string }> {
  const image = picture ? await upload(token, picture.jpeg) : null;
  const body = [
    text,
    ...(image ? ['', `<img src="${image}" width="320" alt="Screenshot">`] : []),
    '',
    '---',
    `${device()}${picture ? ` · \`${picture.screen}\`` : ''}`,
  ].join('\n');
  const issue = await call<{ number: number; html_url: string }>(token, '/issues', {
    method: 'POST',
    body: { title: text.split('\n')[0].slice(0, 80), body, labels: ['feedback'] },
  });
  return { number: issue.number, url: issue.html_url };
}
