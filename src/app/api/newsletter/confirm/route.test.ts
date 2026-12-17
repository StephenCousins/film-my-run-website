import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ store: null as unknown, welcome: vi.fn(async (_e: string) => {}) }));
vi.mock('@/lib/newsletter/store', async () => {
  const { memoryStore } = await import('@/lib/newsletter/consent');
  h.store = memoryStore();
  return { liveNewsletterStore: h.store };
});
vi.mock('@/lib/newsletter/welcome-email', () => ({ sendWelcomeEmail: h.welcome }));

import { GET, POST } from './route';
import { CONFIRM_TTL_MS, confirmToken, type Subscriber } from '@/lib/newsletter/consent';

process.env.NEWSLETTER_CONFIRM_SECRET = 'sekret';
const rows = () => (h.store as { rows: Subscriber[] }).rows;
const link = (email: string, issued = Date.now(), source: 'signup-web' | null = 'signup-web') => ({
  e: email,
  t: confirmToken(email, 'sekret', issued + CONFIRM_TTL_MS, source ?? undefined),
  s: source ?? '',
});
const get = (l: Record<string, string>) => GET(new NextRequest(`https://filmmyrun.com/api/newsletter/confirm?${new URLSearchParams(l)}`));
const post = (l: Record<string, string>) => {
  const form = new URLSearchParams(l);
  return POST(new NextRequest('https://filmmyrun.com/api/newsletter/confirm', { method: 'POST', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded' } }));
};

describe('/api/newsletter/confirm', () => {
  beforeEach(() => {
    rows().length = 0;
    h.welcome.mockClear();
  });

  it('GET only shows the button (a mail scanner opening the link subscribes nobody)', async () => {
    const res = await get(link('jo@example.com'));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Yes, subscribe me');
    expect(rows()).toEqual([]);
  });

  it('GET with a bad or tampered link: 400', async () => {
    expect((await get({ ...link('jo@example.com'), e: 'someone@else.com' })).status).toBe(400);
    expect((await get({ ...link('jo@example.com'), s: 'checkout' })).status).toBe(400);
  });

  it('POST subscribes with consent and sends one welcome; a second click changes nothing', async () => {
    const l = link('jo@example.com');
    const first = await post(l);
    expect(first.status).toBe(200);
    expect(await first.text()).toContain("You're on the list");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ email: 'jo@example.com', status: 'active', basis: 'consent', source: 'signup-web' });
    expect(h.welcome).toHaveBeenCalledTimes(1);

    const again = await post(l);
    expect(again.status).toBe(200);
    expect(await again.text()).toContain('already subscribed');
    expect(rows()).toHaveLength(1);
    expect(h.welcome).toHaveBeenCalledTimes(1);
  });

  it('a link from before 17 Dec (no s=) still works, as footer-confirmed', async () => {
    const res = await post(link('old@example.com', Date.now(), null));
    expect(res.status).toBe(200);
    expect(rows()[0]).toMatchObject({ email: 'old@example.com', source: 'footer-confirmed', status: 'active' });
  });

  it('does not re-subscribe someone who unsubscribed after the link was sent', async () => {
    const issued = Date.now() - 60_000;
    rows().push({ email: 'gone@example.com', status: 'unsubscribed', token: 'x', basis: 'consent', source: 'signup-web', consented_at: new Date(issued - 1e9), unsubscribed_at: new Date(issued + 1000) });
    const res = await post(link('gone@example.com', issued));
    expect(res.status).toBe(400);
    expect(rows()[0].status).toBe('unsubscribed');
    expect(h.welcome).not.toHaveBeenCalled();
  });

  it('an address that unsubscribed before the link was sent comes back (no welcome: not new)', async () => {
    const issued = Date.now() - 60_000;
    rows().push({ email: 'back@example.com', status: 'unsubscribed', token: 'x', basis: 'consent', source: 'signup-web', consented_at: new Date(issued - 2e9), unsubscribed_at: new Date(issued - 1e9) });
    const res = await post(link('back@example.com', issued));
    expect(await res.text()).toContain("You're back on the list");
    expect(rows()[0].status).toBe('active');
    expect(h.welcome).not.toHaveBeenCalled();
  });

  it('POST with an expired link: 400, nothing written', async () => {
    const res = await post(link('late@example.com', Date.now() - CONFIRM_TTL_MS - 1000));
    expect(res.status).toBe(400);
    expect(rows()).toEqual([]);
  });
});
