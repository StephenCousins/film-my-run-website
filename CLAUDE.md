# Film My Run Website

**Film My Run** (filmmyrun.com; filmmyrun.co.uk 301s to it) is Stephen Cousins's running site, rebuilt from his
old WordPress blog: race blog and reports (2011 on), synthesised trail/ultra news, runner profiles, running tools,
race results dashboard, documentary film showcase, filmmaking services, and a shop. Next.js 15 App Router, Prisma on
Railway Postgres, NextAuth, Stripe, images on Cloudflare R2. Railway auto-deploys on push to `main`.

There is no CMS admin panel: Stephen writes content, Claude designs pages, uploads images and writes to the database.
Stephen is not a professional coder: explain each change plainly, and never delete a feature without his approval.

Dated session logs and handover history: `docs/HANDOVER.md` (read it before resuming work).

## Commands

```bash
npm install
npm run dev
npm run build            # check the route table: DB-backed pages must be ƒ, not ○ (see traps)
npm test                 # vitest, tests colocated as *.test.ts
npm run typecheck
npm run lint
npx prisma migrate dev   # local; production: npx prisma migrate deploy
npx prisma generate
npm run db:seed
npm run shoes -- <cmd>   # Shoe Finder CLI (docs/shoe-finder.md)
npm run news:daily | news:story | news:publish
```

After adding a dependency, run `npm install` so `package-lock.json` is in sync before pushing: Railway uses `npm ci`.

## Rules and traps

- **Prisma uses snake_case for every model and field**, and models are plural: `prisma.posts`, `post.featured_image`,
  relation `users` not `user`, compound key `provider_provider_account_id`. Check `prisma/schema.prisma` before
  writing DB code. Objects returned to the frontend use camelCase (`featuredImage: post.featured_image`). Getting this
  wrong breaks the build.
- **Every news story has a real photo, or it is not published** (Stephen, 13 Dec 2026). Any source's photo will do,
  credited (`Photo: <owner>`); `storyImage()` returns null rather than the branded card, the daily run then searches
  once more for coverage with a photo and otherwise holds the story (`no photo`). Each photo is first checked
  against the story (`photoFits()`, 25 Dec 2026): one that clearly shows another race or person is skipped. Search can't see fresh
  Instagram posts, which is where most race photos are: find one there (logged-in browser, `/p/<code>/media/?size=l`). `news:publish` refuses without one; add a photo
  by hand with `news:race-photos -- <id> <dir> --credit "<owner>"`.
  An owner asks for their photo back: `news:unimage <id>` swaps in another source's photo (or one from a fresh
  search), drops their body figures and deletes their images from R2; with no replacement it takes the story down.
- **Images always use the full R2 public URL** (`https://pub-dbf37311fd7c4d94b4e1f0eb78ebdd18.r2.dev/...`), never a
  relative path or an old WordPress URL. `images.filmmyrun.co.uk` was never set up and does not resolve. Patterns
  and upload script: `docs/images-r2.md`.
- **The database is unreachable from the build container.** Railway's `DATABASE_URL` points at
  `postgres.railway.internal`, which only resolves once the app is running. Any page that reads the database and gets
  statically prerendered silently ships whatever its error path produces, and the deploy still looks green (this
  shipped a sitemap with no posts, and stale film view counts). **Any DB-backed page needs
  `export const dynamic = 'force-dynamic'`** (`ƒ` in the build output is right, `○` is the trap), with
  `unstable_cache` if you want to avoid a query per request. To verify such a page after deploy, read the RSC payload
  (`curl -H "RSC: 1" <url>`), not the HTML: several pages don't put their body in the prerendered HTML.
- **Behind Railway's proxy `req.url` is `http://localhost:8080/...`.** Never build a redirect from it
  (`new URL(path, req.url)`); send a relative `Location` instead. This shipped once (20 Oct 2026, old permalinks).
- **Next.js metadata `alternates` does not deep-merge.** A page that sets its own `alternates` (for a canonical)
  replaces the parent's wholesale. Put document-wide `<link>` tags in the root layout's `<head>`.
