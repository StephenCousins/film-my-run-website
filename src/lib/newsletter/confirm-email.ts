/**
 * The double opt-in email, sent for every new web sign-up (and for an address that unsubscribed
 * and signs up again). Nothing is stored until the link is clicked: the link itself is signed.
 */
import { Resend } from 'resend';
import { CONFIRM_TTL_MS, confirmToken, type Source } from './consent';

export const confirmSecret = () => process.env.NEWSLETTER_CONFIRM_SECRET || process.env.NEXTAUTH_SECRET || '';

export function confirmUrl(email: string, now = Date.now(), source: Source = 'signup-web') {
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://filmmyrun.com';
  const token = confirmToken(email, confirmSecret(), now + CONFIRM_TTL_MS, source);
  return `${base}/api/newsletter/confirm?e=${encodeURIComponent(email)}&t=${encodeURIComponent(token)}&s=${encodeURIComponent(source)}`;
}

/**
 * One confirmation email per address per 10 minutes (in-memory, per instance): pressing Subscribe
 * twice, or a bot repeating an address, doesn't fill someone's inbox. A skipped send looks the
 * same to the caller.
 */
export const CONFIRM_COOLDOWN_MS = 10 * 60 * 1000;
const lastSent = new Map<string, number>();
/** Test hook. */
export function resetConfirmCooldown() {
  lastSent.clear();
}

export async function sendConfirmation(email: string, now = Date.now()) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !confirmSecret()) {
    console.warn('Newsletter confirmation not sent: RESEND_API_KEY or a secret is missing');
    return;
  }
  const address = email.trim().toLowerCase();
  const last = lastSent.get(address);
  if (last !== undefined && now - last < CONFIRM_COOLDOWN_MS) return;
  if (lastSent.size > 10_000) for (const [k, t] of lastSent) if (now - t >= CONFIRM_COOLDOWN_MS) lastSent.delete(k);
  lastSent.set(address, now);

  const url = confirmUrl(address, now);
  const { error } = await new Resend(key).emails.send({
    from: process.env.RESEND_FROM_EMAIL || 'Film My Run <onboarding@resend.dev>',
    to: address,
    subject: 'Confirm your Film My Run newsletter subscription',
    text: `You (or someone using your address) asked to get the Film My Run newsletter.\n\nConfirm here: ${url}\n\nIf that wasn't you, ignore this email: you won't be added to the list and we won't email you again.`,
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:20px;line-height:1.5">
      <div style="border-bottom:3px solid #f88c00;padding-bottom:12px;margin-bottom:20px;font-weight:700">Film My Run</div>
      <p>You (or someone using your address) asked to get the Film My Run newsletter.</p>
      <p><a href="${url}" style="display:inline-block;padding:12px 24px;background:#f88c00;color:#000;font-weight:700;text-decoration:none;border-radius:999px">Yes, send me the newsletter</a></p>
      <p style="color:#71717a;font-size:13px">If that wasn't you, ignore this email: you won't be added to the list and we won't email you again.</p>
    </div>`,
  });
  if (error) {
    lastSent.delete(address); // let them try again straight away
    throw new Error(error.message);
  }
}
