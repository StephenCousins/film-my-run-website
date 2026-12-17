import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { clientIp } from './client-ip';
import { honeypotFilled, HONEYPOT_FIELD } from './honeypot';
import { createRateLimiter } from './rate-limit';

const checkTurnstile = vi.hoisted(() => vi.fn());
vi.mock('@/lib/turnstile', () => ({ checkTurnstile }));
import { isBrowserRequest, withBrowserTurnstile } from './guard';

const headers = (h: Record<string, string>) => ({ headers: new Headers(h) });

describe('clientIp', () => {
  it('CF-Connecting-IP first', () => {
    expect(clientIp(headers({ 'cf-connecting-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'x-real-ip': '3.3.3.3' }))).toBe('9.9.9.9');
  });
  it('then the first X-Forwarded-For entry', () => {
    expect(clientIp(headers({ 'x-forwarded-for': ' 1.1.1.1 , 2.2.2.2', 'x-real-ip': '3.3.3.3' }))).toBe('1.1.1.1');
  });
  it('then X-Real-IP, then unknown', () => {
    expect(clientIp(headers({ 'x-real-ip': '3.3.3.3' }))).toBe('3.3.3.3');
    expect(clientIp(headers({}))).toBe('unknown');
    expect(clientIp(headers({ 'cf-connecting-ip': ' ', 'x-forwarded-for': '' }))).toBe('unknown');
  });
});

describe('honeypotFilled', () => {
  it('empty or absent: a person', () => {
    expect(honeypotFilled({})).toBe(false);
    expect(honeypotFilled({ [HONEYPOT_FIELD]: '' })).toBe(false);
    expect(honeypotFilled({ [HONEYPOT_FIELD]: '  ' })).toBe(false);
    expect(honeypotFilled(null)).toBe(false);
  });
  it('anything in it: a bot', () => {
    expect(honeypotFilled({ [HONEYPOT_FIELD]: 'https://spam.example' })).toBe(true);
    expect(honeypotFilled({ [HONEYPOT_FIELD]: 1 })).toBe(true);
  });
});

describe('createRateLimiter', () => {
  it('allows the limit per window per key, then gives seconds to wait', () => {
    const l = createRateLimiter(2, 60_000);
    expect(l.hit('a', 0)).toBeNull();
    expect(l.hit('a', 1)).toBeNull();
    expect(l.hit('a', 2)).toBe(60);
    expect(l.hit('b', 2)).toBeNull();
    expect(l.hit('a', 60_000)).toBeNull();
  });
});

describe('isBrowserRequest', () => {
  it('a browser fetch (Origin or Sec-Fetch-*) or source web', () => {
    expect(isBrowserRequest(headers({ origin: 'https://filmmyrun.com' }))).toBe(true);
    expect(isBrowserRequest(headers({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(isBrowserRequest(headers({ 'sec-fetch-mode': 'cors' }))).toBe(true);
    expect(isBrowserRequest(headers({}), { source: 'web' })).toBe(true);
  });
  it('the app (URLSession sends none of them)', () => {
    expect(isBrowserRequest(headers({ 'user-agent': 'FilmMyRun/1.0 CFNetwork/1.0 Darwin/25.0' }), { email: 'a@b.co' })).toBe(false);
  });
});

describe('withBrowserTurnstile', () => {
  const inner = vi.fn(async (req: NextRequest) => Response.json({ ok: true, body: await req.json() }));
  const wrapped = withBrowserTurnstile(inner, { action: 'login-code', failOpen: true });
  const post = (body: object, h: Record<string, string> = {}) =>
    new NextRequest('https://filmmyrun.com/api/app/v1/auth/code', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...h } });
  beforeEach(() => { inner.mockClear(); checkTurnstile.mockReset(); });

  it('the app: not checked, handler still reads the body', async () => {
    const res = await wrapped(post({ email: 'a@b.co' }));
    expect(checkTurnstile).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true, body: { email: 'a@b.co' } });
  });

  it('a browser with a good token: checked with the IP, fail-open, then handled', async () => {
    checkTurnstile.mockResolvedValue({ ok: true });
    const res = await wrapped(post({ email: 'a@b.co', source: 'web', turnstileToken: 'tok' }, { 'cf-connecting-ip': '5.5.5.5' }));
    expect(checkTurnstile).toHaveBeenCalledWith('tok', '5.5.5.5', { action: 'login-code', failOpen: true });
    expect(res.status).toBe(200);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it('a browser without a good token: refused, handler (and its email) never runs', async () => {
    checkTurnstile.mockResolvedValue({ ok: false, status: 400, error: 'bot_check', message: 'no' });
    const res = await wrapped(post({ email: 'a@b.co' }, { origin: 'https://filmmyrun.com' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'bot_check' });
    expect(inner).not.toHaveBeenCalled();
  });
});
