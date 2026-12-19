# Scroller

**Scroller for Hacker News** (App Store name; "Scroller" under the icon). Hacker News as a news feed you read in place: big titles, the article itself inline
(reader view), native comment sheets, real HN upvotes and comments, saves on the phone, and a small
on-device recommender you can see and control. An Expo app for iOS and Android.

**Zero backend.** There is no server. The phone talks straight to Hacker News, the sites
you read, and Readwise (a phone app has no CORS limits). Everything you do stays on the phone.

## Run it

```sh
npm install
npx expo start          # scan the QR code with Expo Go, or press i / a
npm test                # recommender, parsers, reader engine, HN page tests (Node test runner)
npx tsc --noEmit && npx expo lint
npm run build:engine    # after changing src/engine or the parsers it bundles (npm test checks it is current)
```

## Reader view, on the phone

The app fetches each story's page itself and turns it into simple blocks it renders natively
(`src/lib/article.ts`). Order:

1. **Kept on the phone** from before (`lib/storage`: `articles/` in the app's cache folder, 7 days).
2. **Site readers:** YouTube/Vimeo embeds; X, Bluesky, and Mastodon posts (`lib/social`, public JSON APIs);
   GitHub READMEs (GitHub API, 60 requests/hour per phone); arXiv papers (the HTML version, else the abstract).
3. **The page's HTML** (Wayback links read the raw snapshot), parsed by the **reader engine**. PDFs (up to 12 MB)
   become text the same way.
4. If that found no article (bot walls, JavaScript-only sites), or the site has a paywall: a **full browser visit**
   in a hidden WebView (`DeviceReaderHost`), with the user's own logins; the longer read wins.
5. Otherwise the page's picture and summary, a "Read on <site>" button, and the comments.

**The reader engine** (`src/engine`) is Mozilla Readability + our block builder (`lib/blocks`) + the site parsers
(`lib/sites`) + pdf.js (`unpdf`) + paywall detection (`lib/paywall`), bundled by esbuild
(`scripts/build-engine.mjs`) into two scripts in `src/lib/engineScripts.generated.ts`:

- `PARSE_JS` runs in one long-lived hidden WebView (`EngineHost`, queue in `lib/engine`). The app hands it page
  text or PDF bytes; it never loads anything itself. Parsing runs off the app's JavaScript thread, so it never
  stalls scrolling (about 25 ms for a long page, about 110 ms for a 15-page paper, in WebKit).
- `LIVE_JS` is injected into pages the hidden browser visit loads. It waits out "checking your browser" pages.

The parsers take the HTML parser as an argument: `DOMParser` in the WebView, `linkedom` in the Node tests.

**Precache** (`lib/precache`): a background task (`expo-background-task`, about hourly when the system allows;
on iOS often overnight, physical devices only) fetches the top stories' HTML into `raw/`, so opening one only
parses it. While you scroll, the next eight stories are fetched the same way. The engine needs a WebView, which
does not run in the background, so parsing waits until the story opens.

**PDFs:** the reader shows the text; the floating "View PDF" button opens the PDF itself (a sheet on iOS; the
browser or a PDF app on Android). arXiv papers get the same button.

## Accounts

- **Hacker News** (`lib/hnAccount`): HN has no write API, so the app does what the website does: log in (HN sets
  its `user` cookie, which stays in the phone's own cookie store), read the item page for the per-item `auth` /
  `hmac` tokens, follow the vote/fave links, post the comment form. The app never stores the password; logging out
  follows HN's logout link.
- **Readwise** (`lib/readwise`): saves go to Reader's Later list (tag `hacker-news`), highlights and notes to the
  v2 highlights API. The access token stays on the phone and goes only to readwise.io.

## Data

| Source | Used for |
| --- | --- |
| `hn.algolia.com/api/v1/search_by_date` | Candidate pool: every story in the time window, in 12-hour slices (max 1000 hits per request) |
| `hn.algolia.com/api/v1/items/:id` | Whole comment tree in one request |
| `hn.algolia.com/api/v1/search`, `search_by_date` | The Search tab |
| `hacker-news.firebaseio.com/v0/topstories.json` | Real front-page order for the **Top** tab |
| `hacker-news.firebaseio.com/v0/item/:id.json` | HN's rank order of top-level comments (`kids`); a story by id (links to HN discussions) |

None of them needs a key. Favicons come from `icons.duckduckgo.com`.

## The recommender (`src/reco/`)

- **Features** (`features.ts`): title words (stopwords removed, plurals folded), the domain, and the post kind (Show/Ask/Launch HN).
- **Model** (`model.ts`): weighted online logistic regression. Each signal has a reward:

  | Signal | Reward |
  | --- | --- |
  | Upvote / unvote | +1 / −0.7 |
  | Save | +0.8 |
  | Expand the article / open original | +0.6 |
  | Open comments | +0.5 |
  | Read most of an expanded article | +0.9 |
  | Stay > 8 s (no other action) | +0.3 |
  | Scroll past in < 1.5 s (no other action) | −0.25 |
  | Not for me | −1 |

  A positive reward moves the item's feature weights up by `lr · r · (1 − p)`, a negative one down by `lr · |r| · p`, so the step shrinks when the model already agrees. All weights decay a little after each signal (the **Memory** setting).
- **Ranking** (`rank.ts`), For You only:
  `score = w · affinity_percentile + (1 − w) · hn_popularity_percentile`, where
  `w = calibration × (1 − popularity_pull)`. Popularity is the HN formula `(points − 1)^0.8 / (age_h + 2)^1.8`.
  With probability **Discovery**, a slot instead goes to a below-median-affinity story, weighted toward popular ones.
  **Variety** blocks the same site twice in a row.
- **Cold start**: `calibration = 1 − exp(−evidence / 12)`, where evidence is the sum of |reward| (onboarding topics count half, max 3).
  While calibration is low, the feed leans on HN popularity, and Discovery stays at least `35% × (1 − calibration)`.
  The settings screen also shows a **prediction check**: how often the model guessed the direction of your last 40 reactions before learning from them (50% = guessing).
- The **Trending** row shows the most distinctive title words in the pool (HN weight × rarity). Tapping one (or any
  `#tag` on a story) filters the feed to that topic.
- Only the current story and the next two are fixed. Every signal re-ranks the rest of the queue, so a like changes what comes next right away.

## Recommender settings (`/settings`)

A few knobs for the For You tab (Top and New are always HN's own order):

- **Fresh content** (slider): how many posts out of ten come from outside your usual interests (exploration; default 1).
  While the model is still calibrating, at least a few are fresh anyway.
- **Popularity weight** (slider: None / Low / Some / High / All): how much HN votes and freshness count against your
  taste (default Some).
- **Minimum points**: hide stories with fewer upvotes (default 5).
- **Muted words & sites**: never shown, in any tab.
- **Boost topics** and **Boost post types** (Show HN, Ask HN, Launch HN, Papers, Blogs, Code, News, Videos, Social
  posts, Jobs; `postType` in `reco/features.ts`): a tap pushes the model toward it; lit up while it already leans that way.
- **You like / You don't like**: what it learned; tap one to make it forget.

Below the settings: calibration (how well it knows you, and how often it guesses your reactions right), the log of
recent signals and what each changed, storage, and resets. Appearance (System / Dark / Light) is a row on Profile.

**Storage.** Bookmarks, likes, highlights, settings, and the model are in AsyncStorage. The Readwise token is in the
Keychain (`expo-secure-store`). Everything else is a cache (`lib/storage`, the app's cache folder): finished
articles, pages fetched ahead of time, authors, summaries, and what you read (one file per day, `state/historyStore`). Together
they stay under 512 MB; the oldest files go first.

## Look and feel

Dark or light only (Settings → Appearance: System / Dark / Light). Colors live in two palettes in `src/theme.ts`;
components read the current one with `useTheme()` and build styles per palette with `themed()`. No gradients.

There is no header: one story fills the screen from the status bar to the tab bar, and nothing of the next one shows.
Every story has the same layout, on the card and open alike: the title at the top (same place, same font), the source
line, the first image, then the text. At the end: an orange rule with the comment count ("12 comments"), then the
whole comment section, on the card and open alike (`InlineComments`: 15 top-level comments at a time,
replies folded, upvotes); "Add a comment" and Reply open a text box in place (the keyboard pushes the story up), or
the HN login when you are not logged in. The next post is the down arrow in the action column.

On a card, a tap focuses the story, wherever it lands, except on a short list of obvious controls: orange links, a
video's play button, the floating buttons (Open project, View on X, Watch on YouTube, View PDF), Sign in on a paywall
note, and "Read on <site>" (the button pages the reader cannot show get; it is the only way to the original). The
site name, Reply, upvotes, View replies, and "Add a comment" work once the story is focused. HN does not publish comment scores, so comments show none. Like HN, comments have no pictures: the name and the text.
Replies are a real tree: each level indented behind a thread line. Five levels down, "Continue this thread →" opens
that comment and its replies on their own screen (`/thread/[id]`), nested from the top again. Plain-text links in titles, posts, comments, and articles are real links (`lib/linkify`); links to HN
discussions open in the app (`lib/openLink`, `/story/[id]` fetches any HN item). Social posts (X, Bluesky, Mastodon;
`lib/social.ts`) have no headline: the author and the post
take the title's place. Show HN posts get a large "Open project" button floating at the bottom, above the tab bar (in-app browser). Posts on X get a "View on X" button in the same place, in X blue; it opens the X app (`twitter://status?id=`) when the phone has it, else x.com. PDFs and arXiv papers get "View PDF" there. Videos (YouTube, Vimeo) are never embedded: their picture and a "Watch on
YouTube" button open the video in its app when the phone has it (`openVideo`), as do video links in text. The meta line under a title reads "site · 4 min read · #3 on HN" (the front-page place in orange, when it has one; no posted time). On focus the bottom fade wipes away top to bottom (300 ms). Images keep their own shape (never cropped; very tall ones show whole in a 0.6-ratio box); SVGs, icons, avatars, and logos are left out, small images keep their own size. On a card, tapping a picture opens the story; in an open story, it shows the picture full screen (`ImageViewer`,
built on react-native-gesture-handler and Reanimated, so gestures run on the UI thread): the picture grows out of its
place, follows your finger 1:1 while the black fades, and flies off the way you throw it (a short drag springs back).
Pinch or double-tap to zoom; while zoomed, a drag moves the picture. The close button shrinks it back into place.

Tap a story to focus it: the same view starts scrolling in place (nothing is swapped or re-mounted, so images never
reload), and it stops fading out at the bottom. Only the down arrow in the action column moves on. On iOS the tab
bar shrinks to a small glass capsule of the same tabs (icons only; `FocusBar`), with a progress bar just above it,
like Instagram; drag it to scrub. The bar measures the article only (it is full at the article's end, before the comment count
and the comments). On Android, whose system tab bar stays, only the progress bar shows. It renders the rest of
the article a moment later, so the tap feels instant. Tap again, or swipe down from the top, to unfocus: it scrolls back
to the top. Focus it again and it glides back to where you left off. The actions (heart = upvote, comments, save,
share) are one fixed column on the right, like Instagram Reels; they stay put while stories swipe past. Below them,
one more button: an arrow that points up while browsing (back to the top with fresh stories, the same as pulling
down at the top) and turns to point down while a story is focused (the next post).

Every button gives a light haptic tick (`components/Pressable`, used everywhere instead of React Native's).

Navigation is the system tab bar (`expo-router/native-tabs`; Liquid Glass on iOS 26): **For You**, **Top**, **New**,
**Profile**, and **Search** apart on the right (`role="search"`; `(tabs)/search`, HN Search through Algolia, by
relevance or newest). The iOS bar floats over the screen; the feed stops above it. All feed tabs share one `seen`
list, so no story shows twice. Comments open in a native sheet (`/comments/[id]`); on wide screens (iPad) they sit in
a panel beside the story.

Profile is a short grouped list: your stats (read, liked, saved, highlights), Accounts (Hacker News, Readwise),
Recommender settings (`/settings`), Saves & likes (`/library`), Appearance, AI summaries, and About (`/about`: fully private,
open source, free forever, and the author's links). Rows come from `components/ListRows`. Each stat opens Saves & likes on that
list: Liked & Saved, Liked, Saved, and Read (what you opened, read, or highlighted), by day, with a search over
titles, sites, authors, links, and your highlights and notes (all on the device). Stories you only scrolled past are
not kept, only their ids, so they never show twice.
Stories open in the same reader (`/story/[id]`).

### Highlights

There is no long-press menu. Highlights made with the old one still show their marker, stay in Readwise, and their
stories are in Saves & likes → Read. Making new highlights waits for native text selection (a development build).

Tap the site or author name under a title to open its home page in a native half sheet (`/site`), drag up for full
height. Comments open in a native half sheet too (`/comments/[id]`).

### Paywalls

The app is paywall-aware; it never gets around a paywall. The reader engine marks a story's paywall (`lib/paywall.ts`):
`locked` or `metered` when the page says so (schema.org `isAccessibleForFree: false`, `article:content_tier`, Substack /
Medium / LWN subscriber walls), `likely` when the site is on a list of known paywall sites. A paywalled story shows a
warning under its title when the app got only part of it.

Every paywalled story is also read in a full browser visit (`DeviceReaderHost`), with whatever login the app has to
that site. If that gets clearly more of the article (more than 1.2 × the words + 100), it wins (`fullOnPhone`) and the
warning goes away. The warning's "Sign in" button opens the site's own page in a web view (`/signin`); it shares cookies
with the hidden browser, so a login there carries over, and "Done" reloads that site's stories. The app keeps no list
of sign-ins and never sees the password.

### About the author

The first button in the action column is the author of the article (not the HN poster): their photo, else their initial,
else a plain person. It is always there, so the column never moves. It opens a native half sheet (`/author/[id]`).

- **Who:** the reader engine reads the page's structured data (schema.org), author tags, and byline
  (`lib/authorPage`). An unsigned post on a personal site gets the site's owner, if the home or About page names one.
- **More about them** (`lib/authorLookup`): at most two pages, only ones the article's site links: the author's page, or
  the home page and its About page. GitHub, Bluesky, Mastodon, YouTube, Vimeo, and HN text posts use their public
  profile instead (`lib/author`). Kept for 7 days. Looked up once a story has been on screen for 0.8 s.
- **Never a search for a name**, so two people with one name are never mixed up. A photo counts only when its alt text or
  the box around it names the author; pictures in comments never do. When unsure, it shows none.
- **Disclaimers:** the AI introduction says it is AI and can be wrong, and sits next to the source's own words. The sheet
  also says that everything on it was found automatically.

### AI summaries, on the phone

Articles of 250 words or more open with a short summary, written by the phone's own model through `expo-ai`
(`lib/localModel`): Apple's on iOS 26 with Apple Intelligence, Gemini Nano on Android phones that have it. No text leaves
the phone and there is no key. Other phones show no summaries, and the setting says why. **Profile → AI summaries**
turns it off (and the author introductions too); on Android it can first offer to download the model.

- One request at a time, only for the story on screen; swiping away cancels it. Summaries are kept (`summaries/`).
- The model reads about 4,000 tokens, so a long article is condensed first (`summaryInput` in `lib/aiText`): the opening
  and the ending whole, and lines spread evenly through the middle.
- The models are small and make mistakes. `cleanAnswer` drops sentences with a name or a number that the article does not
  have, or a "he" or "she" that it never uses. The label on every summary covers the rest.
- A paywalled article the app got only part of is not summarized.
- When you switch a story to another source, the summary and the author are that article's, kept in memory only.
- `expo-ai` is pinned to 0.3.0, which Expo built against SDK 58 (0.4 is built against SDK 59). It needs Android 8 (`minSdkVersion` 26)
  and is not in Expo Go, where the app runs without summaries.
- The iOS simulator can report the model as available and still fail. Test on a phone.

### Safety

Pages are untrusted. The app fetches only public http(s) addresses (`lib/urlSafety`: no local, private, or special
IPv4/IPv6 ranges, checked again after redirects). Results from the full browser visit come from a script inside a
third-party page, so they are rebuilt from a strict schema with web links only (`lib/articleSafety`). Links from pages
open only as web pages (in-app browser), HN items (in the app), or magnet links.

### Reader problems → GitHub issues

There is no server to send reports to, so reports are GitHub issues the user submits (`lib/readerReport`, repository
`REPO`). "Reader view look wrong? Report it." at the end of a story opens a pre-filled issue (labeled `reader-view`)
with the story's links. Stories the reader could not read are kept on the phone (the last 50); About → "Report a
problem" opens an issue that lists them.

## Layout

```
src/app/            Expo Router screens: (tabs)/ (index = For You, top, new, profile, search/), story/[id],
                    comments/[id], author/[id], about, library, site, signin, readwise, settings, login, _layout
src/components/     FeedScreen, StoryPage (card + reader), ArticleBody, CommentsSheet (+ InlineComments), FocusBar,
                    EngineHost, DeviceReaderHost, AiText, AuthorAvatar, Library, ListRows, TabBar, Toast, ui
src/engine/         the reader engine (runs in a WebView): parse (EngineHost), live (DeviceReaderHost), core, pdf
src/state/          store (persisted state), useFeed (feed + signals), useStoryActions (HN, Readwise, share),
                    useReadwiseSync, useThread, useHighlights
src/reco/           features, model, rank, topics, types (+ tests)
src/lib/            hn (read APIs, search), hnAccount + hnClient (HN actions), article (reader pipeline), engine,
                    author + authorPage + authorLookup, localModel + aiText + summary, storage, precache, sites, social, readwise, linkify, openLink, readerReport, html (+ tests)
```

## License

MIT. See `LICENSE`.
