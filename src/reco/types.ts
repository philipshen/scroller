export type StoryKind = 'story' | 'ask' | 'show' | 'launch' | 'job';

export type Story = {
  id: string;
  title: string;
  url: string | null;
  domain: string | null;
  points: number;
  comments: number;
  author: string;
  /** Unix seconds */
  time: number;
  /** HTML body for Ask HN / text posts */
  text: string | null;
  kind: StoryKind;
  /** Position on the real HN front page (topstories), 1-based, if it is there */
  hnRank?: number;
};

/** What the user did with a card. Each maps to a reward in [-1, 1]. */
export type SignalType =
  | 'like'
  | 'unlike'
  | 'save'
  | 'open'
  | 'comments'
  | 'hide'
  | 'linger'
  /** Read most of an article inline */
  | 'read'
  | 'skip'
  | 'seed';

export type FeedMode = 'forYou' | 'top' | 'new';

export type Settings = {
  /** forYou = recommender on; top / new = plain HN order, recommender off */
  mode: FeedMode;
  /** 0..1 — share of For You slots picked from outside your usual interests ("Fresh content": n out of 10) */
  discovery: number;
  /** 0..1 — how much HN votes count against your taste */
  popularity: number;
  /** Candidate pool window */
  windowHours: 24 | 48 | 72 | 168;
  minPoints: number;
  learningSpeed: 'slow' | 'normal' | 'fast';
  /** How fast old interests fade */
  memory: 'short' | 'normal' | 'long';
  /** Words or domains that never show up */
  muted: string[];
  /** HN users whose stories and comments never show up */
  blocked: string[];
  /** Ids of stories and comments you reported: hidden too */
  reported: string[];
  /** Max cards in a row from the same site */
  diversity: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  mode: 'forYou',
  discovery: 0.1,
  popularity: 0.3,
  windowHours: 48,
  minPoints: 5,
  learningSpeed: 'normal',
  memory: 'normal',
  muted: [],
  blocked: [],
  reported: [],
  diversity: true,
};

/** 'saved': opened from the Saved list, not from the feed */
export type ReasonKind = 'taste' | 'discovery' | 'popular' | 'hn' | 'new' | 'saved';

export type Reason = {
  kind: ReasonKind;
  /** HN front-page position, for the HN Top tab */
  rank?: number;
  /** Human labels of the features that pushed this card up */
  because: string[];
};

export type FeedItem = { story: Story; reason: Reason };
