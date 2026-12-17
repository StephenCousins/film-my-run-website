/**
 * Cloudflare Turnstile, checked on the server (docs/bot-protection.md).
 *
 * Two env vars: NEXT_PUBLIC_TURNSTILE_SITE_KEY (the browser widget) and TURNSTILE_SECRET_KEY (this
 * check). The site key is baked into the build, browser and server alike, by `env` in next.config.ts
 * (even when empty: a plain NEXT_PUBLIC_ var that is unset at build stays a runtime lookup on the
 * server). So setting it in Coolify only takes effect after a rebuild, and the server never demands
 * a token from a page that was built without the widget.
 *
 *   site key  secret   what happens
 *   unset     unset    off: no widget, no check. A warning is logged once in production.
 *   unset     set      off: the widget can't render, so a token can't be required (it would lock
 *                      everyone out of /login). An error is logged once.
 *   set       unset    widget renders, the server skips the check. An error is logged once.
 *   set       set      enforced: a missing or rejected token is refused (400 / 403).
 *
 * When Cloudflare itself can't be reached (network error, timeout, 5xx) each route chooses:
 * `failOpen: true` lets the request through (sign-in code requests, so a Cloudflare outage never
 * locks Stephen out), `failOpen: false` refuses it with 503 (newsletter sign-up and registration,
 * where a few minutes' outage costs little and letting bots through costs a lot).
 */

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export type TurnstileMode = 'enforce' | 'off' | 'secret-only' | 'site-key-only';

export type TurnstileKeys = { siteKey?: string; secretKey?: string };

const liveKeys = (): TurnstileKeys => ({
  siteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  secretKey: process.env.TURNSTILE_SECRET_KEY,
});

export function turnstileMode(keys: TurnstileKeys = liveKeys()): TurnstileMode {
  const site = !!keys.siteKey?.trim();
  const secret = !!keys.secretKey?.trim();
  if (site && secret) return 'enforce';
  if (secret) return 'secret-only';
  if (site) return 'site-key-only';
  return 'off';
}

let warned = false;
/** Test hook. */
export function resetTurnstileWarnings() {
  warned = false;
}

function warnOnce(mode: TurnstileMode) {
  if (warned || mode === 'enforce') return;
  if (mode === 'off') {
    if (process.env.NODE_ENV !== 'production') return;
    console.warn('Turnstile is off: NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are not set. Sign-up forms have no bot check.');
  } else if (mode === 'secret-only') {
    console.error('Turnstile misconfigured: TURNSTILE_SECRET_KEY is set but NEXT_PUBLIC_TURNSTILE_SITE_KEY was not set at build time, so no widget renders. Not requiring tokens. Set the site key and rebuild.');
  } else {
    console.error('Turnstile misconfigured: NEXT_PUBLIC_TURNSTILE_SITE_KEY is set but TURNSTILE_SECRET_KEY is not, so tokens are not checked. Set the secret.');
  }
  warned = true;
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'missing-token' | 'invalid' | 'network' };

/**
 * One call to Cloudflare's siteverify. Never throws. `network` covers a timeout, a network error and
 * a non-200 from Cloudflare: those say nothing about the visitor, so the caller decides.
 */
export async function verifyTurnstile(
  token: unknown,
  remoteIp: string | null | undefined,
  opts: { secret?: string; action?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<VerifyResult> {
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) return { ok: false, reason: 'missing-token' };
  const secret = opts.secret ?? process.env.TURNSTILE_SECRET_KEY ?? '';
  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);
  try {
    const res = await (opts.fetchImpl ?? fetch)(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
    });
    if (!res.ok) return { ok: false, reason: 'network' };
    const data = (await res.json()) as { success?: boolean; action?: string; 'error-codes'?: string[] };
    if (data.success !== true) {
      const codes = data['error-codes'] ?? [];
      // Our own secret being wrong is a config problem, not a bot: log it loudly.
      if (codes.some((c) => c.includes('secret'))) console.error('Turnstile siteverify rejected our secret:', codes.join(','));
      if (codes.includes('internal-error')) return { ok: false, reason: 'network' };
      return { ok: false, reason: 'invalid' };
    }
    // A token from one form can't be replayed on another.
    if (opts.action && data.action && data.action !== opts.action) return { ok: false, reason: 'invalid' };
    return { ok: true };
  } catch (e) {
    console.warn('Turnstile siteverify unreachable:', (e as Error).message);
    return { ok: false, reason: 'network' };
  }
}

export type TurnstileCheck =
  | { ok: true; skipped?: TurnstileMode | 'cloudflare-down' }
  | { ok: false; status: 400 | 403 | 503; error: 'bot_check' | 'bot_check_unavailable'; message: string };

export const BOT_CHECK_MESSAGE = "Please complete the check that you're not a bot, then try again.";
export const BOT_CHECK_DOWN_MESSAGE = "We couldn't check you're not a bot just now. Please try again in a minute.";

/** What a route calls: applies the env-var matrix above, then verifies. */
export async function checkTurnstile(
  token: unknown,
  remoteIp: string | null | undefined,
  opts: { failOpen: boolean; action?: string; keys?: TurnstileKeys; fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<TurnstileCheck> {
  const keys = opts.keys ?? liveKeys();
  const mode = turnstileMode(keys);
  if (mode !== 'enforce') {
    warnOnce(mode);
    return { ok: true, skipped: mode };
  }
  const result = await verifyTurnstile(token, remoteIp, { secret: keys.secretKey, action: opts.action, fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs });
  if (result.ok) return { ok: true };
  if (result.reason === 'network') {
    if (opts.failOpen) return { ok: true, skipped: 'cloudflare-down' };
    return { ok: false, status: 503, error: 'bot_check_unavailable', message: BOT_CHECK_DOWN_MESSAGE };
  }
  return { ok: false, status: result.reason === 'missing-token' ? 400 : 403, error: 'bot_check', message: BOT_CHECK_MESSAGE };
}
