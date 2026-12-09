# Race Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A preview two days before, and a roundup after, every ultra on the must-cover list, researched from race sources and published through the existing news path.

**Architecture:** A daily `news:race` job picks the due editions (pure function), runs a `claude -p` research step with web tools per edition, turns the pages it read into `Candidate`s, and hands them to `runNews` exactly as `news:story` does. Stories are tagged with `race_event/race_edition/race_kind` (unique). Social gets a second lane ("race") with its own one-a-day allowance. A photos script swaps in Stephen's pictures and posts to social then.

**Tech Stack:** Next.js 15 / TypeScript, Prisma (snake_case, plural models), vitest, `claude` CLI headless, GitHub Actions, Cloudflare R2, Meta Graph API.

**Spec:** `docs/superpowers/specs/2026-12-09-race-coverage-design.md` (read it, including "Decisions after the builder check").

## Global Constraints

- Prisma: snake_case fields, plural models (`prisma.news_stories`). Check `prisma/schema.prisma` first.
- Images: full R2 public URL, never relative.
- LLM calls only through `src/lib/llm.ts` patterns; `claude -p` runs with `cwd: tmpdir()`.
- No em dashes in any copy, prompt or caption.
- Never post a story to social twice; the account lock (`verifyAccountLock`) runs before every Meta post.
- Commit straight to `main`, stage files by name only, never `git add -A`. A push deploys filmmyrun.com: after pushing, `curl` a news page for 200.
- Production DB from the Mac: `source ~/.hetzner/fmr-public.env; DATABASE_URL="$FMR_PUBLIC_URL"` (the `.env` one is dead Railway).
- Tests colocated `*.test.ts`; run `npx vitest run <path>`; `npm run typecheck` before each commit.

## Review Focus

1. An edition whose `start` is `estimated` and the race site says a different date: no preview (test in Task 2 + Task 6).
2. A roundup researched before results are posted: nothing published, retried next day, stops after the window (Task 2 + Task 6).
3. A daily-run outlet results story landing first: tagged roundup, race job skips it (Task 5 + Task 2).
4. `news:race-photos` run twice on the same story: no duplicate figures, no second social post (Task 8).
5. Two race stories eligible on one day: only the nearest posts, the other is skipped with `race cap reached`, and the news lane's count is unaffected (Task 4).

---

### Task 1: Race tags on news_stories

**Files:**
- Modify: `prisma/schema.prisma` (model `news_stories`)
- Create: `prisma/migrations/20261209100000_news_race_tags/migration.sql`
- Create: `src/lib/news/race/tags.ts`, Test: `src/lib/news/race/tags.test.ts`

**Interfaces:**
- Produces: columns `race_event String?`, `race_edition String?` (ISO start date), `race_kind String?` ('preview'|'roundup'), `@@unique([race_event, race_edition, race_kind])`.
- Produces: `type RaceKind = 'preview' | 'roundup'`; `tagRaceStory(storyId: number, event: string, edition: string, kind: RaceKind): Promise<boolean>` (false when that edition/kind is already tagged, P2002 caught); `raceTagsFor(events: string[]): Promise<{ event: string; edition: string; kind: RaceKind; storyId: number }[]>`.

- [ ] Step 1: tests with a mocked prisma: `tagRaceStory` returns true on update, false when prisma throws P2002; `raceTagsFor` maps rows.
- [ ] Step 2: run, expect FAIL.
- [ ] Step 3: schema + migration (three nullable columns, one unique index; Postgres treats NULLs as distinct so untagged stories are unaffected), `npx prisma generate`, implement.
- [ ] Step 4: `npx vitest run src/lib/news/race` PASS; `npm run typecheck`.
- [ ] Step 5: commit.

### Task 2: Which editions are due

**Files:**
- Modify: `src/lib/news/must-cover.ts` (`MustCoverEvent` gains `race?: { site?: string; entrants?: string; results?: string; media?: string; tracker?: string }`)
- Create: `src/lib/news/race/due.ts`, Test: `src/lib/news/race/due.test.ts`

