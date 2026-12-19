/**
 * Reader extraction shared by the engine's two scripts (see scripts/build-engine.mjs):
 * Mozilla Readability finds the article, lib/blocks flattens it into simple
 * blocks the app renders natively, and lib/paywall marks paywalls. The HTML
 * parser is passed in (DOMParser in the WebView, linkedom in tests).
 */
import { Readability } from '@mozilla/readability';
import type { ABlock, ArticleResult } from '../lib/articleTypes.ts';
import { authorOf } from '../lib/authorPage.ts';
import { blocksFromRoot, readPage } from '../lib/blocks.ts';
import { paywallFromDocument, paywallFromDomain } from '../lib/paywall.ts';
import type { ParseHtml } from '../lib/sites.ts';

/** A parsed page -> a reader view, or the reason it is not one. */
export function extractFromDocument(document: Document, url: string, canFrame: boolean, parse: ParseHtml): ArticleResult {
  // Before Readability: it rewrites the document.
  const paywall = paywallFromDocument(document) ?? paywallFromDomain(url);
  const result = readPage(document, url, canFrame, (d) => new Readability(d, { charThreshold: 400 }).parse(), parse);
  if (result.kind === 'article' || result.kind === 'page') {
    // readPage works on a copy, so the document is still whole here.
    const author = authorOf(document, url, result.kind === 'article' ? result.byline : null);
    if (author) result.author = author;
  }
  return paywall && (result.kind === 'article' || result.kind === 'page') ? { ...result, paywall } : result;
}

/** HTML text -> a reader view. */
export function extractFromHtml(html: string, url: string, canFrame: boolean, parse: ParseHtml): ArticleResult {
  return extractFromDocument(parse(html), url, canFrame, parse);
}

/** An HTML fragment -> blocks. */
export function htmlToBlocks(html: string, base: string, parse: ParseHtml, title = ''): ABlock[] {
  return blocksFromRoot(parse(`<!doctype html><html><body>${html}</body></html>`).body, base, title);
}
