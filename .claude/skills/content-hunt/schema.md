# Topic file schema

One file per topic: `topics/T-<nnn>-<slug>.json` (the id comes from `node board/cli.mjs next-id`).
The board recomputes `score.total`, the band and the best outlier ratio, so a hand-typed total is ignored.

```json
{
  "id": "T-007",
  "title": "Why your sourdough comes out flat (and the 3 checks that fix it)",
  "viewer": "Home baker, first 1–3 months with a starter",
  "trigger": "Their first few loaves spread flat instead of rising",
  "niche": "Home baking",
  "format": "long",
  "angle": "Diagnose from photos of the crumb, not from a recipe: one cause per symptom.",
  "status": "new",
  "created": "2026-12-13T10:00:00Z",
  "updated": "2026-12-13T10:00:00Z",
  "summary": "One or two sentences on what viewers want and why the existing videos miss it.",
  "why_now": "What changed recently, with a source if possible (or 'evergreen').",
  "trend": {
    "direction": "rising",
    "summary": "Pageviews +41% last 3 months vs the 3 before, +60% on last year; 'sourdough flat 2026' new in autocomplete.",
    "inputs": [ { "name": "Wikipedia pageviews, last 3 vs prior 3 months", "value": "+41%", "source": "https://wikimedia.org/api/rest_v1/..." } ]
  },
  "competition": {
    "level": "thin",
    "query": "sourdough flat",
    "checked": "2026-12-13",
    "recent_12m": 3,
    "recent_90d": 0,
    "results": 30,
    "top10_big_channels": 1,
    "top10_median_age_days": 1240,
    "small_channel_outliers": 1,
    "summary": "Top results are 3+ years old; one small channel at 31× says viewers aren't being served."
  },
  "next_step": "The next action from process.md.",
  "gate": {
    "profile": true,
    "specific_viewer": true,
    "can_make": true,
    "fresh_angle": null
  },
  "score": {
    "rows": [
      { "criterion": "Trend momentum", "score": 4, "weight": 4, "reason": "Pageviews +41% last 3 months vs prior 3; 2 outliers from the last 90 days." },
      { "criterion": "Proven demand", "score": 5, "weight": 3, "reason": "4 outliers at 6–31× in the last year." },
      { "criterion": "Low competition", "score": 4, "weight": 4, "reason": "yt competition: 3/30 results from the last 12 months, top 10 median 3.4 years old, one small channel at 31×." },
      { "criterion": "Search pull", "score": 4, "weight": 2, "reason": "11 autocomplete variants for 'sourdough flat'." },
      { "criterion": "Viewer want", "score": 4, "weight": 2, "reason": "Weekly 'why is my loaf flat' threads in r/Sourdough." },
      { "criterion": "My edge", "score": 1, "weight": 2, "reason": "Creator profile C1 is blank." },
      { "criterion": "Producibility", "score": 4, "weight": 1, "reason": "..." },
      { "criterion": "Packaging", "score": 4, "weight": 1, "reason": "..." },
      { "criterion": "Shelf life", "score": 4, "weight": 1, "reason": "Rising now, evergreen afterwards." }
    ]
  },
  "evidence": [
    {
      "quote": "Verbatim words: the video title, comment, post or autocomplete suggestion.",
      "url": "https://the page you actually opened",
      "date": "2026-11-02",
      "type": "outlier | search | request | gap",
      "org": "Channel name, r/subreddit or site",
      "who": "YouTube video | commenter | Reddit post | autocomplete | Wikipedia",
      "metrics": { "views": 412000, "subs": 9800, "channel_median": 13000, "ratio": 31.7, "ratio_basis": "median", "age_days": 95 }
    }
  ],
  "notes": []
}
```

`metrics` is optional and free-form, but use these names so the board can show them: `views`, `subs`, `channel_median`, `ratio` (views ÷ baseline), `ratio_basis` (`median` or `subs`), `age_days`, `views_per_day`, `duration_s`, `likes`, `upvotes`, `comments`, `monthly` (pageviews or searches per month). If `ratio` is missing the board computes it from `views` and `channel_median` (or `subs`).

