/**
 * The reader engine's parser: runs in one long-lived hidden WebView
 * (components/EngineHost), never on the app's JavaScript thread, so reading a
 * page never stalls scrolling. The app fetches pages itself and hands the
 * text (or a PDF's bytes) over; this turns it into a reader view.
 *
 *   window.__engine.run(id, job)  ->  postMessage({ id, ok, result | error })
 */
import { arxivAbsToArticle, readmeToArticle, type GithubTarget } from '../lib/sites.ts';
import type { ArticleResult } from '../lib/articleTypes.ts';
import { readAuthorPage, type AuthorPage } from '../lib/authorPage.ts';
import { extractFromHtml } from './core.ts';
import { pdfToArticle } from './pdf.ts';

export type EngineJob =
  | { kind: 'page'; html: string; url: string; canFrame: boolean }
  | { kind: 'readme'; html: string; target: GithubTarget; url: string }
  | { kind: 'arxivAbs'; html: string; id: string; url: string }
  | { kind: 'pdf'; base64: string; url: string }
  /** A page about a person (lib/authorPage). `name` null: whoever the site says it belongs to. */
  | { kind: 'author'; html: string; url: string; name: string | null };

/** What a job answers: an author page's facts, or a reader view. */
export type EngineAnswer<J extends EngineJob = EngineJob> = J extends { kind: 'author' } ? AuthorPage : ArticleResult;

type RN = { postMessage: (s: string) => void };
const post = (m: object) => (window as unknown as { ReactNativeWebView: RN }).ReactNativeWebView.postMessage(JSON.stringify(m));

// DOMParser builds documents without loading their images or running their scripts.
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

function bytesOf(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const PDF_MS = 20_000;

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function run(job: EngineJob): Promise<EngineAnswer | null> {
  switch (job.kind) {
    case 'page':
      return extractFromHtml(job.html, job.url, job.canFrame, parse);
    case 'readme':
      return readmeToArticle(job.html, job.target, job.url, parse);
    case 'arxivAbs':
      return arxivAbsToArticle(job.html, job.id, job.url, parse);
    case 'pdf':
      // pdf.js can hang on a damaged file: give up, and the app shows the PDF itself.
      return within(pdfToArticle(bytesOf(job.base64), job.url), PDF_MS);
    case 'author':
      return readAuthorPage(parse(job.html), job.url, job.name);
  }
}

(window as unknown as { __engine: object }).__engine = {
  run: (id: number, job: EngineJob) => {
    run(job).then(
      (result) => post({ id, ok: true, result }),
      (e: unknown) => post({ id, ok: false, error: String((e as Error)?.message ?? e) }),
    );
  },
};
post({ ready: true });
