/**
 * Turnstile for routes the iPhone app shares with the website (/api/app/v1/*).
 *
 * The app is a native client: it can't show a Turnstile widget, and it has no attestation we could
 * check instead. So only BROWSER callers are asked for a token. A browser is told apart by what every
 * current browser adds to a fetch() and a native URLSession request never does: an `Origin` header
 * on a POST, or `Sec-Fetch-*` headers. The website's forms also send `source: 'web'`.
 *
 * Honest limit: a script that sends none of those (curl, a bot that strips them) looks like the app
 * and skips Turnstile. That's why these routes have other limits too (per-email code limit, IP rate
 * limit, double opt-in for the newsletter). The real fix is App Attest on the app (docs/bot-protection.md).
 */
import { NextRequest, NextResponse } from 'next/server';
import { checkTurnstile } from '@/lib/turnstile';
import { clientIp } from './client-ip';

export function isBrowserRequest(req: Pick<Request, 'headers'>, body?: Record<string, unknown>): boolean {
  const h = req.headers;
  return !!(h.get('origin') || h.get('sec-fetch-site') || h.get('sec-fetch-mode')) || body?.source === 'web';
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.clone().json();
    return b && typeof b === 'object' ? b : {};
  } catch {
    return {};
  }
}

type Handler = (request: NextRequest) => Promise<Response> | Response;

/**
 * Wraps an app-API handler: browser callers must send a valid `turnstileToken` in the JSON body.
 * Refusals are `{ ok: false, error: 'bot_check' | 'bot_check_unavailable', message }`.
 */
export function withBrowserTurnstile(handler: Handler, opts: { action: string; failOpen: boolean }): Handler {
  return async (request) => {
    const body = await readJsonBody(request);
    if (!isBrowserRequest(request, body)) return handler(request);
    const check = await checkTurnstile(body.turnstileToken, clientIp(request), opts);
    if (!check.ok) return NextResponse.json({ ok: false, error: check.error, message: check.message }, { status: check.status });
    return handler(request);
  };
}
