# Race coverage: a preview and a roundup for every major ultra

Design, 9 Dec 2026. Agreed with Stephen in conversation; approaches and photo/social calls are his.

## Why

Stephen wants Film My Run to cover every major ultra in its own right: a preview before the start and a roundup
when it ends. Today the news pipeline only writes about a race after another outlet has (or, a few days after the
finish, the must-cover gap-filler goes searching). Race websites, entrant lists and runner bios hold most of
what a preview needs, and official results pages most of what a roundup needs, so we can be first and
independent. Outlet stories are still a welcome source when they add something; they are just not required.
When Stephen is at the race (Winter Downs 200, 9 Dec 2026), his photos and what he saw make it better still.

The WD200 story of 9 Dec 2026 is the model: research from the race site and runner records into a fact sheet,
then the normal `news:story` writer, fact-check and publish.

## Goals

- Every ultra on `src/lib/news/must-cover.json` (topic `trail_ultra`, 52 races today) gets:
  - a **preview**, published 2 days before the edition's start (my call; see below);
  - a **roundup**, attempted from the day after the edition's end, daily until results exist, at most 5 days.
- Built from the race's own sources first: official site, course/infopack, entrants or elite list, runner
  records (ITRA/UTMB profiles, previous results, our `/runners/` pages), official results, live tracker, race
  report. Outlet stories used where they add facts.
- Photo: the race's own press/media photo, credited to the race; if none usable, the branded card.
- Stephen's own photos and notes, when he is there, replace the hero and go into the body.
- Facebook + Instagram: race stories have **their own allowance of one post a UK day**, separate from the daily
  news post (Stephen chose this over "no cap" and "share the news slot"). On a day with more than one race story
  eligible, the one nearest its start (preview) or finish (roundup) wins.

## Non-goals

- No change to which races are covered: the must-cover list stays the list (Stephen edits it as now).
- No per-race scraping code. No live in-race updates (start-day and mid-race stories stay on demand, like WD200).
- No road races in this pass (topic `road`/`track` on the list are not included). Easy to widen later.

## Anti-goals

- A preview that invents a field: naming runners who are not on the official entrant list, or "favourites"
  with made-up form. Every named runner must be on a list we read.
- A roundup published before results are official, or with times that don't match the results page.
- Two previews or two roundups for one edition; a roundup blocked as "same event" as its preview.
- Using a photographer's or outlet's photo as the race's own.

## Approaches (Stephen picked 2)

1. **A step inside the daily news run.** Cheapest; reuses everything. But news research starts from feeds, and
   race sites are all different, so entrants, results and press photos would be found poorly.
