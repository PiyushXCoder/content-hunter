# Sources: Where Demand for a Video Shows Up

Places where viewers show, in numbers or in their own words, what they want to watch.
Ranked within each section by signal quality (★ = hard evidence: views, search volume or explicit requests).

Four kinds of evidence, strongest first:
- **outlier**: a video that beat its channel's usual views by 3× or more. Proof that the topic carried it.
- **search**: people typing the topic (autocomplete, Trends, pageviews).
- **request**: people asking for it in their own words (comments, forums, Q&A).
- **gap**: people complaining that the existing videos are old, wrong, shallow or too long.

---

## 1. YouTube itself (outliers and what already exists)

| Source | Link | What you find |
|---|---|---|
| ★ YouTube search, by upload date and view count | https://www.youtube.com/results?search_query= | Filter "This year" and sort by views; compare each video's views with its channel's size |
| ★ `node board/cli.mjs yt search "<q>"` | (this repo) | Videos ranked by outlier ratio (views ÷ subscribers, or ÷ channel median with `--median`). Uses yt-dlp or `YT_API_KEY` |
| ★ `node board/cli.mjs yt channel <@handle>` | (this repo) | A channel's median views over its last 30 videos: the baseline for its outliers |
| ★ YouTube Studio → Analytics → Research tab | https://studio.youtube.com/ | Searches your own viewers make, and searches with few good videos ("content gaps"). Only you can open it: ask the user to paste it |
| ★ Channel pages → Videos → Popular | `https://www.youtube.com/@<handle>/videos` | A competitor's best videos; compare them with their typical views |
| YouTube autocomplete | `node board/cli.mjs suggest "<q>" --yt --expand` | What people type into YouTube search, from https://suggestqueries.google.com |
| YouTube Data API v3 | https://developers.google.com/youtube/v3/docs | search, videos, channels and commentThreads; needs a free API key (`YT_API_KEY`) |
| yt-dlp | https://github.com/yt-dlp/yt-dlp | Video and channel metadata without an API key |
| Social Blade | https://socialblade.com/ | Channel growth over time: which channels are rising now |
| Playboard | https://playboard.co/en/ | Rankings of channels and videos by country and category |
| Paid outlier finders: vidIQ, TubeBuddy, ViewStats, 1of10 | https://vidiq.com/ · https://www.tubebuddy.com/ · https://www.viewstats.com/ · https://1of10.com/ | Outlier scores and keyword volume. Use only if the user has an account and pastes the results |
| YouTube Charts | https://charts.youtube.com/ | Top music and podcasts by country |

---

## 2. Search demand (what people type)

| Source | Link | What you find |
|---|---|---|
| ★ Google Trends, set to "YouTube Search" | https://trends.google.com/trends/ | Interest over time and rising related queries, YouTube-only |
| ★ Wikipedia pageviews | `node board/cli.mjs pageviews <Article>` · https://pageviews.wmcloud.org/ | Monthly readers of a subject: a free, quotable measure of interest and its trend |
| ★ Google autocomplete | `node board/cli.mjs suggest "<q>" --expand` | The questions and comparisons people type ("how to…", "… vs …", "why does…") |
| AnswerThePublic | https://answerthepublic.com/ | Question-shaped searches around a keyword |
| AlsoAsked | https://alsoasked.com/ | Google's "People also ask" questions, as a tree |
| Ahrefs free YouTube keyword tool | https://ahrefs.com/youtube-keyword-tool | Estimated YouTube search volume for a keyword |
| Exploding Topics | https://explodingtopics.com/ | Topics whose search interest is rising fast |

---

## 3. Viewer requests (people asking in their own words)

