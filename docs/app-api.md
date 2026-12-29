# App API (`/api/app/v1/`)

Routes the Film My Run iPhone app calls. Added 11 September 2026 (milestone M5-W of the app spec). They are **aliases**: each one imports the existing route's handler and adds per-IP rate limiting and `Cache-Control`. The existing routes are untouched, so the website's own tools work exactly as before. Do not change a v1 response shape; add `/v2/` instead.

| Method | Path | Same handler as | Limit / min | Cache |
|---|---|---|---|---|
| GET | `/api/app/v1/how-fast/parkrun?id=` | `/api/how-fast/parkrun` | 30 | none |
| POST | `/api/app/v1/how-fast/parkrun/refresh` `{ id }` | `/api/how-fast/parkrun/refresh` | 6 | none |
| GET | `/api/app/v1/how-fast/po10?id=` | `/api/how-fast/po10` | 30 | none |
| POST | `/api/app/v1/how-fast/po10/refresh` `{ id }` | `/api/how-fast/po10/refresh` | 6 | none |
| GET | `/api/app/v1/shoes?terrain=&category=&brand=&sort=&minDrop=&maxDrop=&search=` | `/api/shoes?withReviews=1` | 60 | 1 h |
| GET | `/api/app/v1/partner-offers` | new | 60 | 1 h |
| GET | `/api/app/v1/latest-video` | new | 60 | 1 h |
| GET | `/api/app/v1/promo` | new | 60 | 15 min |
| POST | `/api/app/v1/newsletter` `{ email }` | `/api/newsletter/subscribe` | 10 | none |
| GET | `/api/app/v1/chat/thread` | new | 30 | none |
| POST | `/api/app/v1/chat/messages` `{ name, email, text }` | new | 6 | none |
| POST | `/api/app/v1/auth/code` `{ email }` | new | 20 | none |
| POST | `/api/app/v1/auth/verify` `{ email, code }` | new | 30 | none |
| POST | `/api/app/v1/auth/apple` `{ identityToken, name? }` | new | 30 | optional bearer (links Apple to that member) |
| GET | `/api/app/v1/auth/me` | new | 60 | none |
| POST | `/api/app/v1/auth/signout` | new | 60 | none |
| GET | `/api/app/v1/orders` | new | 60 | none |
| GET | `/api/app/v1/orders/{id}` | new | 60 | none |

Bot protection (17 Dec 2026, `docs/bot-protection.md`): `auth/code` and `newsletter` ask BROWSER callers (an `Origin` or `Sec-Fetch-*` header, or `source: "web"`) for a Cloudflare Turnstile token; the app sends none of those and is not asked. `newsletter` is double opt-in: it answers `{ ok: true, message }` with "Check your inbox to confirm..." and only adds the address once its owner clicks the emailed link.

Over the limit: `429` with `Retry-After` seconds and `{ ok: false, error: "Too many requests" }`. Every response carries `X-FMR-API: v1`. The limiter is in-memory per instance (`src/lib/app-api/rate-limit.ts`), like `/api/track`.

## Response shapes

**how-fast/parkrun** — `{ ok, cached, needsRefresh, athlete: { name, athleteId, totalRuns, stats: { bestSeconds, bestTime, averageTime, typicalAvgTime, recentAvgTime, pbEvent, pbDate, pbAge, trend, trendMessage, avgAgeGrade, recentAvgAgeGrade, outlierCount, normalRunCount } | null, recentResults[], allResults[] }, comparison: { percentile, abilityLevel, ratingMessage, timeSeconds, timeStr, parkrunComparisons, distanceComparison } | null }`. Results: `{ event, runDate, runNumber, position, time, time_seconds, ageGrade, pb }`. Errors: `400` bad id, `404` no results, `500` scrape failed.

**how-fast/po10** — `{ ok, cached, needsRefresh, athlete: { name, athleteId, club, ageGroup, gender, pbs: { [distance]: { time, seconds, timeFormatted } } }, stats: { distances: [{ distance, distanceName, time, seconds, percentile, abilityLevel }], … } }`.

