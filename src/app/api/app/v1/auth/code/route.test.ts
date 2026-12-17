import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({ checkTurnstile: vi.fn(), sendCode: vi.fn(async () => {}), saveCode: vi.fn(async () => {}) }));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/turnstile', () => ({ checkTurnstile: h.checkTurnstile }));
vi.mock('@/lib/members/store', () => ({ liveMemberDeps: { sendCode: h.sendCode, saveCode: h.saveCode } }));

import { POST } from './route';
import { resetMemberLimits } from '@/lib/members/handlers';
import { resetRateLimits } from '@/lib/app-api/rate-limit';

const code = (body: object, headers: Record<string, string> = {}) =>
  POST(new NextRequest('https://filmmyrun.com/api/app/v1/auth/code', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }));

describe('POST /api/app/v1/auth/code', () => {
  beforeEach(() => {
    resetMemberLimits();
    resetRateLimits();
    h.sendCode.mockClear();
    h.checkTurnstile.mockReset().mockResolvedValue({ ok: false, status: 400, error: 'bot_check', message: 'no' });
  });

  it('the app (no browser headers): no Turnstile, the code is sent', async () => {
    const res = await code({ email: 'app@example.com' });
    expect(res.status).toBe(200);
    expect(h.checkTurnstile).not.toHaveBeenCalled();
    expect(h.sendCode).toHaveBeenCalledTimes(1);
  });

  it('the website without a good token: refused before any email', async () => {
    const res = await code({ email: 'web@example.com', source: 'web' }, { origin: 'https://filmmyrun.com' });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'bot_check' });
    expect(h.sendCode).not.toHaveBeenCalled();
  });

  it('the website with a good token: checked fail-open, code sent', async () => {
    h.checkTurnstile.mockResolvedValue({ ok: true });
    const res = await code({ email: 'web@example.com', source: 'web', turnstileToken: 't' }, { origin: 'https://filmmyrun.com' });
    expect(res.status).toBe(200);
    expect(h.checkTurnstile).toHaveBeenCalledWith('t', expect.any(String), { action: 'login-code', failOpen: true });
    expect(h.sendCode).toHaveBeenCalledTimes(1);
  });
});
