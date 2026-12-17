/**
 * POST { email, companyWebsite?, turnstileToken? }: the newsletter forms (/api/newsletter/subscribe)
 * and the app's pop-up (/api/app/v1/newsletter). Order: IP rate limit, honeypot, Turnstile, then
 * double opt-in. Every accepted request gets the same answer, whether the address was new, already
 * subscribed, unsubscribed, or a bot's honeypot hit, so the form reveals nothing about the list.
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { footerSubscribe } from './consent';
import { sendConfirmation } from './confirm-email';
import { liveNewsletterStore } from './store';
import { checkTurnstile } from '@/lib/turnstile';
import { clientIp } from '@/lib/bot-protection/client-ip';
import { honeypotFilled } from '@/lib/bot-protection/honeypot';
import { createRateLimiter } from '@/lib/bot-protection/rate-limit';
import { isBrowserRequest } from '@/lib/bot-protection/guard';

export const CHECK_INBOX_MESSAGE = 'Check your inbox to confirm your subscription: click the link in the email we just sent.';

const subscribeSchema = z.object({
  email: z.string().email('Invalid email address').max(255),
});

// 5 per 10 minutes per IP (was 10 a minute): a person signs up once.
export const newsletterLimiter = createRateLimiter(5, 10 * 60 * 1000);

export async function handleNewsletterSubscribe(
  request: Request,
  opts: { turnstile: 'always' | 'browser-only' }
): Promise<NextResponse> {
  try {
    const ip = clientIp(request);
    const retryAfter = newsletterLimiter.hit(ip);
    if (retryAfter !== null) {
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
    }

    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid email address' }, { status: 400 });

    // A bot filled the hidden field: answer as if it worked, write and send nothing.
    if (honeypotFilled(body)) return NextResponse.json({ ok: true, message: CHECK_INBOX_MESSAGE });

    const b = body as Record<string, unknown>;
    if (opts.turnstile === 'always' || isBrowserRequest(request, b)) {
      // Fail closed: if Cloudflare is down, sign-ups wait a few minutes rather than let bots in.
      const check = await checkTurnstile(b.turnstileToken, ip, { failOpen: false, action: 'newsletter' });
      if (!check.ok) return NextResponse.json({ error: check.message, code: check.error }, { status: check.status });
    }

    const result = subscribeSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({ error: result.error.errors[0].message }, { status: 400 });
    }

    await footerSubscribe(liveNewsletterStore, result.data.email, sendConfirmation);
    return NextResponse.json({ ok: true, message: CHECK_INBOX_MESSAGE });
  } catch (error) {
    console.error('Newsletter subscribe error:', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