**shoes** — see `docs/shoe-finder.md` for the discovery/publish/image pipeline behind this catalogue. `{ shoes: [{ id, brand, model, slug, terrain, category, dropMm, weightG, stackHeightMm, priceGbp, releaseYear, description, imageUrl, buyUrl, avgScore, reviewCount, userAvgScore, userRatingCount, lastReviewed, supersededBySlug, reviews: [{ source, sourceName, sourceUrl, expertScore, userScore, userCount, summary }] }], meta: { brands[], categories[], total, labels: { categories, sources, terrains } } }`. The alias always calls the site route with `withReviews=1` and `includeSuperseded=1`, so `reviews` is present and superseded shoes (an older version whose successor has published; `supersededBySlug` names the successor) stay in the list — the app has no query for them and a runner still wearing the old version must still find it. `myRating` was removed on 13 September 2026 (it was always `null` for the app, which sends no session). The public `/api/shoes` omits `reviews` unless asked and hides superseded shoes unless `includeSuperseded=1`; per-shoe reviews are also at `/api/shoes/[slug]`, and a signed-in user's own ratings at `/api/shoes/my-ratings` (`{ ratings: { [shoeId]: number } }`). `sourceName` (25 Oct 2026) is what to show for the source: the site name, or the host for `other` ("rtings.com"). "Top rated" (`sort=score`, the default) and `sort=user_rating` rank by `(n·avg + 5·C) / (n + 5)`, C the catalogue mean of rated shoes, as the app does.

**partner-offers** — `{ offers: [{ id, partner, title, body, url, logoUrl, startsAt, endsAt }] }`, filtered to today's date. Edit `content/app/partner-offers.json` and push.

**promo** (2 Dec 2026) — `{ promo: { id, kind: "link" | "newsletter", title, body, imageUrl, button, url, startsAt, endsAt } | null }`: the app's pop-up advert, the first entry in `content/app/promos.json` whose dates include today. Edit that file and push. The app shows each `id` once per phone, so a new promo needs a new id. `link` opens `url` (a `filmmyrun://` link goes to that screen in the app, anything else opens in the in-app browser); `newsletter` shows an email field that posts to `/api/app/v1/newsletter`. Never sell the ultra guide or FMR Club through a `link` promo to the web (App Review 3.1.1): point those at their `filmmyrun://` screen.

**latest-video** — `{ video: { id, title, publishedAt, thumbnailUrl, url } }` from the channel's public Atom feed (no API key). `503` if the feed is down.

**chat/thread** — "Ask Stephen" (see `docs/superpowers/specs/2026-09-16-pro-page-chat-design.md` §3 in the app repository). Requires `X-FMR-Install: <uuid>`; no Pro proof needed — a lapsed subscriber can still read what Stephen wrote. `{ ok: true, thread: { id, messages: [{ id, from: "user" | "stephen", text, createdAt }] } | null }`, `null` when the install has no thread yet. `400 { ok: false, error }` when the install header is missing or not a UUID.

