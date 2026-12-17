import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  store: null as unknown,
  sendConfirmation: vi.fn(async (_email: string) => {}),
  checkTurnstile: vi.fn(),
  welcome: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/newsletter/store', async () => {
  const { memoryStore } = await import('@/lib/newsletter/consent');
  h.store = memoryStore();
  return { liveNewsletterStore: h.store };
});
vi.mock('@/lib/newsletter/confirm-email', () => ({ sendConfirmation: h.sendConfirmation, confirmSecret: () => 'sekret' }));
vi.mock('@/lib/newsletter/welcome-email', () => ({ sendWelcomeEmail: h.welcome }));
vi.mock('@/lib/turnstile', () => ({ checkTurnstile: h.checkTurnstile }));

import { POST as webPOST } from '@/app/api/newsletter/subscribe/route';
import { POST as appPOST } from '@/app/api/app/v1/newsletter/route';
import { subscribe, type Subscriber } from './consent';
import { CHECK_INBOX_MESSAGE } from './subscribe-handler';

const rows = () => (h.store as { rows: Subscriber[] }).rows;
let ipN = 0;
const req = (url: string, body: object, headers: Record<string, string> = {}) =>
  new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.0.0.${++ipN}`, ...headers } });
const web = (body: object, headers?: Record<string, string>) => webPOST(req('https://filmmyrun.com/api/newsletter/subscribe', body, headers));

describe('POST /api/newsletter/subscribe', () => {
  beforeEach(() => {
    rows().length = 0;
    h.sendConfirmation.mockClear();
    h.welcome.mockClear();
    h.checkTurnstile.mockReset().mockResolvedValue({ ok: true });
  });

  it('a new address: confirmation email only, no row, no welcome', async () => {
    const res = await web({ email: 'New@Example.com', turnstileToken: 't' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: CHECK_INBOX_MESSAGE });
    expect(h.sendConfirmation).toHaveBeenCalledWith('new@example.com');
    expect(rows()).toEqual([]);
    expect(h.welcome).not.toHaveBeenCalled();
  });

  it('an already-active address: the same answer, nothing sent', async () => {
    await subscribe(h.store as never, 'on@example.com', 'consent', 'signup-web');
    const res = await web({ email: 'on@example.com', turnstileToken: 't' });
    expect(await res.json()).toEqual({ ok: true, message: CHECK_INBOX_MESSAGE });
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });

  it('honeypot filled: the normal success answer, but nothing written or sent, Turnstile not even asked', async () => {
    const res = await web({ email: 'victim@example.com', companyWebsite: 'http://x', turnstileToken: 't' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: CHECK_INBOX_MESSAGE });
    expect(h.sendConfirmation).not.toHaveBeenCalled();
    expect(h.checkTurnstile).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('Turnstile is always checked here (fail closed), and a refusal sends nothing', async () => {
    h.checkTurnstile.mockResolvedValue({ ok: false, status: 403, error: 'bot_check', message: 'Please complete the check' });
    const res = await web({ email: 'a@example.com', turnstileToken: 'bad' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Please complete the check');
    expect(h.checkTurnstile).toHaveBeenCalledWith('bad', expect.any(String), { failOpen: false, action: 'newsletter' });
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });

  it('rate limit: 5 per 10 minutes per IP, then 429', async () => {
    const ip = { 'cf-connecting-ip': '203.0.113.7' };
    for (let i = 0; i < 5; i++) expect((await web({ email: `p${i}@example.com` }, ip)).status).toBe(200);
    const res = await web({ email: 'p6@example.com' }, ip);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('a bad address: 400, nothing sent', async () => {
    expect((await web({ email: 'nope' })).status).toBe(400);
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });
});

describe('POST /api/app/v1/newsletter (the app pop-up)', () => {
  const app = (body: object, headers?: Record<string, string>) => appPOST(req('https://filmmyrun.com/api/app/v1/newsletter', body, headers));
  beforeEach(() => {
    rows().length = 0;
    h.sendConfirmation.mockClear();
    h.checkTurnstile.mockReset().mockResolvedValue({ ok: false, status: 400, error: 'bot_check', message: 'no' });
  });

  it('the app (no browser headers): no Turnstile, still double opt-in', async () => {
    const res = await app({ email: 'app@example.com' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: CHECK_INBOX_MESSAGE });
    expect(h.checkTurnstile).not.toHaveBeenCalled();
    expect(h.sendConfirmation).toHaveBeenCalledWith('app@example.com');
    expect(rows()).toEqual([]);
  });

  it('a browser calling the app route must pass Turnstile', async () => {
    const res = await app({ email: 'b@example.com' }, { origin: 'https://evil.example' });
    expect(res.status).toBe(400);
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });
});
