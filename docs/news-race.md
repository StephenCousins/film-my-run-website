# Race coverage: previews and roundups

Code: `src/lib/news/race/`, `scripts/news-race.ts`, `scripts/news-race-photos.ts`. Workflow: `.github/workflows/news-race.yml`.

## What the job does

For every race in `src/lib/news/must-cover.json` it writes two stories:

- **Preview**, 2 days before the race.
- **Roundup**, 1 to 5 days after. A race marked `window` (dates only a window is known) gets 1 to 14 days.

Each story goes through the normal news writer, fact-check and photo rules, and is tagged with the race (`news_stories.race_kind`).
At most 3 stories and 5 research calls per run.

## Running it by hand

- Everything due today: `npm run news:race` (add `-- --dry-run` to write drafts to `news-dry-run/` and touch nothing).
- One edition: `npm run news:race -- --event "Winter Downs 100" --kind preview` (or `roundup`), whatever the day.
- `--no-push` skips the app push.
- On GitHub: Actions, "News race coverage", Run workflow. `dry_run` defaults to true; the draft is in the `news-dry-run` artifact.
- Locally the Hetzner DB is needed: `source ~/.hetzner/fmr-public.env` and prefix `DATABASE_URL="$FMR_PUBLIC_URL"`.

## Skip reasons

Printed as `SKIPPED: <event> <kind>: <reason>`.

- `date not confirmed (<date>)`: the research found a different start date (or `unknown`). Check the race, then edit that edition in `must-cover.json` by hand and push. The job never commits.
- `no official results yet`: the roundup tries again tomorrow, until its window ends.
- `no race-site source`: a preview found no page on the race's own site (only outlet or search pages, which may be last year's). Rerun later or check the race's links in `must-cover.json`.
- `research failed`, `no usable sources`: nothing to write from. Rerun later; a race with thin coverage may stay skipped.
- `already covered`: that kind is already published for the edition. Nothing to do.
- `no edition to cover`: `--event` named a race with no matching edition.
- `run cap (3 stories)`, `research cap (5 calls)`: the rest wait for tomorrow.
- `error: ...`: read the message; the run carries on with the other editions.
- Anything else is the news pipeline's own reason (`NOT PUBLISHED`), see `docs/social-posts.md` and the news-story skill.

## When Stephen was there: `--notes`

`npm run news:race -- --event "X" --kind roundup --notes notes.txt` rewrites the already published roundup in place from his notes.
No push and no social post for the rewrite. His notes go to the writer and are also a fact-check source, so his own observations stay in. An empty notes file is refused before any research.

## His own photos: `news:race-photos`

`npm run news:race-photos -- <story id> <dir> [--no-social]`

- First image in `<dir>` (by file name) is the hero, the rest are body figures. JPEG, PNG or WebP only (convert HEIC first).
- `<dir>/captions.txt`: one line per body image, in order.
- Rerunning re-uploads to the same R2 keys and adds no duplicate figures. It never posts twice: social-post runs one at a time per story, a story already posted is refused, and a post still in progress (claimed under 30 minutes ago) is never cleared.
- If the story's social post was skipped for a photo reason (or never made) it posts now, against the race allowance. `--no-social` stops that.

## Social

Race stories have their own one-a-day post allowance, separate from news. Over it: `race cap reached`. See `docs/social-posts.md`.

## Launch state (9 Dec 2026)

The cron is on since 13 Dec 2026 (Stephen). Story 183 is the Winter Downs 200 preview, story 186 its roundup. 186 also covers the Winter Downs 100, and a story carries one race's tag, so that edition says `"covered": { "roundup": ... }` in must-cover.json; do the same whenever one story covers two races. A roundup waits until the day after an edition's `end`, which is the race's cut-off, so a roundup run on the last day finds "no edition to cover".
