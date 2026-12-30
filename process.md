# Process: Finding YouTube Topics Worth Making

How the files fit together:
- `sources.md`: **where** to look
- `criteria.md`: **how** to judge what you find (your copy of the template `.criteria.md`, created by the `fill-criteria` skill)
- `process.md` (this file): **the order** to do it in

One cycle takes about 2 weeks, from first search to a published video. Then it repeats, and gets faster as your topic pipeline fills up.

---

## Step 0: Set up (day 1, ~1 hour)
1. Fill in **Part 1 of `criteria.md`** (creator profile): run `/fill-criteria` in Claude Code. Be honest about C1 (your edge) and C4 (capacity): they decide what you can win.
2. Read **Part 2** (platform model) once. Change anything your own analytics already contradict.
3. Write down your niche's **10 core queries**: the phrases a viewer would type, not your video titles. Include "how to", "X vs Y", "X explained" and "best X for Y" forms.
4. Note 5–10 **channels in your niche**, ideally a mix of large and small. Their outliers are your first leads.

**Output:** creator profile filled in, core queries, channel list.

---

## Step 1: Collect broadly (days 1–3)
Goal: **60–120 raw signals**. Don't judge them yet; just collect.

- **Record the exact words**: the video title, the comment, the search phrase. Viewers' words become your titles.
- **Look for four kinds of evidence:**

| Evidence | Where | What to search |
|---|---|---|
| outlier | `yt search` on each core query; the competitors' "Popular" tabs | Videos at ≥3× their channel's baseline, from the last 2 years |
| search | `suggest --yt --expand`, Google Trends (YouTube Search), `pageviews` | Many autocomplete variants; rising interest |
| request | Comments on outliers; the niche's subreddits; Q&A sites | "is there a video", "can someone explain", "part 2", "what about" |
| gap | Comments on the top-ranking videos; Reddit; course and book reviews | "outdated", "didn't work", "too long", "every video on X just…" |

- For each item record: **URL, the verbatim words, the date, and the numbers** (views, subscribers, upvotes, likes).
- **Go deep, not wide.** Build a query matrix: core queries and sub-topics × the four evidence types × your chosen sources. Follow strong hits one level deeper: the outlier's channel (what else overperformed?), its comment section (what are people asking next?), and new terms that keep appearing. Stop a search when two queries in a row add almost nothing.
- With Claude Code: `/content-hunt plan <niche>` writes this plan as git-bug tickets, and the `/goal` line it prints keeps Claude working through them until every topic is filed.

**Output:** 60–120 raw signals.

---

## Step 2: Group into topics (day 3, ~2 hours)
1. Merge signals that point at the same viewer desire. 100 signals usually become **12–25 distinct topics**.
2. Count the evidence types behind each one. **A topic backed by 3 or more evidence types** (an outlier, searches and requests, say) is a strong signal.
3. Name each topic by **the viewer's question or desire**: "Why does my sourdough come out flat?", not "I tried 10 sourdough hacks (shocking)". Packaging comes later.

**Output:** 12–25 named topics, each with its evidence count.

---

## Step 3: Gate and score (day 4)
1. Run every topic through the **pass/fail gate** in `criteria.md`. Expect a third to a half to fail.
2. For each survivor, **measure the two numbers the score leans on**: the trend (`node board/cli.mjs pageviews <Title>`: last 3 months vs the 3 before and vs last year; new autocomplete variants) and the competition (`node board/cli.mjs yt competition "<main query>"`: videos from the last 12 months, big channels in the top 10).
3. Score them on the **9 weighted criteria**. Trend momentum and Low competition carry the most weight: the best topic is one people want more of every month that few creators have answered well. About 5 minutes each; the ranking matters more than the exact numbers.
4. **Pre-check the top 8–10 before filing them.** Someone who hasn't seen the score opens the main outliers (is the video really about this topic?), looks for the best existing video and for the strongest reason not to make it, checks the hours, and estimates the views. About 10 minutes each. Then finish the score within the evidence caps in `criteria.md`. Expect several to fail here: that is cheaper than finding out in Step 4.
5. Keep the **top 3–5**. A topic that is rising *and* thin goes first, even above a slightly higher score: that window closes.

**Output:** a ranked, pre-checked shortlist.

---

## Step 4: Research the top topics (days 4–5)
For each topic:
- **Audit the existing videos.** The top 8–12 results for its searches: views, channel size, age, outlier ratio, and what each one misses. Is the space open, contested or crowded?
- **Pin down the viewer and the moment.** Who searches this, and what just happened to them? ("just got a sourdough starter and the first loaf failed")
- **Estimate the views.** Use the outliers and search numbers to make one transparent estimate, with each input marked *measured* or *assumed*.
- **Find your angle.** What can you say or show that the top videos don't? Your edge (C1) usually lives here.
- **Re-score.** After a pre-check, a score should move only on something new. A drop of 10 or more means the pre-check missed something: write down what, so the next hunt checks for it.

**Output:** a one-page brief per topic.

---

## Step 5: Package before you script (day 6)
Title and thumbnail come **first**. If you can't package a topic, don't make it.
1. Write **5–8 titles**. Under 60 characters, with a clear viewer and either curiosity or stakes. Borrow the shape of the outliers' titles, not the words.
2. Sketch **3 thumbnail concepts**: one subject, one emotion or contrast, at most 3 words of text.
3. Write the **hook**: the first 15 seconds. It confirms the click (deliver what the title promised) and opens a loop the video closes later.
4. Optional: show the titles and thumbnails to 3–5 people in your audience and ask which one they'd click.

**Output:** a chosen title, thumbnail and hook.

---

## Step 6: Outline and make (days 7–12)
1. Outline: the promise, the hook, 4–7 beats (each with a reason to keep watching), the payoff, and a link to the next video.
2. Make it within your hours budget (C4). Cut anything that doesn't serve the promise.
3. Set the topic's status to `scripted` when the outline is locked.

---

## Step 7: Publish and learn (day 14, then 48 h, 7 d and 28 d)
1. Publish, and set the topic's status to `published` with the URL.
2. Log results at **48 hours, 7 days and 28 days**: views, CTR, average view duration, and the main traffic source. Ask Claude to log them (`log` mode).
3. Check them against the proof rule in `criteria.md`.
4. **Calibrate.** Compare the topic's score with what happened. If a criterion keeps lying to you, change its weight in `criteria.md` and write down why.

| Result | Action |
|---|---|
| Beat the median, CTR and retention fine | Make the follow-up from the topic's series potential |
| Good CTR, weak retention | The topic worked; the video didn't. Fix structure and pacing next time |
| Weak CTR, good retention | The video worked; the packaging didn't. Test a new title or thumbnail |
| Weak on both | Look at the score: which criterion was too generous? |

---

## Habits that help
- **Keep a pipeline of 10+ scored topics.** Choosing from a list beats searching under deadline.
- **Outliers beat opinions.** One small channel at 20× its usual views outweighs fifty comments saying "great idea".
- **Keep a "killed topics" list with reasons.** Some come back when a tool updates or a trend starts.
- **Review the creator profile monthly.** Your analytics will show your real edge, and it is often not the one you assumed.