| Source | Link | What you find |
|---|---|---|
| ★ Comments on the niche's top videos | YouTube Data API `commentThreads` (sort by relevance) | "Can you make a video on…", "part 2 please", "what about…" with like counts |
| ★ Reddit search (JSON) | `https://www.reddit.com/r/<sub>/search.json?q=<q>&restrict_sr=1&sort=top&t=year` | "Is there a video that explains…", "can someone ELI5…", beginner questions with upvotes |
| Reddit: r/explainlikeimfive, r/NoStupidQuestions, r/AskReddit | https://www.reddit.com/r/explainlikeimfive/ | Questions people can't get answered elsewhere |
| Reddit: the niche's own subreddits | `https://www.reddit.com/r/<niche>/top/?t=month` | What the audience argues about, asks about and celebrates |
| ★ Hacker News search (Algolia) | https://hn.algolia.com/api/v1/search?query=<q> | Tech and science niches: "Ask HN", questions and confusions with points |
| Stack Exchange API | https://api.stackexchange.com/2.3/search/advanced?q=<q>&site=stackoverflow&sort=votes | High-vote questions: what learners get stuck on |
| Quora | https://www.quora.com/ | Beginner questions in almost every niche (often blocks fetching: use search snippets) |
| Discourse forums | `<forum>/search.json?q=<q>` | Product and hobby communities |
| GitHub Discussions and issues | https://github.com/search?type=discussions | Developer niches: confusion about tools ("docs don't explain…") |
| Bluesky search | https://bsky.app/search | Live conversation, especially tech and science |
| TikTok Creative Center | https://ads.tiktok.com/business/creativecenter/ | Trending hashtags and sounds: what short-form viewers want right now |
| Listen Notes | https://www.listennotes.com/ | Podcast episodes on a topic: proof people will spend an hour on it |

---

## 4. Gaps (complaints about what already exists)

| Source | Link | What you find |
|---|---|---|
| ★ Comments on the top-ranking videos | YouTube Data API `commentThreads` | "This is outdated", "didn't work for me", "skip to 8:30", "too long" |
| ★ Reddit complaints | Reddit search for "every video on <topic>", "all the tutorials", "outdated" | Frustration with existing videos and courses |
| Udemy and Coursera course reviews | https://www.udemy.com/ · https://www.coursera.org/ | The 2–3 star reviews say what learners wanted and didn't get |
| Amazon and Goodreads book reviews | https://www.goodreads.com/ | Readers say what a book on the topic left out |
| Stack Overflow | https://stackoverflow.com/ | Accepted answers marked outdated; "this no longer works in version X" |

---

## 5. What's new (why now, and timely topics)

| Source | Link | What you find |
|---|---|---|
| ★ Hacker News best | https://news.ycombinator.com/best | What the tech audience is reading this week |
| GitHub trending | https://github.com/trending | New developer tools before the tutorials exist |
| Product Hunt | https://www.producthunt.com/ | New products: first-look and comparison videos |
| Google News | https://news.google.com/ | Events in the niche |
| arXiv | https://arxiv.org/ | New research in science and AI: explainer topics |
| Wikipedia current events | https://en.wikipedia.org/wiki/Portal:Current_events | What the world is looking up |
| Release notes and changelogs of the niche's main tools | (per niche) | "What changed in X 5.0" videos that every old tutorial now gets wrong |

---

## 6. How the platform works (for Part 2 of `criteria.md`)

| Source | Link | What you find |
|---|---|---|
| ★ How YouTube Works | https://www.youtube.com/howyoutubeworks/ | YouTube's own explanation of recommendations, search and monetization |
| ★ Creator Insider | https://www.youtube.com/@CreatorInsider | YouTube staff explaining changes to the algorithm and Studio |
| YouTube Creators | https://www.youtube.com/@creators | Official creator education |
| YouTube Partner Program overview | https://support.google.com/youtube/answer/72851 | Monetization eligibility and rules |
| Advertiser-friendly content guidelines | https://support.google.com/youtube/answer/6162278 | What gets limited ads (a reason to drop a topic, or say so in the verdict) |
| YouTube Help | https://support.google.com/youtube/ | Analytics definitions: CTR, average view duration, traffic sources |
| Think with Google | https://www.thinkwithgoogle.com/ | Research on how audiences use YouTube |

---

## Where to start

For the strongest signal with the least effort:
1. **Outliers first:** `yt search` on the niche's 10 core queries, last 24 months. Every ≥3× video is a lead; every ≥10× from a small channel is a strong one.
2. **Then search:** `suggest --yt --expand` on the core queries, plus Trends and pageviews for the subjects that keep coming up.
3. **Then the audience's own words:** the niche's subreddits and the comments on the outliers you found: requests and complaints.
4. **Then check the window:** for each promising subject, `pageviews` (is it rising in the last 3 months?) and `yt competition "<query>"` (how many videos from the last 12 months, how many from big channels). Rising and thin is the target.