**Interfaces:**
- Consumes: `MUST_COVER`, `Edition`, `RaceKind`, tag rows from Task 1.
- Produces: `PREVIEW_DAYS_BEFORE = 2`, `ROUNDUP_DAYS = [1, 2, 3, 4, 5]`, `WINDOW_ROUNDUP_DAYS = 14`, `LAUNCH_DATE = '2026-12-10'`; `dueEditions(now: Date, tagged: { event: string; edition: string; kind: RaceKind }[], events = MUST_COVER): { event: MustCoverEvent; edition: Edition; kind: RaceKind }[]`.

Rules (London calendar days): only `topic === 'trail_ultra'`. Preview due when `0 < daysUntilStart <= 2`, not `window`, not tagged. Roundup due when `daysAfterEnd` in 1..5 (for `window`: 1..14), not tagged. Launch: skip a preview whose due window opened before `LAUNCH_DATE`; roundups are not skipped. Sorted: nearest start/end first.

- [ ] Step 1: tests:
  - `dueEditions(2026-12-09T09:00Z, [])` includes Winter Downs 100 preview (start 2026-12-11), excludes Winter Downs 200 preview (started today).
  - Same call with `{event:'Winter Downs 100',edition:'2026-12-11',kind:'preview'}` tagged: not included.
  - Roundup for an edition ending 2026-12-06 is due on 12-07 and 12-11, not on 12-12.
  - A `window` edition: never a preview; roundup due 14 days after end, not 15.
  - A `road` event in range: never included.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS + typecheck. Step 5: commit.

### Task 3: Research step

**Files:**
- Create: `src/lib/news/race/research.ts`, Test: `src/lib/news/race/research.test.ts`
- Modify: `src/lib/llm.ts` (export `runClaude` so research can reuse the runner)

**Interfaces:**
- Consumes: `ClaudeRunner`, `runClaude`, `searchWeb`, `parseJson` from llm.ts; `fetchHtml` (as `storyCandidates` uses).
- Produces:
  ```ts
  interface ResearchPage { url: string; site: string; title: string; text: string }
  interface Research {
    confirmedStart: string | null;      // ISO date from the race's own site, or null
    resultsOfficial: boolean;           // roundup only; false for previews
    factSheet: string;                  // the writer's brief, never a fact-check source
    pages: ResearchPage[];              // every page read, with its text
    photo: { url: string; credit: string } | null; // race's own media only
  }
  researchEdition(e: MustCoverEvent, ed: Edition, kind: RaceKind, run?: ClaudeRunner): Promise<Research | null>
  researchToCandidates(r: Research, now: Date, fetchPage?: (url: string) => Promise<string | null>): Promise<Candidate[]>
  ```
