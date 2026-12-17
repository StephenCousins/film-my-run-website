import { describe, it, expect, vi, beforeEach } from 'vitest';

const send = vi.hoisted(() => vi.fn(async (_m: { to: string; text: string }) => ({ error: null as null | { message: string } })));
vi.mock('resend', () => ({ Resend: class { emails = { send }; } }));

import { CONFIRM_COOLDOWN_MS, resetConfirmCooldown, sendConfirmation } from './confirm-email';
import { CONFIRM_TTL_MS, checkConfirmToken } from './consent';

process.env.RESEND_API_KEY = 're_test';
process.env.NEWSLETTER_CONFIRM_SECRET = 'sekret';

describe('sendConfirmation', () => {
  beforeEach(() => {
    send.mockClear();
    resetConfirmCooldown();
  });

  it('sends a signed signup-web link that the confirm route will accept', async () => {
    const now = Date.now();
    await sendConfirmation('Jo@Example.com', now);
    const msg = send.mock.calls[0][0];
    expect(msg.to).toBe('jo@example.com');
    const url = new URL(msg.text.match(/https?:\/\/\S+/)![0]);
    expect(url.searchParams.get('s')).toBe('signup-web');
    const t = url.searchParams.get('t')!;
    expect(Number(t.split('.')[0])).toBe(now + CONFIRM_TTL_MS);
    expect(checkConfirmToken('jo@example.com', t, 'sekret', now, 'signup-web')).toBe(true);
  });

  it('one email per address per 10 minutes', async () => {
    await sendConfirmation('a@example.com', 0 + 1e12);
    await sendConfirmation('A@example.com', 1e12 + 60_000);
    await sendConfirmation('b@example.com', 1e12 + 60_000);
    expect(send).toHaveBeenCalledTimes(2);
    await sendConfirmation('a@example.com', 1e12 + CONFIRM_COOLDOWN_MS);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('a failed send does not start the cooldown', async () => {
    send.mockResolvedValueOnce({ error: { message: 'boom' } });
    await expect(sendConfirmation('c@example.com', 1e12)).rejects.toThrow('boom');
    await sendConfirmation('c@example.com', 1e12 + 1000);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
