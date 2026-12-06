# Handover history

Dated status entries moved out of CLAUDE.md. Newest first.

## 1 Dec 2026: SEO audit fixes and runner bio rewrite (finished; Stephen: leave as is)

- **Audit.** Claude SEO plugin audit (`~/Developer/seo-audits/filmmyrun.com-audit/`, ACTION-PLAN.md) scored 64/100.
  Search Console (90 days to 29 Nov): 228k impressions, 1.24k clicks, average position 8.8; runner pages carry
  most impressions, famous runners at position 8-10 with almost no clicks.
- **Shipped and checked live:** robots.txt no longer blocks `/_next/` (cd02adb); blog page numbers are real links
  and `/news?page=N` works (1ab2ee8); `/blog/rss.xml` exists (784678a); each calculator has its own URL under
  `/tools/calculators/<id>`, old `?calc=` links 308 there, sitemap gains them plus 67 shop products and the quiz,
  shoe finder and StoneTracker (be1822e); runner titles lead with the first listed win ("Pam Reed: Badwater 135
  winner, results", never a count; 334 of 564) and descriptions end on a sentence (77b1009).
- **Runner bios rewritten** to stop repeating themselves (6f909f5, 209b61e): 441 of 564 reworded in session (no
  API spend), every number checked against the old bio, Jacob Adkin's dropped fact restored by hand. No bio states
  the UTMB Index any more (the fact box shows it live; prose went stale). `bioStyleProblems` in
  `src/lib/runners/checks.ts` now blocks any UTMB Index mention, more than one "He/She won" opener, more than two
  "At the" and the "<nationality> runner who races for" opening, for new, automatic and monthly-revised bios.
  `scripts/runners-rebio.ts` rewords bios in place (bio only, same checks, `--dry-run`).
- **Left as is (Stephen):** Madalina Florea's bio (every rewrite failed the fact check); 15 bios with three or more
  "At the" openers. Backups of every old bio: `runners-work/rebio/` (git-ignored).
- **Not changed:** pages that don't exist still return 200 with noindex (root `loading.tsx`); fixing means
  restructuring loading, not worth it while noindex holds.

## 26 Nov 2026: social posts, one a day

- Stephen saw the test posts and asked for **at most one post a day**, and no worry when there's no suitable story.
  `SOCIAL_CONFIG.maxPostsPerDay` is now 1. The daily news run publishes all its stories first, then posts only the
  newest one with a usable photo (`planSocialRun`); the others get a free skipped row (`not chosen today`, their
  photo problem, or `daily cap reached`). The news email no longer lists those expected skips (`isQuietSkip`);
  posted, partial and failed still show. `/admin/social` lists everything. `news:publish` still posts at once.

## 26 Nov 2026: news stories to Facebook and Instagram (built, switched off)

- **What.** After a news story is published (`runNews`, `news:story`, `news:publish`), `socialPostForStory()`
  (`src/lib/social/post.ts`) makes a 1080x1350 card (photo on top, dark panel, tag pill, headline with key words in
  the brand orange, photo credit, logo) and Claude writes the card headline and captions; then it posts to the
  Facebook Page and Instagram through the Graph API. Full write-up and the Meta setup steps: `docs/social-posts.md`.
- **Off until Stephen says.** Nothing posts unless the `/admin/social` switch is on (default off) and the
  five Meta GitHub secrets are set (`META_FB_PAGE_ID`, `META_IG_USER_ID`, `META_FB_PAGE_ACCESS_TOKEN`,
  `META_FB_PAGE_USERNAME_EXPECTED`, `META_IG_USERNAME_EXPECTED`). **Account lock:** Stephen's Meta login also runs
  NoblePro's Pages and Instagram, so before every post Meta is asked who the Page, the Instagram account and the
  token really are; unless both usernames are `filmmyrun` and the token is that Page's, nothing is posted and the
  switch turns itself off. Until then each story still gets
  a "skipped" row with its card and captions, so the admin page shows what would have gone out.
- **Rules.** No post without a real source photo at least 1080px wide (new column `news_stories.image_source_width`,
  migration `20261126100000_social_posts`; older stories have none and are skipped); 1 post per UK day (was 3, see
  below); one row per
  story, never posted twice; never throws into the news run.
- **To do (Stephen):** run the migration on deploy (`prisma migrate deploy`), set up Meta (doc), add the three
  secrets, look at a few skipped rows on `/admin/social`, then switch on.

## 19 Nov 2026: newsletter on time, checked, once

- **On time.** GitHub's Monday cron started 6 to 10 hours late every week. The server now stages the draft itself
  from 07:00 London (`src/lib/newsletter/weekly.ts`, 5-minute tick in `src/instrumentation.ts`, up to 3 tries). No
  draft by 12:00: one email to `NEWSLETTER_ADMIN_EMAIL` plus a Sentry error. The GitHub workflow is a backup at 09:17.
- **Once.** `stageDraft` (`src/lib/newsletter/stage.ts`) returns today's draft if one exists (London day), so the
  timer and GitHub can't make two; `"force": true` in the POST body makes a fresh one. Sending was already once-only
  (atomic draft → sending claim, tested).
- **Checks** (`src/lib/newsletter/checks.ts`): the same link twice, news with no blurb, news linking to /news, a
  greeting naming the wrong day or "weekend" on a weekday, a parkrun card when the last parkrun was over 6 days ago.
  Shown in red at the top of the draft email (subject says "N to check"), in the editor's send dialog, and on the
  emailed confirmation page. Warnings only, never blocks. Run over issues 44-51: caught #49's archive = latest post,
  and "Happy weekend" on a Monday in all eight.
- **Builder fixes**: the archive pick skips this issue's latest post; parkrun card only for runs in the last 6 days
  (was 9, which let the previous weekend's run in).
- **Tests**: `src/lib/newsletter-auto-populate.test.ts` builds a whole draft from fixed data; `checks.test.ts`,
  `weekly.test.ts`. CI: `.github/workflows/test.yml` (typecheck + tests on push); Railway's "Wait for CI" is Stephen's
  switch.

## 11 Nov 2026: RunGuessr live; games restyled

- **RunGuessr** (`/games/runguessr`): daily race quiz, five races (photo, elevation profile, course outline), four
  options, clues cost 200 of each race's 1,000. Same five for everyone, changing at midnight London time; streak and
  stats in localStorage (`runguessr:v1`); practice fives after the daily. Logic and tests in `src/lib/runguessr/`.
- **Data** is `public/games/runguessr/races.json` (104 races), built from `docs/race-game/` (races.json, build_game.py;
  course GPX from ultra-course-data, OSM, organisers and goandrace.com). Photos are Wikimedia Commons (CC BY/SA,
  CC0, PD; no NC), each graded by eye in `docs/race-game/grades.json` (q quiz, r answer screen only, x dropped), on R2
  at `runguessr/photos/`. Credit shows under every photo. New races and month/route/hook gaps: `docs/race-game/`.
- **Organiser photos**: Stephen says replies granting use came back; not yet seen by Claude, so none added.
- **Games look**: shared `src/components/games/GameHero.tsx` (dark contour band, race-bib day number), used by
  `/games` (new hub), RunGuessr and Fartlex (logic untouched; tiles flip on submit). Header treats the three game
  pages as dark-hero pages. Homepage strip now shows both games.

## 10 Nov 2026: Claude first on the Max plan API credit; site assistant public

- **The credit.** Stephen's Max plan includes $100 a month of Claude API credit (monthly, not weekly; expires
  unused; doesn't cover Claude Code). `ANTHROPIC_CREDIT_API_KEY` draws on it: Stephen has never bought credit and
  auto-reload is off, so calls that succeed are paid from the Max credit, and his card can't be charged. When the
  month's credit runs out, calls 400 and fall back to OpenRouter until the next month's arrives. The "$100 prepaid
  credit" of 12 Oct was this credit being claimed.
- **Claude first everywhere** (654051e, `docs/llm.md`): `completeText` / `completeTextWithImage` try Claude
  directly: Haiku 5.5 for extraction, Sonnet 5.5 for `JUDGE_MODEL` (Shoe Finder review checks and image
  verification), Opus 5.5 for `WRITING_MODEL`. News and runner profiles keep `claude -p` (subscription) first, then
  the credit on Opus 5.5, then OpenRouter. News sort/group and Jev unchanged. YES/NO checks now ignore leading
  markdown bold, which Sonnet adds. Same day: morning-briefing, content-autopilot and zwift.run's Jarvis assistant.
- **Site assistant on Sonnet 5.5, core plus search** (0d95e5c, 48a3a75, `docs/assistant.md`). The whole pack in
  every prompt was 95k tokens, ~$0.24 a cold question on Sonnet. Now facts, YouTube figures, every race result,
  films and a page list are the cached core (~20k tokens); page text, blog posts, news and runner profiles (full
  text since 48a3a75, 2,886 passages) are searched per question (BM25 in `src/lib/assistant/search.ts`, ported from
  zwift.run). Measured: ~$0.06 cold, ~1p within the 5-minute cache. Ask Wilson shares `complete()`, so it is on
  Sonnet too (its own 18 KB pack, ~$0.02 cold).
- **Public for everyone** since 10 Nov (`ASSISTANT_PUBLIC=true`). Limits unchanged: 15 messages/10 min and 60/day
  per IP, `ASSISTANT_DAILY_USD` default $1 (worst case ~$30/month). Log at `/admin/assistant`.
- **Training page** (013132e): "The Film My Run app is out now on iPhone", not "coming".
- **Review on 10 Dec 2026** (in Stephen's Google Calendar): a month of questions, cost, spam, unanswered questions,
  and how much of the $100 everything used (Console > Billing > Promotional credits).

## 23 Oct 2026: site stats page; assistant reply fix

- **/admin/stats** (885343f): traffic, most-read posts and news, tools and games, newsletter by source, accounts,
  paying members, shop, iPhone app, referrers, outbound clicks. Queries in `src/lib/admin-stats.ts`. New
  `site_events` table (migration 20261023120000): tool uses via `track()` in `src/lib/track.ts` and the
  `useRequireAuth({ tool })` option (sign-in walls counted separately), outbound clicks from `Analytics.tsx`, app API
  calls from `withAppApi`. Those three only count from 23 Oct. Not yet seen signed in.
- **Assistant** (2aa08c1): low reasoning effort and 1,500 reply tokens. At 600, Haiku 5.5 could spend the whole
  budget thinking and return nothing, which showed visitors "not available" (found on zwift.run's copy).
- Uncommitted shoe-finder work from another session was left alone.

## 22 Oct 2026: site chat assistant, POV page made honest

**Site assistant** (`docs/assistant.md`; commits `97fd8f9` to `db929d9`)
- Chat bubble answering visitors about Stephen and the site. Claude Haiku 5.5 via OpenRouter (`ASSISTANT_MODEL`), the
  whole knowledge pack as a cached system prompt, no retrieval. Rules in `src/lib/assistant/chat.ts`: third person,
  answer only from the pack, say "don't know" + /contact, treadmill/Zwift/NoblePro to zwift.run, no medical advice, no
  personal details beyond facts.md, stay on topic, light running humour in small talk only, no em dashes.
- Pack: `content/assistant/pack.md` from `npm run assistant:pack` (facts.md + every sitemap page + the YouTube channel's
  25 most-viewed videos with real counts; needs `YOUTUBE_API_KEY` in .env). ~75k tokens as Claude counts them.
  `content/assistant/facts.md` is Stephen's and wins over everything; he confirmed family, Worthing, degree, John
  Kettley / A Tribe of Toffs, Ruth / The 45s, Arc of Attrition presenting.
- Measured cost: ~0.75p for a conversation's first message (cache write), ~0.07p each after; caching confirmed in the
  Railway log line `assistant: $..., N/M prompt tokens cached`. Limits: 15 msgs/10 min and 60/day per IP (in memory),
  `ASSISTANT_DAILY_USD` cap (default $1).
- Log: `assistant_messages` table (migration `20261022150000`), read at `/admin/assistant` (CHAT_ADMIN_EMAIL gate,
  also in middleware). Test conversations are under session `claude-test-22oct`.
- "Can I help?" nudge: page-aware line beside the bubble after 25 s, or half-way down a page after 8 s; hides after
  15 s; once per 7 days per browser; never on contact/account/admin/checkout/login/games. `?assistant=1` resets it.
- Tested live: 14 questions plus off-topic (football), unknown (pizza, Lakeland shoes), small talk; all handled. One
  small-talk joke ("my legs do all the hard work") didn't quite land; offered Stephen example jokes in his style.
- **State:** public for every visitor since 10 Nov 2026 (`ASSISTANT_ENABLED=true`, `ASSISTANT_PUBLIC=true` on
  Railway), on Sonnet 5.5 with core-plus-search (`docs/assistant.md`).
- **Open:** Stephen's PBs for facts.md (it currently infers the marathon PB from a blog post); "unanswered" filter and
  weekly email of unanswered questions offered, not built; app version planned after 1.0 (filmmyrun-ios
  `docs/superpowers/specs/2026-10-22-site-assistant-in-app-design.md`).

**POV Race Coverage page** (`c87d2a9`)
- Every race card named a different race from the video it played ("UTMB 171km, 850K+" played CCC 2018, 317K) and the
  view counts were invented. Cards now describe their own videos (`src/app/services/pov-race-coverage/races.ts`), with
  live counts and the channel total via `youtube-stats.ts`, like the documentary page. No count shown rather than a
  made-up one if YouTube is down. Distances left blank for UTMB, TDS and Ben Nevis Ultra until Stephen gives them.
- "200+ races filmed", "15 years", "12 countries" are unverified and unchanged. Other service pages may carry invented
  figures the same way; not checked.

## 2-3 Oct 2026: news fixes, must-cover races, Ask Stephen busy switch, Fartlex

**News pipeline**
- New feeds: Run Ultra, RunABC North, Runner's World UK (`rss-fetcher.ts`). The page extractor takes the biggest `<article>` with 3+ paragraphs, else `<main>` (Run Ultra's first `<article>` is a related-post card). Unreadable page: the feed's own `content:encoded` is used.
- **One item = one story** (Stephen): `isRoundUp(title)` in `sort.ts` settles weekly updates/round-ups as not news before any model call; the writer takes only this event's part of a multi-event source; `ruleProblems` flags a story that names its own source ("Run Ultra's update"), and the voice says sources are credited at the end only.
- **Must-cover list**: `src/lib/news/must-cover.json` (61 races, dates to end 2027; 19 estimated, Barkley and Skyline Scotland are windows) + `must-cover.ts`. From 21 days before to 7 after an edition its stories go first, outside the 4-a-day cap, never stale; 1-3 days after the finish with nothing published the run searches and writes it (gap fill). Writer is told to name British runners. Refresh the dates each autumn.
- **Trail beats road/track**: `bundleImportance` takes 2 off road and track unless a title says world record/best; classic-round records (Bob Graham etc.) are in the sorters' 8-9 tier. Sorter calibration not re-run.
- Stories published by hand: Karen Nash (13 Valleys), Bodis Spartathlon record. The mixed round-up story was set to held by Stephen.
- First daily run with all of this: 3 Oct 05:30. Read its report.

**Ask Stephen**
- `/admin/inbox` has an "I'm busy" / "I'm back" toggle (`settings` key `chat_busy`); `GET /api/app/v1/chat/thread` carries `stephenBusy`.

**Fartlex** (daily word game; launched as Word Run, renamed the same day)
- `/games/fartlex` (`/games/word-run` 308s to it), `/api/app/v1/word-run` for the app. Code lives in `src/lib/word-run/` and keeps that name; `GAME_NAME` is the display name.
- 364 answers with facts (`answers.ts`): 104 each of 4/5/6 letters, 52 of 7 = no repeat until Oct 2027, then each list repeats in a seeded shuffle. Add words only at the END of a list, run `scripts/word-run-words.ts`, and copy `public/games/fartlex/words-*.txt` to the iOS app.
- Lengths by weekday: 4 Mon-Tue, 5 Wed-Thu, 6 Fri-Sat, 7 Sun; 4 letters get 7 guesses. Streak in localStorage (`wordrun:v1`, kept through the rename).
- Found via: homepage strip (`FartlexStrip`), For Runners menu, Tools card, sitemap, share card `/games/fartlex/og`. The 7:30 news push adds "Today's Fartlex is ready: N letters."

**Missing pages**
- The root `loading.tsx` streams every page, so a missing story/post/runner/film/product returned 200 with `index, follow`. Their `generateMetadata` now returns `robots: noindex`. A true 404 would mean dropping the loading screen. Unknown routes were already 404.

## Moved from CLAUDE.md on 3 Oct 2026

## Migration — complete

The WordPress migration is done: Railway project and Postgres live, R2 bucket
holding the 2.6GB of images, 212 posts and the race results imported, a Stripe
account configured (nothing in this repo uses it yet), and DNS switched. The site serves from **filmmyrun.com**.

(Superseded since: Stripe is now used by the shop and club, see docs/architecture.md "Tech Stack".)

## 2 Dec 2026: books
- Every live book has a page with Amazon buttons: /book (It's Only 100 Miles), /book/first-youve-got-to-finish, /book/parkrun-controversies, /book/runners-what-are-we-like; index /books; Books section at the bottom of /shop.
- ASINs, UK prices and covers: src/lib/books.ts. UK Associates tag filmmyrun0a-21; no US Associates account, so Amazon.com links are untagged.
- 6 Dec 2026: added Runners' Word Search (paperback B0HV1TPC4F, £6.99) at /book/runners-word-search (generic page).
- To do: parkrun Controversies paperback ASIN once KDP review finishes (asin is blank, so the button is hidden). Prices are typed in; update books.ts if a price changes on KDP.