2. **A separate race job with a research step first (picked).** A daily workflow finds the editions due; for
   each, Claude (Stephen's subscription via `claude -p` with web search/fetch) researches it into a fact sheet,
   which goes through the existing on-demand story path. Handles every race site the same way; most of the
   machinery exists.
3. **A reader per race website.** Most exact, but 52 bespoke parsers that break when sites change.

## The design (decided parts)

**Race data.** Each ultra in `must-cover.json` gains optional URLs to point the research: `site`, `entrants`,
`results`, `media` (press photos), `tracker`. Missing ones are found by search. The edition dates there drive
timing.

**Command and schedule.** `npm run news:race` (scripts/news-race.ts), run daily by its own GitHub workflow
(same secrets as News daily, plus nothing new). It:
1. lists editions with a preview due (start in 2 days, or start within 2 days and no preview yet) and roundups
   due (end was 1 to 5 days ago, no roundup yet);
2. per edition, runs the research step, producing a fact sheet (the same shape as the WD200 brief: race facts,
   the runners with sources, URLs read, the chosen photo URL and its credit, or "no photo");
3. hands the fact sheet and its source URLs to the existing `--text` story path with a preview or roundup
   note, so writing, fact-check (sources = the pages read), near-copy and em-dash rules all apply;
4. records the story as that edition's preview/roundup.
Flags: `--event "<name>"`, `--kind preview|roundup`, `--dry-run`, `--photos <dir>` (below), as for news:story.

**Research step.** A `claude -p` call with web search and fetch allowed and a fixed brief per kind:
- preview: course (distance, climb, time limit, checkpoints, start time and place), records, field size,
  the entrants worth watching and why (wins, records, recent results), each with the page it came from;
- roundup: the official results (top 3 or more each sex, times), records broken, finishers/starters,
  conditions, the story of the race from the race's own report or tracker, outlet reports if useful;
  if no official results exist yet, say so, publish nothing, and retry next day.
Falls back to OpenRouter's web plugin if the subscription call fails (as llm.ts does now).

**Photos.** The research step looks for a press/media photo on the race's own site or media page, at least
900px wide; credit "Photo: <race or named photographer> / <race>". None: the branded card. Never an outlet's
photo for these stories. Stephen's photos: `npm run news:race-photos <story id> <dir>` grades nothing itself
(he or Claude grades by hand, as on 9 Dec), stamps the first as hero with "Photo: Film My Run", adds the rest
as `<figure>`s with captions from an optional `captions.txt`, and sets `image_source_width` so social can use
it. A `notes.md` in the same folder is passed to a re-run of the roundup as `--note` material.

**Story records.** `news_stories` gains `race_event` (must-cover name), `race_edition` (start date) and
`race_kind` ('preview' | 'roundup'), unique together. The daily run's same-event check and the gap-filler treat
a published roundup as coverage of that edition (so no gap story follows it), and a preview never blocks its
roundup (follow-up with new news, as the same-event prompt already says).

**Social allowance.** `SOCIAL_CONFIG.maxRacePostsPerDay = 1`. Race stories count only against it; news stories
only against `maxPostsPerDay`. Choosing among several eligible race stories in one run: nearest to its start or
finish. The photo rule is unchanged (branded card = no social post).

**Cost.** Research runs on Stephen's subscription; writing as news:story (Claude-first, about 6 to 15p on
OpenRouter fallback). About 104 stories a year. Counts toward the monthly news ceiling.

## Decisions after the builder check (9 Dec 2026)

Stephen's answers:
- **The daily run and the race job.** The race job owns ultra results: the must-cover gap-filler stops for
  `trail_ultra` races. If a feed-led results story on the edition is published first, it counts as that edition's
  roundup (tag it `race_kind = 'roundup'`), and no second roundup follows. An outlet "who's racing" story never
  blocks our preview. Run the race workflow in the same concurrency group as News daily, so the two never overlap.
- **Stephen's photos trigger social.** When `news:race-photos` gives a story a real photo and its social row is
  `skipped` for a photo reason (`no photo`, `branded fallback`, `photo too small`), the row is cleared and the story
  posted then, against that day's race allowance. A story that already went out is never posted again.
- **App notifications.** Race stories send the instant (breaking) push, like any on-demand story.

My calls (Stephen can overrule):
- **Dates.** The research step confirms the edition's start date on the race's own site first. An `estimated`
  date that doesn't match is not previewed; the confirmed date is written back to must-cover.json in a later run.
  `window` editions (Barkley, Skyline Scotland) get no preview; their roundup runs once results appear, up to 14
  days after the window ends.
- **Stephen's notes on a roundup** rewrite the published roundup in place: same slug and URL, no second push.
- **Fact-check.** The research step saves the text of every page it read; those texts are the fact-check's
  sources, not the fact sheet. Every named runner and time must appear in one of them, or it is dropped.
  If the official entrants or results page can't be read as text, the research step's saved copy of it stands in.
- **Launch.** Story 183 (the WD200 start story) is tagged as that edition's preview. No preview is written after
  an edition has started. Editions already inside their window on the first run are skipped, apart from roundups.
- **Monthly ceiling.** Race stories respect the news ceiling like the daily run: at the ceiling, they wait.

## Left to the builder

- The exact research prompt and fact-sheet format (start from the WD200 brief in this conversation's spec).
- How to detect "results are official" per race (results page with times, or the race's report).
- Populating the new URLs for the 52 races (a one-off research pass; can be done lazily as editions come up).
- Whether `news:race-photos` lives as a script or an `/admin` upload (script first).
- Tests: due-edition selection, the unique preview/roundup rule, the two social allowances.
