# Bot protection: newsletter sign-up, /register, /login

Added 17 Dec 2026 after a slow bot over Tor signed about 280 real people's addresses up to the
newsletter (list bombing) from 13 Dec. Each session opened /register, then /login, then posted the
footer newsletter form on those pages; every address got a "You're in!" welcome email, and we got
bounces and spam complaints. Investigation notes: `/workspace/fmr-newsletter-bot-check/notes.md`
(not in the repo).

Four layers, cheapest first:

1. **Honeypot.** A hidden `companyWebsite` field (`src/components/bot-protection/Honeypot.tsx`,
   off-screen rather than `display:none`, `tabIndex=-1`, `aria-hidden`). Filled in means a bot.
   Newsletter: the normal success answer, nothing written or sent. Register: 400, nothing written.
2. **Rate limits** per IP, in memory (reset on deploy, useless against Tor on their own):
   newsletter 5 per 10 min, register 5 per 10 min, the app routes' own limits.
   IP: `src/lib/bot-protection/client-ip.ts` (CF-Connecting-IP, then the first X-Forwarded-For
   entry, then X-Real-IP).
3. **Cloudflare Turnstile**, checked on the server (`src/lib/turnstile.ts`), widget in
   `src/components/bot-protection/useTurnstile.tsx` (no npm package, explicit render,
   `interaction-only` so most people never see it).
4. **Double opt-in** for every new newsletter sign-up from a form. Nothing is written until the
   address's owner clicks the emailed link, and the welcome email goes only after that.

## Double opt-in

| Path | Before | Now |
|---|---|---|
| Newsletter form (footer, blog, news, runners) → `/api/newsletter/subscribe` | new address active at once + welcome email | confirmation email only; row created on click, then welcome |
| App pop-up → `/api/app/v1/newsletter` (same handler) | same as above | same as above |
| `/register` with the newsletter box | subscribed at once | confirmation email only (the account's email is unproved) |
| Code sign-in (`/login`, app) with the box → `auth/verify` | subscribed at once | unchanged: entering the emailed code proves the address |
| Sign in with Apple with the box | subscribed at once | unchanged: Apple vouches for the email |
| Signed-in member's toggle / "Yes please" → `/api/members/newsletter` | subscribed at once | unchanged: a session only exists for a proved address |
| Shop checkout / FMR Club (soft opt-in, after payment) | subscribed | unchanged |

- The link is signed (HMAC with `NEWSLETTER_CONFIRM_SECRET`, else `NEXTAUTH_SECRET`), lasts 7 days,
  and carries email, expiry and source (`s=signup-web`). No table: no row exists before the click.
  Links sent before 17 Dec have no `s=` and still work (source `footer-confirmed`).
- `GET /api/newsletter/confirm` only shows a "Yes, subscribe me" button; the button POSTs. Mail
  scanners open every link in an email, so a GET that subscribed would confirm addresses nobody chose.
- Clicking twice is fine: an active address stays as it is; the welcome email goes once, and only to
  a brand-new address (two clicks at once: only the one whose insert won sends it).
- A link never undoes an unsubscribe made after it was sent (`unsubscribed_at` later than the link's
  issue time, which is its expiry less 7 days).
- Same answer for every accepted request ("Check your inbox to confirm your subscription..."): new,
  already subscribed, unsubscribed or honeypot. An active address is sent nothing.
- At most one confirmation email per address per 10 minutes (in memory, per instance).
- Readers of `newsletter_subscribers` (issue send, /admin/stats, members endpoints, unsubscribe) see
  no change: rows are only ever created active, as before, just later.

## Turnstile

Env vars: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (Cloudflare dashboard →
Turnstile → add the site, hostnames filmmyrun.com and www.filmmyrun.com, widget mode Managed).
**The site key is baked in at build time, in browser and server code alike (`env` in
`next.config.ts`), so after setting it the app must be rebuilt, not just restarted, and in Coolify it
must be available at build time.** The server reads the same build-time value, so it never demands a
token from a page that couldn't render the widget. (Without the `next.config.ts` line, an unset
NEXT_PUBLIC_ var stays a runtime lookup on the server: a key added at runtime only would have made the
server require tokens that no page could produce, locking everyone out of /login.)

| Site key (build) | Secret | Behaviour |
|---|---|---|
| unset | unset | Off. No widget, no check. Site works as before. One warning logged in production. |
| unset | set | Off (a token can't be required when no widget renders: it would lock everyone out of /login). One error logged. |
| set | unset | Widget renders, the server skips the check. One error logged. |
| set | set | Enforced: missing token 400, rejected token 403, with a friendly message. |

When Cloudflare's siteverify can't be reached (network error, 5 s timeout, 5xx, `internal-error`):

- `/login` code request (`auth/code`): **fail open**. A Cloudflare outage must never lock Stephen out.
  The per-email code limit still applies.
- Newsletter sign-up and `/register`: **fail closed** (503 "try again in a minute"). A few minutes
  without sign-ups costs little; letting bots through costs a lot.

Each form's token has an action (`newsletter`, `register`, `login-code`) and the server rejects a
token made for another form. Tokens are single use; the forms reset the widget after every submit.

### Where it is checked

- `/api/newsletter/subscribe`: always (only the website posts here).
- `/api/auth/register`: always (only the website posts here).
- `/api/app/v1/auth/code` (sends the sign-in code email; used by `/login`, by `/register` after the
  account is made, and by the app): **browser callers only**.
- `/api/app/v1/newsletter` (the app pop-up): browser callers only.
- Not checked: `auth/verify` (needs the six-digit code from the inbox; 5 tries per code) and the
  NextAuth password sign-in on /login (creates nothing, sends no email, needs a verified account).

### App or browser?

The iPhone app is a native client: it can't show the widget, and it has no attestation to check
instead. A browser is recognised by what every current browser adds to `fetch()` and URLSession
never does: an `Origin` header on a POST or `Sec-Fetch-*` headers (`isBrowserRequest` in
`src/lib/bot-protection/guard.ts`). The website's code sign-in also sends `source: 'web'`.

**Limit:** a script that sends none of those (plain curl, or a bot that strips them) looks like the
app and skips Turnstile on those two routes. What still stops it: the code route sends only a sign-in
code (no subscription; 5 per address per hour), the newsletter route sends only a confirmation email
(one per address per 10 minutes) and never subscribes anyone by itself. Options if a bot moves there:
1. a Cloudflare WAF rule that challenges or blocks Tor (country `T1`) on `POST /api/newsletter/*`,
   `/api/auth/register` and `/api/app/v1/auth/code` + `/api/app/v1/newsletter` (cheapest, no code);
2. App Attest (DeviceCheck) in the app, with the server requiring an attested key on app routes.

## Cleanup of the bot sign-ups

Not part of this change. Do it after this is live (see the notes file): back up, then mark the bot
rows unsubscribed rather than deleting them, so a later attempt on those addresses has to pass the
confirmation email.
