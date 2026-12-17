import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  users: new Map<string, unknown>(),
  store: null as unknown,
  sendConfirmation: vi.fn(async (_email: string) => {}),
  checkTurnstile: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  prisma: {
    users: {
      findFirst: async ({ where }: { where: { email: { equals: string } } }) => h.users.get(where.email.equals.toLowerCase()) ?? null,
      create: async ({ data }: { data: { email: string } }) => void h.users.set(data.email, data),
    },
  },
}));
vi.mock('@/lib/auth', () => ({ hashPassword: async () => 'hash' }));
vi.mock('@/lib/newsletter/store', async () => {
  const { memoryStore } = await import('@/lib/newsletter/consent');
  h.store = memoryStore();
  return { liveNewsletterStore: h.store };
});
vi.mock('@/lib/newsletter/confirm-email', () => ({ sendConfirmation: h.sendConfirmation }));
vi.mock('@/lib/turnstile', () => ({ checkTurnstile: h.checkTurnstile }));

import { POST } from './route';
import type { Subscriber } from '@/lib/newsletter/consent';

const rows = () => (h.store as { rows: Subscriber[] }).rows;
let ipN = 0;
const register = (body: object, ip = `10.1.0.${++ipN}`) =>
  POST(new NextRequest('https://filmmyrun.com/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Jo Bloggs', password: 'Abcdefghij1!', turnstileToken: 'tok', ...body }),
    headers: { 'cf-connecting-ip': ip },
  }));

beforeEach(() => {
  h.users.clear();
  rows().length = 0;
  h.sendConfirmation.mockClear();
  h.checkTurnstile.mockReset().mockResolvedValue({ ok: true });
});

describe('POST /api/auth/register newsletter box', () => {
  it('ticked: a new account gets a confirmation email, and is NOT subscribed until it clicks', async () => {
    expect((await register({ email: 'jo@example.com', newsletter: true })).status).toBe(200);
    expect(h.sendConfirmation).toHaveBeenCalledWith('jo@example.com');
    expect(rows()).toHaveLength(0);
  });

  it('unticked or missing: no email, no subscription', async () => {
    await register({ email: 'a@example.com', newsletter: false });
    await register({ email: 'b@example.com' });
    expect(rows()).toHaveLength(0);
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });

  it('an email that already has an account gets nothing (no enumeration, no signing others up)', async () => {
    h.users.set('taken@example.com', { email: 'taken@example.com' });
    expect((await register({ email: 'taken@example.com', newsletter: true })).status).toBe(200);
    expect(rows()).toHaveLength(0);
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/register bot protection', () => {
  it('honeypot filled: 400, no account, no email', async () => {
    const res = await register({ email: 'bot@example.com', newsletter: true, companyWebsite: 'http://spam' });
    expect(res.status).toBe(400);
    expect(h.users.size).toBe(0);
    expect(h.sendConfirmation).not.toHaveBeenCalled();
  });

  it('Turnstile refused: its status, no account; checked fail-closed with the client IP', async () => {
    h.checkTurnstile.mockResolvedValue({ ok: false, status: 403, error: 'bot_check', message: 'Please complete the check' });
    const res = await register({ email: 'x@example.com' }, '198.51.100.4');
    expect(res.status).toBe(403);
    expect(h.checkTurnstile).toHaveBeenCalledWith('tok', '198.51.100.4', { failOpen: false, action: 'register' });
    expect(h.users.size).toBe(0);
  });

  it('rate limit: 5 attempts per 10 minutes per IP, then 429 with Retry-After', async () => {
    for (let i = 0; i < 5; i++) expect((await register({ email: `r${i}@example.com` }, '198.51.100.9')).status).toBe(200);
    const res = await register({ email: 'r6@example.com' }, '198.51.100.9');
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(h.users.has('r6@example.com')).toBe(false);
    // Another address is unaffected.
    expect((await register({ email: 'other@example.com' }, '198.51.100.10')).status).toBe(200);
  });
});
