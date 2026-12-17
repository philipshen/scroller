import type { Story } from '../reco/types';

/**
 * Stories the app has shown this session, by id. A screen opened by id (the
 * comments sheet) reads its story from here instead of fetching it again.
 */
const stories = new Map<string, Story>();

export function rememberStory(story: Story) {
  stories.set(story.id, story);
}

export function recallStory(id: string): Story | undefined {
  return stories.get(id);
}
