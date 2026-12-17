import { withAppApi } from '@/lib/app-api/rate-limit';
import { withBrowserTurnstile } from '@/lib/bot-protection/guard';
import { handleRequestCode } from '@/lib/members/handlers';
import { liveMemberDeps } from '@/lib/members/store';

// Member sign-in, step 1 (spec §2.1). Per-email limit is inside the handler.
// The website's /login and /register send a Turnstile token; the app can't, so only browser callers
// are checked. Fail open: a Cloudflare outage must never stop Stephen signing in (docs/bot-protection.md).
export const dynamic = 'force-dynamic';
export const POST = withAppApi(
  withBrowserTurnstile((r) => handleRequestCode(r, liveMemberDeps), { action: 'login-code', failOpen: true }),
  { limit: 20 }
);