- `researchEdition`: `claude -p --model opus --output-format json --allowedTools WebSearch,WebFetch --no-session-persistence --strict-mcp-config --setting-sources ''`, timeout 15 min, prompt per kind (spec "Research step" lists what each must gather; give it `e.race` URLs when present; every named runner must come from an entrant/results page it read; photo only from the race's own site/media page, at least 900px wide; no em dashes). Reply = JSON matching `Research`. CLI failure: fall back to `searchWeb` for `"<name> <year> <preview|results>"`, fetch the top URLs into `pages`, `factSheet: ''`, `confirmedStart: null`, `resultsOfficial: false`, `photo: null`. Both fail: null.
- `researchToCandidates`: re-fetch each page; use the fetched text when it is at least 500 chars, else the research copy. First candidate carries `imageUrl/photoCredit` from `photo`.

- [ ] Step 1: tests with a stub runner: valid JSON envelope parses to `Research`; `is_error` envelope triggers the search fallback (stub `searchWeb`); `researchToCandidates` prefers fetched text, falls back to the research copy when fetched text is short, and puts the photo on candidate 0 only.
- [ ] Steps 2-5: FAIL, implement, PASS + typecheck, commit.

### Task 4: Two social lanes

**Files:**
- Modify: `src/lib/social/rules.ts`, `src/lib/social/post.ts`, `scripts/social-post.ts`, `.github/workflows/social-post.yml`, `docs/social-posts.md`
- Test: `src/lib/social/post.test.ts`, `src/lib/social/rules.test.ts`

**Interfaces:**
- Produces: `SOCIAL_CONFIG.maxRacePostsPerDay = 1`; `type SocialLane = 'news' | 'race'`; `RACE_CAP_REACHED = 'race cap reached'`; `SocialDeps.postedSince(since: Date, lane: SocialLane)` (live: join `news_stories.race_kind` null = news, not null = race); `socialPostForStory(storyId, over?, opts?: { lane?: SocialLane; ignoreCap?: boolean })`; `socialCapReached(over?, lane = 'news')`.
- `social-post.ts` reads env `CAP` = `none` (default, today's behaviour) or `race` (respect the race allowance); the workflow gains input `cap` (choice none|race, default none).

- [ ] Step 1: tests: a race story with one race post today is skipped `race cap reached` while a news story the same day still posts; a news post today does not block a race story; `ignoreCap` posts regardless.
- [ ] Steps 2-5: FAIL, implement, PASS (`npx vitest run src/lib/social`), commit.

### Task 5: Daily run hands ultras to the race job

**Files:**
- Modify: `src/lib/news/must-cover.ts` (`gapsToFill` skips `topic === 'trail_ultra'`), `src/lib/news/run.ts` (after a publish whose bundle has `mustCover` of a `trail_ultra` event and `daysAfterEnd` of the matching edition in 0..7: `tagRaceStory(id, event, edition.start, 'roundup')`, ignore false)
- Test: `src/lib/news/must-cover.test.ts`, `src/lib/news/run.test.ts`

**Interfaces:** Consumes `tagRaceStory` (Task 1) via a new `RunDeps.tagRace(storyId, event, edition, kind)` dep (live = `tagRaceStory`) so run tests can assert it.

- [ ] Step 1: tests: `gapsToFill` returns no trail_ultra gaps but still returns a road event's; a run publishing a must-cover ultra bundle the day after its end calls `tagRace(..., 'roundup')`; one published mid-race does not.
- [ ] Steps 2-5: FAIL, implement, PASS (`npx vitest run src/lib/news`), commit.

### Task 6: The `news:race` command

**Files:**
- Create: `src/lib/news/race/run-race.ts`, Test: `src/lib/news/race/run-race.test.ts`
- Create: `scripts/news-race.ts`; Modify: `package.json` (`"news:race": "tsx --tsconfig tsconfig.json scripts/news-race.ts"`)

**Interfaces:**
- Consumes: Tasks 1-4; `storyDeps`, `runNews`, `queueBreakingPush`, `newsRunRow`.
- Produces: `runRace(opts: { now: Date; dryRun: boolean; event?: string; kind?: RaceKind; deps?: Partial<RaceDeps> }): Promise<{ published: { slug: string; event: string; kind: RaceKind }[]; skipped: { event: string; kind: RaceKind; reason: string }[] }>` with `RaceDeps = { due, research, toCandidates, runNews, tag, push, raceTags }`.

Per due edition (or the one named by `--event/--kind`, which bypasses timing but not the tag check):
1. `research`; null → skipped `research failed`.
2. Preview: `confirmedStart` set and ≠ `edition.start` → skipped `date not confirmed (<date>)`. Roundup: `!resultsOfficial` → skipped `no official results yet`.
3. `runNews({ now, dryRun, maxStories: 1, deps: { ...storyDeps(candidates, { note, headline }), sameEvent: async () => ({ match: null, costUsd: 0 }), social: (id) => socialPostForStory(id, {}, { lane: 'race' }), socialCapReached: () => socialCapReached({}, 'race') } })`. `note` = kind instruction ("A preview: the race has not started. Name only runners on the entrant list." / "A roundup from the official results.") + "\n\nResearch notes:\n" + `factSheet`. Headline = `"<name> <year> preview"` / `"<name> <year> results"`.
   The monthly ceiling needs no new code: `runNews` already stops at it (`withinCeiling`); do not set `mustCover` on the bundle.
4. Published and not dry run: `tag(...)`, `push(...)`. At most 3 stories per run (cost guard); the rest wait a day.
`scripts/news-race.ts`: flags `--event`, `--kind`, `--dry-run`, `--no-push`; writes a `news_runs` row with `{ race: true }` summary; prints `PUBLISHED:` / `SKIPPED:` lines like news-story.

- [ ] Step 1: tests with stubbed deps: preview with mismatched `confirmedStart` publishes nothing; roundup with `resultsOfficial:false` publishes nothing; a published preview is tagged and pushed once; dry run neither tags nor pushes; `sameEvent` passed to runNews always returns null.
- [ ] Step 2-4: FAIL, implement, PASS.
- [ ] Step 5: live dry run (cheap, one edition): `source ~/.hetzner/fmr-public.env; DATABASE_URL="$FMR_PUBLIC_URL" OPENROUTER_API_KEY=... npm run news:race -- --event "Winter Downs 100" --kind preview --dry-run`; read the draft in `news-dry-run/`; every runner named must appear in a saved page. Show Stephen the draft.
- [ ] Step 6: commit.

### Task 7: Roundup notes rewrite in place

**Files:** Modify `src/lib/news/race/run-race.ts`, `scripts/news-race.ts`; Test `run-race.test.ts`

**Interfaces:** `scripts/news-race.ts --event X --kind roundup --notes <file>`: requires an existing tagged roundup; runs `runNews` with `dryRun: true, outDir` and the notes appended to `note` as "Stephen was there. His notes: ..."; reads `<outDir>/<slug>.json` (`StoryToPublish`); `rewriteStory(storyId, draft: Draft)` updates `title, excerpt, content` keeping the slug and every existing `<figure>...</figure>` block after the first paragraph; no push, no social.

- [ ] Step 1: test `rewriteStory`'s content builder: figures preserved in order after paragraph 1; HTML escaped as `saveStory` does.
- [ ] Steps 2-5: FAIL, implement, PASS, commit.

### Task 8: Stephen's photos

**Files:** Create `src/lib/news/race/photos.ts` (+ test), `scripts/news-race-photos.ts`; Modify `package.json` (`news:race-photos`)

**Interfaces:**
- `insertFigures(content: string, figures: { url: string; alt: string; caption: string }[]): string`: after the first `</p>`, skipping any figure whose `src` is already in the content.
- Script `npm run news:race-photos -- <story id> <dir>`: images in `dir` sorted by name; first = hero (`stampImage(buf, 'Photo: Film My Run')` → `news/<slug>-hero-<n>.webp`), rest = body (`sharp.resize(1600).webp(82)` → `news/<slug>-photo-<n>.webp`); captions from `captions.txt` (one line per body image, else ""); sets `image_url`, `photo_credit: 'Film My Run'`, `image_source_width` (hero's original width). Then: social row missing, or `skipped` with reason in (`no photo`, `branded fallback`, `photo too small`) → `gh workflow run social-post.yml -f story_id=<id> -f cap=race`. Any other row → print why it won't post. Grading stays manual.

- [ ] Step 1: tests for `insertFigures` (order, idempotent on re-run) and the "should it post" decision (`shouldPostAfterPhotos(row: { status: string; reason: string | null } | null): boolean`).
- [ ] Steps 2-5: FAIL, implement, PASS, commit.

### Task 9: Schedule, launch, docs

**Files:** Create `.github/workflows/news-race.yml`, `docs/news-race.md`; Modify `CLAUDE.md` (one line under "Where to find more"), `~/.claude/skills/news-story/SKILL.md` (pointer to news:race and news:race-photos).

- Workflow: cron `47 6 * * *` plus `workflow_dispatch` (inputs `event`, `kind`, `dry_run` default true); `concurrency: { group: news-daily }`; same env block as News daily (DB, OpenRouter, Claude OAuth + credit, R2, Resend, META_*); installs `@anthropic-ai/claude-code`.
- Launch: apply the migration (Coolify start runs `prisma migrate deploy`; push, then confirm the columns with `~/bin/ro-sql fmr "select race_kind from news_stories limit 1"`); tag story 183: `tagRaceStory(183, 'Winter Downs 200', '2026-12-09', 'preview')` via a one-off `npx tsx` run against the Hetzner DB.
- `docs/news-race.md` says: when a preview is skipped `date not confirmed (<date>)`, update that edition in `must-cover.json` by hand (the job never commits).
- [ ] Step 1: write workflow + docs; Step 2: push; verify a news page returns 200 and the columns exist; Step 3: tag 183; Step 4: `gh workflow run news-race.yml -f dry_run=true`, read the log: lists due editions and dry-run drafts only. Step 5: commit docs.
- The first live run happens on the cron the next morning; report its result to Stephen.
