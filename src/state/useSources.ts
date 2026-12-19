import { useEffect, useState } from 'react';
import type { Story } from '../reco/types';
import { currentPool, fetchThread, searchStories } from '../lib/hn';
import { getJson } from '../lib/net';
import { commentSources, paperId, rankSources, relatedStories, sourceQuery, type Source } from '../lib/sources';

async function lookupPaper(doi: string): Promise<Source[]> {
  const url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&query=' + encodeURIComponent('DOI:' + doi);
  const data = await getJson<{ resultList: { result: { doi: string; pmcid: string; title: string; inPMC: string }[] } }>(url);
  if (!data) throw new Error('Paper lookup unavailable');
  const hit = data.resultList.result.find(
    (r) => r.doi?.toLowerCase() === doi.toLowerCase() && /^PMC\d+$/.test(r.pmcid) && r.inPMC === 'Y',
  );
  return hit
    ? [
        {
          url: 'https://pmc.ncbi.nlm.nih.gov/articles/' + hit.pmcid + '/',
          title: hit.title,
          label: 'Same DOI · PubMed Central',
          score: 110,
        },
      ]
    : [];
}

type Result = { id: string; sources: Source[]; pending: boolean; failed: boolean };
const recent = new Map<string, { at: number; result: Result }>();

export function useSources(story: Story, enabled: boolean) {
  const [state, setState] = useState<Result>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const cached = recent.get(story.id);
    let active = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      if (cached && Date.now() - cached.at < 180000) {
        setState(cached.result);
        return;
      }
      const candidates = relatedStories(story, currentPool());
      const query = sourceQuery(story.title);
      const doi = paperId(story.url ?? '');
      const jobs: Promise<Source[]>[] = [];
      if (story.comments) jobs.push(fetchThread(story.id).then((t) => commentSources(story, t.comments)));
      if (query.includes(' ')) jobs.push(searchStories(query, 'relevance', ctrl.signal).then((pool) => relatedStories(story, pool)));
      if (doi) jobs.push(lookupPaper(doi));
      let left = jobs.length,
        failed = false;
      function update() {
        if (!active) return;
        const result = { id: story.id, sources: rankSources(story, candidates), pending: left > 0, failed };
        setState(result);
        if (!left && !failed) {
          if (recent.size >= 60) recent.delete(recent.keys().next().value!);
          recent.set(story.id, { at: Date.now(), result });
        }
      }
      update();
      for (const job of jobs)
        job
          .then((found) => candidates.push(...found))
          .catch(() => {
            failed = true;
          })
          .finally(() => {
            left--;
            update();
          });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [story, enabled, attempt]);
  const result = state?.id === story.id ? state : null;
  return {
    sources: result?.sources ?? [],
    pending: result?.pending ?? enabled,
    failed: result?.failed ?? false,
    retry: () => {
      recent.delete(story.id);
      retry((a) => a + 1);
    },
  };
}
