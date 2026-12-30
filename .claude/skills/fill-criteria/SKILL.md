---
name: fill-criteria
description: Fill in or update the creator profile in criteria.md (questions C1–C8 and the derived filters) by interviewing the user, starting from the .criteria.md template. Use when the user asks to fill in, answer, set up, update or review their criteria or creator profile; when `node board/cli.mjs criteria` reports criteria.md missing or incomplete; or when the content-hunt skill sends the user here before a hunt. Triggers on "fill criteria", "fill in my creator profile", "set up my channel profile", "update my niche", "change my capacity", "set up criteria".
---

# Fill Criteria

Interview the user and write their answers into the creator profile (Part 1) of `criteria.md`. The content-hunt skill uses those answers to choose sources, run the gate and score "My edge" (weighted ×2).

Files:
- `.criteria.md`: the template, kept in git. **Never edit it** while filling in a profile.
- `criteria.md`: the user's own copy, git-ignored. All answers go here.

## Hard rules

1. **The answers are the user's.** Never invent, guess or fill in an answer they didn't give. You may suggest options, and draft wording from what they said, but they decide. If they skip a question, leave it blank.
2. **Be honest about C1 and C4.** If an "edge" is something any creator could claim ("I'm passionate", "I explain things well"), say so kindly and ask what's specific: a job they've done, results they've had, access, data, a story, a rare skill. A blank C1 is better than a vague one. If C4's capacity doesn't fit the formats they want (a weekly 20-minute animated video with 5 hours a week), point it out.
3. **Keep it private.** These answers describe the user. Don't put them in web searches or any request to an outside service. Looking up their own public channel numbers (C5) is fine only if they give you the channel and ask you to.
4. **Only Part 1 changes.** Don't touch the platform model, the gate, the scorecard, the topic log or the proof rule (unless the user explicitly asks to change a weight; then edit only that row and add a dated note at the top saying why).

## Steps

### 1. Set up the file
- Run `node board/cli.mjs criteria` to see where things stand.
- If `criteria.md` is missing, copy the template: `cp .criteria.md criteria.md`. Then remove the "Template." note under the title from the copy (that blockquote only applies to the template).
- If it exists, read Part 1. When it's complete, show the current answers and ask what the user wants to change. When it's partly filled in, ask only the blank questions unless the user wants to redo them all.

### 2. Interview
Ask in two or three rounds, not one question at a time. Use AskUserQuestion where the answer is a choice, and plain questions where it needs the user's own words. The user can always write their own answer.

**Round 1: choices** (AskUserQuestion, up to 4 questions):
- **C4 Formats** (multi-select): long-form / Shorts / live / series
- **C7 On camera**: on camera / voice only / faceless (screen, B-roll, animation)
- **C6 Main goal**: AdSense / sponsors / own product or course / leads for a business or clients (multi-select)
- **C5 Channel stage**: new (under 1k subs) / growing (1k–100k) / established (100k+)

**Round 2: their own words.** Ask together in one message and let them answer in any order:
- **C1** What's your edge? What do you know, have done, or have access to that most creators in your niche don't? Concrete helps: "10 years as an ER nurse", "I run a 3-person bakery", "I have 5 years of my own trading data".
- **C2** Which niche and topics could you happily make 100 videos about?
- **C3** Who is your viewer? Their situation, level, age range, country and language.
- **C4** How many videos a week (or month), how many hours per video, and what production level (talking head, screen recording, B-roll, animation)? Team and tools?
- **C5** Subscribers, median views of your last 10 videos, and your best video and why you think it worked. (Or "new channel".)
- **C6** What do you want in 12 months? (subscribers, views, income, leads)
- **C7** Tone: teach, story, review, entertain, opinion?
- **C8** Hard no's: topics, formats or sponsors you won't touch.

**Round 3: follow-ups**, only where an answer is vague or contradicts another. One short message.

### 3. Work out the derived filters
Propose these from the answers, show the reasoning in one line each, and let the user adjust:
- **Sections of `sources.md` to search first:** read the section headings in `sources.md` and choose 2–4 that fit C2, C3 and C4 (e.g. tech tutorials → YouTube outliers, Hacker News, Stack Exchange, GitHub; Shorts → YouTube outliers and TikTok Creative Center; evergreen how-to → search demand).
- **Maximum hours per video** (from C4): weekly hours ÷ videos per week, minus ~20% for packaging, uploads and community.
- **Minimum view target** (from C5 and C6): for an existing channel, about 1.5–2× the median of the last 10 videos; for a new channel, a number tied to C6 (e.g. "1k views in 28 days" for a first-year channel). Show the calculation.

### 4. Write and confirm
- Put each answer in the "Your answer" cell of its row in `criteria.md`. Keep it on one line: no line breaks, and no `|` characters (they break the table; use "/" or ";" instead). Short and specific beats complete.
- Replace each `____` in the derived filters with the value, and drop the "(from C4)" / "(from C5 and C6)" hint after it.
- Run `node board/cli.mjs criteria`. It must print `criteria.md: complete`, unless the user chose to leave something blank. In that case, say which questions are still blank and what that costs (e.g. a blank C1 means "My edge" scores 1 on every topic).
- Show the user the finished Part 1 table and the three filters.

### 5. Next
- If there are already topics in `topics/`, offer to re-score them, since "My edge", "Producibility" and the gate change with the profile. Re-scoring is the content-hunt skill's job.
- If there are none, suggest a first hunt: `/content-hunt find topics in <niche>` for a narrow niche, or `/content-hunt plan <niche>` for a broad one.
