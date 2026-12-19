/** Reader view results: made by the reader engine (src/engine), shown by the app. */

import type { AuthorHint } from './authorPage';
import type { Paywall } from './paywall';

export type ASpan = { text: string; b?: true; i?: true; code?: true; href?: string };

export type ABlock =
  | { t: 'h'; level: number; spans: ASpan[] }
  | { t: 'p'; spans: ASpan[] }
  | { t: 'quote'; spans: ASpan[] }
  | { t: 'li'; ordered: boolean; n: number; depth: number; spans: ASpan[] }
  | { t: 'pre'; text: string }
  | { t: 'img'; src: string; alt: string; caption?: string; ratio?: number }
  | { t: 'hr' };

export type ArticleResult =
  | {
      kind: 'article';
      url: string;
      title: string;
      byline: string | null;
      /** Who wrote it, as far as the page itself says (see lib/authorPage) */
      author?: AuthorHint;
      siteName: string | null;
      leadImage: string | null;
      excerpt: string;
      words: number;
      minutes: number;
      blocks: ABlock[];
      /** The site has a paywall (see lib/paywall) */
      paywall?: Paywall;
      /** The PDF this came from (a PDF, or an arXiv paper): the "View PDF" button opens it */
      pdfUrl?: string;
    }
  /** A social post (X, Bluesky, Mastodon): its author and text are the story; it has no headline of its own. */
  | {
      kind: 'post';
      url: string;
      network: 'x' | 'bluesky' | 'mastodon';
      author: string;
      handle: string;
      avatar: string | null;
      /** Plain text, paragraphs separated by blank lines */
      text: string;
      /** Unix seconds */
      time: number | null;
      images: { src: string; ratio?: number }[];
      likes: number | null;
      replies: number | null;
      quote: { author: string; handle: string; text: string } | null;
    }
  /** Embeddable video (YouTube, Vimeo) */
  | { kind: 'video'; url: string; embedUrl: string; thumbnail: string | null }
  | { kind: 'pdf'; url: string }
  /** Could not make a reader view. `frameable` = the site allows an iframe. */
  | { kind: 'page'; url: string; frameable: boolean; reason: string; leadImage: string | null; excerpt: string | null; paywall?: Paywall; author?: AuthorHint };