- **YouTube `maxresdefault.jpg` only exists above 720p.** Older uploads 404. Probe maxres → sd → hq and check the
  response is a real image (>5KB; YouTube also serves a ~1KB grey placeholder).
- **Strava embeds need a per-activity `data-token`** on recent activities, else the iframe shows "Error code: EEE".
  Store it in the post's `meta.strava_embed_token`; `applyStravaEmbedToken()` injects it at render.
- **LLM calls go through `src/lib/llm.ts`.** News writing and checking: `claude -p` first, then the Max plan's API
  credit (`ANTHROPIC_CREDIT_API_KEY`), then OpenRouter. News sort and group (since 19 Nov 2026): the credit first
  (Sonnet 5.5 / Opus 5.5), then `claude -p`, then OpenRouter; a dead OpenRouter key switches it off for the rest of
  the run. Jev is out of the daily run. Extra-coverage search: Claude's web search tool on the credit, then
  OpenRouter's web plugin, skipped if both fail. An empty key counts as unset. The £15 news ceiling is OpenRouter
  spend only (`news_runs.cost_usd`); key calls go to their own $100/month budget (`news_runs.claude_cost_usd`,
  `NEWS_CONFIG.claudeCreditMonthlyUsd`), and the key is skipped for the run once that is reached or Anthropic says
  the credit is used up. Everything else: the credit first, then OpenRouter. Details: `docs/llm.md`.
- **Blog posts:** read `BLOG-WRITING-INSTRUCTIONS.md` first. The transcript says what happened; the post retells it
  in original prose in Stephen's voice, never copied from the transcript. Tracking: `BLOG-POST-PROJECT.md`.
- `/tools/racescript` is live but unlinked and has never worked in production (`docs/architecture.md`).

## Where to find more

- `docs/HANDOVER.md`: dated history and recent session state; read before resuming work.
- `docs/architecture.md`: tech stack, site map, original SQL schema, every API route, external services and env
  vars, SEO, Sentry, content workflow, RaceScript's problems, pending tasks. Read before adding a route or page.
- `docs/design-system.md`: brand colours, logo variants, typography, animation and dark-mode rules. Read before UI work.
- `docs/images-r2.md`: R2 URL patterns, upload script, R2 env vars. Read before adding or moving images.
- `docs/llm.md`: LLM routing, models per job, costs, Jev decision model. Read before adding or changing an LLM call.
- `docs/assistant.md`: the site chat assistant: knowledge pack (`npm run assistant:pack`), switches, cost cap, log.
- `docs/app-api.md`: the iOS app's `/api/app/v1/*` endpoints.
- `docs/bot-protection.md`: newsletter double opt-in, Turnstile (env vars, rollout, app vs browser), honeypot, rate limits.
- `docs/news-race.md`: race previews and roundups (`news:race`, `news:race-photos`): schedule, skip reasons, `--notes`, own photos.
- `docs/social-posts.md`: published news stories to Facebook + Instagram (`src/lib/social/`, `/admin/social`): photo
  rule, one post per UK day (a run posts only its newest eligible story; a quiet day is fine), on/off switch
  (default off), the account lock (Film My Run's accounts only, never NoblePro's), Meta setup steps.
- `docs/shoe-finder.md`: Shoe Finder weekly pipeline, gate, images, CLI, data model (current). Older catalogue
  notes: `docs/shoes/catalogue-notes.md`.
- Runner profiles: `docs/runners/system.md` (how it works) and `docs/runners/HOW-TO.md` (recipe for adding runners).
- `docs/news/`: news sorter calibration checks.
- `docs/route-comparison.md`: GPX/FIT parsing, device vs GPS distance, zones, axes. Read before touching
  `src/lib/route-comparison/`.
- `docs/youtube-stats.md`: live view counts on `/services/documentary-films`, the cache, the two channel IDs.
- `docs/superpowers/`: specs and plans for past features.
