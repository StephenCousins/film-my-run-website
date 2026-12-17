/**
 * The double opt-in link (`?e&t&s`). GET only shows a "Yes, subscribe me" button; the button POSTs.
 * Mail scanners (Outlook Safe Links and the like) open every link in an email, so a GET that
 * subscribed would confirm addresses nobody chose. POST subscribes with consent: idempotent
 * (clicking twice is fine, the welcome email goes once, for a new address only) and never undoes
 * an unsubscribe made after the link was sent.
 */
import { NextRequest, NextResponse } from 'next/server';
import { CONFIRM_SOURCES, checkConfirmToken, confirmIssuedAt, confirmSubscription, type Source } from '@/lib/newsletter/consent';
import { confirmSecret } from '@/lib/newsletter/confirm-email';
import { liveNewsletterStore } from '@/lib/newsletter/store';
import { sendWelcomeEmail } from '@/lib/newsletter/welcome-email';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const page = (title: string, body: string, status = 200, extra = '') =>
  new NextResponse(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} - Film My Run</title></head>
<body style="margin:0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#fafafa;color:#18181b">
<div style="max-width:480px;margin:80px auto;padding:32px;background:#fff;border-radius:16px;border-top:4px solid #f88c00">
<h1 style="margin:0 0 12px;font-size:24px">${title}</h1><p style="margin:0 0 20px;color:#52525b">${body}</p>${extra}
<a href="https://filmmyrun.com" style="color:#f88c00">filmmyrun.com</a></div></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );

const invalid = () => page('Link not valid', 'This link has expired or is not right. Sign up again from the site and we will send a new one.', 400);

type Link = { email: string; token: string; source: Source };

/** The link's fields when its signature checks out, else null. No `s`: a link sent before 17 Dec 2026. */
function readLink(email: string, token: string, s: string): Link | null {
  const secret = confirmSecret();
  if (!secret || !email || !token) return null;
  if (!s) return checkConfirmToken(email, token, secret) ? { email, token, source: 'footer-confirmed' } : null;
  const source = CONFIRM_SOURCES.find((x) => x === s);
  if (!source || !checkConfirmToken(email, token, secret, Date.now(), source)) return null;
  return { email, token, source };
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const s = q.get('s') ?? '';
  const link = readLink(q.get('e') ?? '', q.get('t') ?? '', s);
  if (!link) return invalid();
  const form = `<form method="post" action="/api/newsletter/confirm" style="margin:0 0 20px">
<input type="hidden" name="e" value="${esc(link.email)}"><input type="hidden" name="t" value="${esc(link.token)}"><input type="hidden" name="s" value="${esc(s)}">
<button type="submit" style="padding:12px 24px;background:#f88c00;color:#000;font-weight:700;border:0;border-radius:999px;font-size:16px;cursor:pointer">Yes, subscribe me</button></form>`;
  return page('Confirm your subscription', `Press the button to get the Film My Run newsletter at ${esc(link.email)}.`, 200, form);
}

export async function POST(request: NextRequest) {
  const f = await request.formData().catch(() => null);
  const get = (k: string) => (typeof f?.get(k) === 'string' ? (f!.get(k) as string) : '');
  const link = readLink(get('e'), get('t'), get('s'));
  if (!link) return invalid();
  try {
    const outcome = await confirmSubscription(liveNewsletterStore, link.email, link.source, confirmIssuedAt(link.token));
    if (outcome === 'unsubscribed-since') {
      return page('Link no longer valid', 'You unsubscribed after this link was sent, so we have left you off the list. Sign up again from the site if you want the newsletter.', 400);
    }
    if (outcome === 'created') {
      await sendWelcomeEmail(link.email.trim().toLowerCase());
      return page("You're on the list", 'The Film My Run newsletter will be with you next week.');
    }
    if (outcome === 'resubscribed') return page("You're back on the list", 'The Film My Run newsletter will be with you next week.');
    if (outcome === 'already') return page("You're on the list", 'You were already subscribed: nothing has changed.');
    return invalid();
  } catch (e) {
    console.error('Newsletter confirm failed:', e);
    return page('Something went wrong', 'Please try the link again in a minute.', 500);
  }
}