`fit` says whether an evidence item speaks for *this* topic: `direct`, `adjacent` (a neighbouring subject, or the views came from the channel's format), `promotional` or `off`. Without `fit`, a flagged item doesn't count. Only `check: "verified"` outliers that count can lift "Proven demand" above 3.

`precheck` is written by `collect` before a topic is filed. A `new` topic without it shows as "unchecked" and can't be in the `make` band:

```json
{ "precheck": { "at": "2026-12-13T11:00:00Z", "against": "The strongest reason not to make it, with its source.", "expected_views": 650 } }
```

The board caps scores its evidence doesn't support (criteria.md, "Evidence caps") and shows the reason; `validate` prints them as `!` lines.

## Fields added by research, packaging, outlining and logging (all optional)

```json
{
  "demand": {
    "summary": "≈ 12k views in 28 days on this channel",
    "inputs": [ { "name": "Channel median (last 10)", "value": "4,000", "basis": "measured | assumed", "source": "https://..." } ]
  },
  "existing": {
    "level": "open | contested | crowded",
    "summary": "One or two sentences on the space.",
    "videos": [
      { "title": "Sourdough troubleshooting", "url": "https://www.youtube.com/watch?v=...", "channel": "...", "views": 1200000, "subs": 800000, "published": "2021-04-02", "gap": "28 minutes; no photos of failed crumb" }
    ]
  },
  "packaging": {
    "titles": ["Why your sourdough is flat (it's not your starter)"],
    "thumbnails": ["Flat loaf next to a tall one, red arrow, text: 'NOT the starter'"],
    "hook": "The first 15 seconds, written out."
  },
  "outline": ["Promise: …", "Beat 1: …", "Payoff: …", "Next video: …"],
  "open_questions": ["Can I bake 3 deliberately failed loaves this week?"],
  "verdict": { "call": "make | research | drop", "reason": "One paragraph.", "next": "The single most useful next action.", "at": "2026-12-13T12:00:00Z" },
  "published": {
    "url": "https://www.youtube.com/watch?v=...",
    "date": "2026-12-20",
    "stats": [ { "at": "7d", "views": 9100, "ctr": "6.2%", "avd": "48%", "note": "62% browse" } ]
  }
}
```

Evidence items may also carry `"check": "verified | partial | unreachable"`, `"fit"` (above) and `"flag": "promotional | old | ..."` (free text).
Score rows may carry `"confidence": "high | medium | low"`.

`trend.direction` is `rising`, `spike` (sharp and probably short), `steady` or `falling`. `competition` is the output of `node board/cli.mjs yt competition "<main query>" --json` (keep the numbers, drop `top10`), plus a `summary`; `level` is `empty`, `thin`, `moderate` or `crowded`. The board places topics on its opportunity map from the "Trend momentum", "Proven demand", "Search pull", "Viewer want" and "Low competition" rows, and shows `trend` and `competition` in the drawer.

Rules:
- `status`: `new` → `researched` → `scripted` → `published`, or `killed` at any point.
- `format`: `long`, `short`, `series` or `live`.
- `gate` values: `true`, `false`, or `null` when only the user can answer.
- `evidence[].type`: `outlier` (a video at ≥3× its channel baseline), `search` (autocomplete, Trends, pageviews, keyword volume), `request` (people asking for it), `gap` (people complaining about the existing videos).
- Never edit `notes` by hand. Add notes with `node board/cli.mjs note` so the board can show them and close asks.

## Signal (one line in `topics/runs/<run>.jsonl`)

Send signals with `node board/cli.mjs signal <run>`, one JSON object per line on stdin:

```json
{"quote": "verbatim title or words", "url": "https://...", "evidence": "outlier", "org": "Channel", "who": "YouTube video", "date": "2026-11-30", "ticket": "a1b2c3d", "metrics": {"views": 412000, "subs": 9800, "ratio": 42}}
```

`node board/cli.mjs yt search "<q>" --signals --ticket <id>` prints outlier signals in this format, ready to pipe.

## Note (added by the CLI)

```bash
node board/cli.mjs note T-007 --kind research --title "Existing videos" --ask A-003 <<'MD'
## Existing videos
| Video | Views | Age | What it misses |
|---|---|---|---|
| ... | ... | ... | ... |
MD
```
`--kind` is one of: investigation, outliers, research, audit, package, outline, challenge, performance, note.
Notes are rendered as markdown: headings, lists, tables, blockquotes, links and code.

## Tickets (git-bug)

Created with `node board/cli.mjs ticket new`, which adds the labels `<kind>` and `run:<run>`; pass the rest with `--label`. Bodies are markdown on stdin. Tickets stay local: never push them.

**Hunt ticket**: `--kind hunt --title "Hunt: <niche>"`
```markdown
Niche: <niche, in the user's words>
Profile: complete | incomplete (<what is blank>)
Filters: sources first: <…> · max hours/video: <…> · view target: <…>

## Vocabulary
Core queries: … · Sub-topics: … · Viewers: … · Channels: …

## Query matrix
| Source | outlier | search | request | gap |
|---|---|---|---|---|
| YouTube | <ticket id> | <ticket id> | <ticket id> | <ticket id> |
| Reddit | – | – | <ticket id> | <ticket id> |

## Stop rules
Ticket: 6–12 signals, or 2 queries in a row with < 2 new. Hunt: 150 signals. Snowball: ≤ 1 per ticket, ≤ 10 per hunt, depth 1.
```

**Search ticket**: `--kind search --title "<Source>: <evidence type>" --label src:<source> --label ev:<outlier|search|request|gap> [--label snowball]`
```markdown
Queries:
- node board/cli.mjs yt search "sourdough flat" --n 25 --months 24 --median
- https://www.reddit.com/r/Sourdough/search.json?q=flat&restrict_sr=1&sort=top&t=year
- …
Target: 8 signals. Strong hit: ratio ≥ 3 with ≥ 10k views, or a request/complaint with ≥ 20 likes or upvotes; last 2 years.
From: <parent ticket id and the lead> (snowball tickets only)
```
Closing comment (`ticket done <id>`): `Signals: 7 · Strongest: <url>, <url>, <url> · Unreachable: <…> · New terms: <…>`

**Topic ticket**: `--kind topic --title "T-007: <topic title>" --label T-007 --label <make|pipeline>`
```markdown
<summary from the topic file>

Score: 78/100 (make) · Viewer: <viewer> · Format: <format> · Best outlier: 31× · Status: new
Evidence: <url> (outlier), <url> (search), <url> (request)
File: topics/T-007-<slug>.json · Board: http://127.0.0.1:4488/#T-007
```
Later modes add one-line comments; it is closed with the result when the topic is `killed`, or `published` and logged at 28 days.

Signals sent while working a search ticket carry `"ticket": "<id>"`, so every item can be traced to the search that found it.