**chat/messages** (POST `{ name, email, text }`) — requires `X-FMR-Install` and `X-FMR-Pro: <JWS>` (the StoreKit transaction's `jwsRepresentation`; the server decodes the payload without verifying Apple's signature in v1 — see the design doc for the known gap and the planned follow-up). A Debug build sends `X-FMR-Pro: debug-<installID>`, accepted only when that install id is in the server's `CHAT_DEBUG_INSTALL_IDS` (comma-separated, compared case-insensitively) — how Stephen's own phone is Pro before the App Store products exist. `{ ok: true, message: { id, from, text, createdAt } }`. `403 { ok: false, error: "Pro required" }` when the Pro header fails. `400 { ok: false, error }` when `text` (1–2000 chars, trimmed), `name` (1–80) or `email` fails validation. `429 { ok: false, error: "That's five today, Stephen will get back to you." }` after 5 user messages to the same install in one UTC day (checked against the database, independent of the per-IP limit above). Side effect: emails `CHAT_ADMIN_EMAIL` via Resend with the message and a link to the admin inbox thread (reply-to is the runner's address); a send failure is logged, not returned to the caller.

### Pro proof from Android (Google Play), 1 Dec 2026

`X-FMR-Pro` takes three forms, all accepted wherever the docs above say "Pro proof" (chat, `auth/pro`, shop member pricing, race pacing): the iOS StoreKit JWS (verified against Apple's chain since 1 Oct 2026, offline), `debug-<installId>`, and from the Android app `gp:<productId>:<purchaseToken>` (Play tokens contain no colons). `productId` must be `com.filmmyrun.app.pro.monthly` or `.pro.annual`. The server calls the Play Developer API `purchases.subscriptionsv2.get` for package `com.filmmyrun.app` and accepts when the subscription state is ACTIVE, IN_GRACE_PERIOD or CANCELED (a cancelled one runs to its end), a line item matches the product, and its `expiryTime` is in the future; that expiry is what `auth/pro` stamps on the account. Successes are cached in memory per token for 10 minutes; failures are not cached. A Google outage fails closed (not Pro) and is logged. Code: `src/lib/chat/pro.ts` (`checkPro`).

Needs `GOOGLE_PLAY_SERVICE_ACCOUNT` on Railway: the whole service-account JSON key file as one value. Without it every Android proof fails with reason `google not configured`; iOS is unaffected. One-time setup (Stephen):

1. Google Cloud console, any project you own (one tied to the Play developer account is tidiest): APIs and services > Library > enable **Google Play Android Developer API**.
2. IAM and admin > Service accounts > Create service account (e.g. `fmr-play-verify`). No Cloud roles needed.
3. Open it > Keys > Add key > Create new key > JSON. A `.json` file downloads; treat it as a password.
4. Play Console > Users and permissions > Invite new users > paste the service account's email (`...@<project>.iam.gserviceaccount.com`). Under App permissions add **Film My Run**, and tick **View financial data, orders, and cancellation survey responses** and **Manage orders and subscriptions**. Invite. (No Play Console "API access" linking step is needed any more.)
5. Railway > film-my-run-website service > Variables > `GOOGLE_PLAY_SERVICE_ACCOUNT` = the full contents of the JSON file. Redeploy.
6. Allow up to 24 hours for new permissions to reach the API; until then Google answers 401/403 and the server logs `Google Play verify failed 403`.

## Members

Email-code sign-in, no password. Every route but `auth/code` and `auth/verify` needs `Authorization: Bearer <token>` (the token from `auth/verify`); a missing or dead token answers `401 { ok: false, error: "signed_out" }`.

- **`POST /api/app/v1/auth/code` `{ email }`** — always `{ ok: true }` for a well-formed email (no account enumeration). Errors: `400 { ok: false, error: "bad_email" }`, `429 { ok: false, error: "too_many_codes" }` (five an hour per email, `Retry-After` seconds), `503 { ok: false, error: "email_unavailable" }` if Resend fails.
- **`POST /api/app/v1/auth/verify` `{ email, code }`** — `{ ok: true, token, member: { id, email, name } }`. Errors: `400 { ok: false, error: "bad_request" }` for a malformed body, `401 { ok: false, error: "wrong_code" }`, `410 { ok: false, error: "expired" }` (no code sent, code past its 10 minutes, or five wrong attempts).
- **`POST /api/app/v1/auth/apple` `{ identityToken, name? }`** (23 Sep 2026): Sign in with Apple from the app. The identity token is checked against Apple's keys for audience `com.filmmyrun.app`. The member is, in order: the account the Apple id is linked to (`accounts`, provider `apple`); the member signed in with the request's bearer; the account with the email Apple shares; or a new account on that email. Answers like `auth/verify`: `{ ok: true, token, member }`. Errors: `400 bad_request`, `401 apple_rejected`, `503 apple_unavailable`.
- **`POST /api/app/v1/auth/delete`** (bearer; 23 Sep 2026): deletes the account (App Store guideline 5.1.1(v)). A live website FMR Club subscription on Stripe is cancelled first. Orders are kept, with their account link removed. Sessions, Apple links, saved routes and shoe ratings go with the account. `{ ok: true }`; `401 signed_out`; `500 delete_failed`.
- **`GET /api/app/v1/auth/me`** — `{ ok: true, member: { id, email, name, proUntil } }` or `401 signed_out`. `proUntil` is an ISO date while the account is Pro (`users.access_tier = PRO` and `subscription_end` ahead, or no end for a hand-set account), else null.
- **`POST /api/app/v1/auth/pro`** — bearer + `X-FMR-Install` + `X-FMR-Pro` (the chat's proof). Stamps the account `access_tier = PRO`, `subscription_end = expiresDate` (never shortening a later date), so a Pro subscriber is Pro on the website and on every device signed into the account. `{ ok: true, member }`; `401 signed_out`, `400 bad_install`, `403 Pro required`. The app posts it after sign-in and whenever its StoreKit state refreshes.
- **`POST /api/app/v1/auth/signout`** — `{ ok: true }`, deletes only the session behind the bearer token.
- **`GET /api/app/v1/orders`** — `{ ok: true, orders: [{ id, placedAt, status: "paid" | "submitted" | "shipped", items: [{ slug, name, variant, quantity, pricePence, imageUrl }], totalPence, currency, trackingUrl }] }`, newest first. A `pending` order (payment not yet confirmed) never appears.
- **`GET /api/app/v1/orders/{id}`** — `{ ok: true, order: <same shape> }`. `400 { ok: false, error: "bad_id" }` for a non-numeric id; `404 { ok: false, error: "not_found" }` for someone else's order — deliberately 404, not 403, so a guess reveals nothing about whether the order exists.

`POST /api/shop/checkout` (website only, not app-api) now returns `{ url, member, reason? }`: `member: true` when the 10% discount (`STRIPE_MEMBER_COUPON`, alongside the other Stripe env vars) was applied at Stripe, for a signed-in member or for a valid `X-FMR-Pro` + `X-FMR-Install` proof from a subscriber who has not signed in; `club: true` alongside it when the account is a Club subscriber (15% via `STRIPE_CLUB_COUPON`, falling back to the member coupon when that is not set); `member: false` with `reason: "signed_out"` if a bearer token was sent but is dead, or `reason: "no_coupon"` if `STRIPE_MEMBER_COUPON` isn't set; no `reason` for a guest, who was never offered a discount to lose.

Sample responses are saved in the app repository under `Packages/FMRData/Tests/FMRDataTests/Fixtures/api/`.

## Races (race-day pacing, 25 Sep 2026)

One race database for Film My Run and Crew Notes: the Crew Notes race library,
read server to server (`/v1/partner` on the Crew Notes API, header
`X-Service-Key` = `CREWNOTES_PARTNER_KEY` here, `PARTNER_API_KEY` there) and
cached here for a day. Logic in `src/lib/races/handlers.ts`.

- `GET /api/app/v1/races` → `{ ok, races: [{ slug, name, courseName, country, distanceKm, elevationGainM, checkpointCount, verified }] }`.
  Anyone. Ultras only: races under 45 km or with fewer than two checkpoints are left out.
- `GET /api/app/v1/races?slug=utmb-occ` → `{ ok, course: { …summary, provenance, hasProfile, checkpoints: [{ name, distanceFromStartKm, elevationM, climbFromPrevM, cutoffElapsedMin }] } }`.
  FMR Club (X-FMR-Pro proof or a bearer for an FMR Club account), else 403.
  `climbFromPrevM` is the GPX climb on the leg into that checkpoint; null when
  the race has no track. `cutoffElapsedMin` is minutes from the gun.
- Crew Notes unreachable and nothing cached: 503.


## RunGuessr (11 Nov 2026)

Daily race quiz, the same five on the website and in the app. Logic in `src/lib/runguessr/`; data in
`public/games/runguessr/races.json`.

- `GET /api/app/v1/runguessr` → `{ ok, number, date, raceCount, rounds: [{ race, mode, photo, options }] }`. Anyone.
  `race` carries everything the round and its answer screen need (outline, profile, photos, facts). `mode` is
  `photo`, `profile` or `outline`. `?practice=1` gives a random five with `number: null`.
- `POST /api/app/v1/runguessr/record` `{ result?: { puzzle, answers: [5 race ids], clues: [5 × ["km","gain"] or "km,gain"] } }`
  → `{ ok, stats: { played, streak, bestStreak, lastPlayed, bestScore, totalScore }, today: { puzzle, answers, clues } | null }`.
  Bearer (app) or session cookie (website); 401 signed out. The server scores the game from that day's rounds; the
  first finished game for a puzzle wins. Table `runguessr_results`.

## Garmin (connect flow, 29 Nov 2026)

Garmin Connect Developer Program, Starter tier (accepted 29 Nov 2026; Activity + Training APIs). OAuth 2.0 with
PKCE. Logic in `src/lib/garmin/oauth.ts`. The link is a row in `accounts` (provider `garmin`, `provider_account_id` =
Garmin's user id, tokens in `access_token` / `refresh_token` / `expires_at`), so it cascades on account deletion.
Promises that bind this code: the Garmin section of `/privacy` and `/garmin/privacy` (data never sold, rented or
used for advertising; app runs deleted on disconnect or account deletion; app-only Garmin data not used for AI coaching).

- **`GET /api/app/v1/garmin`** (bearer) → `{ ok, available, connected }`. `available` is false until the keys are set.
- **`POST /api/app/v1/garmin`** (bearer) → `{ ok, url }`. The app opens `url` in `ASWebAuthenticationSession` with
  callback scheme `filmmyrun`. `503 garmin_unavailable` without keys.
- **`POST /api/app/v1/garmin/disconnect`** (bearer) → `{ ok }`. Deregisters at Garmin (best effort) and deletes the link.
- **`GET /api/garmin/callback`** (Garmin redirects here) → 302 to `filmmyrun://garmin?result=connected|denied|error`.
  No table for the handshake: `state` is HMAC-signed with the client secret, carries the member id and expires in
  15 minutes; the PKCE verifier is derived from the state with the same secret.
- **`POST /api/garmin/webhook`**: set as the push URL for Activities (Push mode, not Ping), Deregistration and User
  Permissions Change in the Developer Portal. Deregistration deletes the link; a permissions change is stored in
  `accounts.scope`. Activities: runs and walks only (`/RUN|WALK|HIK/` in `activityType`) go into `garmin_activities`
  with type, start, duration and distance; heart rate, route and everything else are dropped. Upserted by
  `summaryId` (Garmin re-sends edited activities). Rows hang off the `accounts` link, so they go on disconnect,
  deregistration or account deletion, and anything older than 60 days is deleted on each push.
- **`GET /api/app/v1/garmin/activities?from=<ISO>&to=<ISO>`** (bearer, range up to 90 days) → `{ ok, activities:
  [{ id: "garmin-<summaryId>", type, start, durationMinutes, distanceKm }] }`. The app feeds these to the same
  tick-off check as Apple Health, so a run recorded by both ticks its session once. `400 bad_range`.
- Account deletion (`auth/delete`) also deregisters at Garmin.

Env (Railway): `GARMIN_CLIENT_ID`, `GARMIN_CLIENT_SECRET`, optional `GARMIN_REDIRECT_URI` (default
`https://filmmyrun.com/api/garmin/callback`; must match the portal exactly).

- **`POST /api/app/v1/garmin/workouts`** (bearer) `{ date: "YYYY-MM-DD", name, description?, steps, replaceWorkoutId? }`
  → `{ ok, workoutId }`. Training API: creates the workout and schedules it on `date`; Garmin Connect syncs it to
  the watch. Plans are generated in the app, so the app sends the session as steps: `{ minutes, zone, recovery?,
  fastSecPerKm?, slowSecPerKm? }` or `{ repeat, steps: [...] }` (checked with zod in `src/lib/garmin/workouts.ts`).
  `replaceWorkoutId` (the id a previous send returned) is deleted first, so a resend never leaves two. Errors:
  `400 bad_workout`, `409 garmin_not_connected`, `502 garmin_failed`, `503 garmin_unavailable`.

## Garmin Connect for Coach (web flow, 23 Dec 2026)

The same Garmin client id also links Garmin users on the web for Stephen's Coach agent. Logic in
`src/lib/garmin/connect.ts`; tables `garmin_oauth_states`, `garmin_connections`, `garmin_push_events`. Separate from
the app's `accounts` link. Privacy promises: `/garmin/privacy` (AI coaching via Grok Bot only for people who connect
here; hosting on Railway and Hetzner Cloud).

- **`GET /api/garmin/auth`** → 302 to Garmin's consent page. State `coach_<random>` and the PKCE verifier are stored
  for 10 minutes in `garmin_oauth_states`. `503` without `GARMIN_CLIENT_ID` / `GARMIN_CLIENT_SECRET`.
- **`GET /api/garmin/callback`**: a `coach_` state takes the web path (state deleted on use, code exchanged, Garmin
  user id from the partner gateway, Wellness API, JWT `sub`, else `pending_<hash>`; upsert into `garmin_connections`)
  and shows an HTML page. Any other state is the app flow above, unchanged.
- **`POST /api/garmin/push`**: push URL for every Health and Activity summary type. Each summary is upserted into
  `garmin_push_events` by (`summary_type`, `summaryId`), or inserted when it has no id; `userAccessToken` is dropped.
  Also handles deregistrations (Coach link: tokens cleared, `status` 'disconnected'; app link deleted) and
  permission changes, and passes runs and walks to `storeActivities` for app members. Always 200
  `{ ok, stored, deregistered, permissionsUpdated }`; 400 on a body that isn't a JSON object.
- **`POST /api/garmin/deregistration`**, **`POST /api/garmin/permissions`**: the same handlers, if the portal gives
  them their own URLs.
- **`GET /api/garmin/data`** (Bearer `GARMIN_COACH_API_KEY`; 503 unset, 401 wrong) `?type=a,b&since=<ISO|unix>&userId=&limit=1..200`
  → `{ connections, events }`, newest first. Tokens are never selected.
- **`POST /api/garmin/refresh`** (same key) `{ userId?, force? }` → `{ ok, refreshed, skipped, failed, connections }`.
  Refreshes links with 10 minutes or less left (all with `force`); Garmin rotates the refresh token each time.

Env: `GARMIN_COACH_API_KEY` as well as the three above.

## Shop catalogue: books (2 Dec 2026)

`GET /api/app/v1/shop` also returns `books`: `[{ slug, title, subtitle, cover, blurb, formats: [{ format, price, url }] }]`, paperback and hardcover only (no Kindle: App Review 3.1.1, and It's Only 100 Miles is an iOS in-app purchase). `url` is the book's page on this site with `?from=app` (28 Dec 2026; that page hides Kindle and carries the tagged Amazon links) until Amazon approves the app for its own; the apps open it outside the app. `price` is only sent for older builds. Source: `src/lib/books.ts`. Older app builds ignore the field.

It also returns `bookCards` (29 Dec 2026, apps from 1.5): `{ [screen]: { slug, title, subtitle, cover, url } }`, the one book a screen shows under its result. Change which book goes where in `BOOK_CARDS` (`src/lib/app-api/shop.ts`); no app update needed. `url` is the book's page, or `filmmyrun://guide` for It's Only 100 Miles.
