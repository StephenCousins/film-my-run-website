/**
 * The honeypot: a text field people never see (moved off-screen, not display:none, so simple bots
 * still "see" it and fill it in). Anything in it means a bot. The name is one browsers don't autofill.
 * The field itself: `src/components/bot-protection/Honeypot.tsx`.
 */
export const HONEYPOT_FIELD = 'companyWebsite';

export function honeypotFilled(body: unknown): boolean {
  const v = body && typeof body === 'object' ? (body as Record<string, unknown>)[HONEYPOT_FIELD] : undefined;
  return typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null && v !== false;
}
