/**
 * Paywall awareness (never circumvention). The server reports what a page
 * says about itself; the app warns when a story is paywalled and you have
 * not signed in to that site, and reads it with your own login when you have.
 *
 *  - 'locked':  the page marks the article as not free (schema.org
 *               isAccessibleForFree: false, or a locked content tier), or shows
 *               a subscriber-only wall (Substack, Medium, LWN).
 *  - 'metered': free up to a monthly limit (content tier "metered").
 *  - 'likely':  nothing in the page, but the site is known for a paywall.
 */
export type Paywall = 'locked' | 'metered' | 'likely';

/** Sites known for a paywall (most also mark their pages; this catches the rest). */
export const PAYWALL_SITES = [
  'nytimes.com',
  'wsj.com',
  'ft.com',
  'economist.com',
  'bloomberg.com',
  'washingtonpost.com',
  'theatlantic.com',
  'newyorker.com',
  'wired.com',
  'businessinsider.com',
  'theinformation.com',
  'stratechery.com',
  'hbr.org',
  'latimes.com',
  'bostonglobe.com',
  'thetimes.co.uk',
  'telegraph.co.uk',
  'barrons.com',
  'foreignpolicy.com',
  'foreignaffairs.com',
  'newscientist.com',
  'technologyreview.com',
  'seekingalpha.com',
  'theathletic.com',
  'nikkei.com',
  'asia.nikkei.com',
  'scmp.com',
  'spectator.co.uk',
  'haaretz.com',
  'lemonde.fr',
  'spiegel.de',
  'zeit.de',
  'handelsblatt.com',
];

/** "www.nytimes.com" → "nytimes.com". */
export function siteOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** A host belongs to a site: the site itself or any subdomain of it. */
export function onSite(host: string, site: string): boolean {
  return host === site || host.endsWith('.' + site);
}

export function paywallFromDomain(url: string): Paywall | null {
  const host = siteOf(url);
  return host && PAYWALL_SITES.some((s) => onSite(host, s)) ? 'likely' : null;
}

/** Does any JSON-LD object say the content is not free? */
function ldLocked(v: unknown, depth = 0): boolean {
  if (!v || typeof v !== 'object' || depth > 6) return false;
  if (Array.isArray(v)) return v.some((x) => ldLocked(x, depth + 1));
  const o = v as Record<string, unknown>;
  const free = o.isAccessibleForFree;
  if (free === false || (typeof free === 'string' && free.toLowerCase() === 'false')) return true;
  return Object.values(o).some((x) => typeof x === 'object' && ldLocked(x, depth + 1));
}

/** What the page says about itself. Call before Readability changes the document. */
export function paywallFromDocument(doc: Document): Paywall | null {
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      if (ldLocked(JSON.parse(s.textContent ?? ''))) return 'locked';
    } catch {
      // Broken JSON-LD is common; ignore it.
    }
  }
  const tier = doc.querySelector('meta[name="article:content_tier"], meta[property="article:content_tier"]')?.getAttribute('content')?.toLowerCase();
  if (tier === 'locked') return 'locked';
  if (tier === 'metered') return 'metered';
  const text = (doc.body?.textContent ?? '').slice(0, 200_000);
  if (doc.querySelector('.paywall, [data-testid="paywall"]') && /paid subscribers|subscribe to (keep|continue) reading/i.test(text)) return 'locked';
  if (/Member-only story/.test(text) && /medium\.com|Medium/.test(doc.title + text.slice(0, 2000))) return 'locked';
  if (/This article is currently available only to LWN subscribers|subscription required/i.test(text.slice(0, 20000))) return 'locked';
  return null;
}

/** The site to sign in to for a URL: the known paywall site it belongs to, or its host. */
export function paywallSiteFor(url: string): string | null {
  const host = siteOf(url);
  if (!host) return null;
  return PAYWALL_SITES.filter((s) => onSite(host, s)).sort((a, b) => b.length - a.length)[0] ?? host;
}
