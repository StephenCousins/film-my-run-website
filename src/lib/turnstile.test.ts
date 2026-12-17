import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SITEVERIFY_URL, checkTurnstile, resetTurnstileWarnings, turnstileMode, verifyTurnstile } from './turnstile';

const BOTH = { siteKey: 'site', secretKey: 'secret' };
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('verifyTurnstile', () => {
  it('posts secret, response and remoteip to siteverify; success passes', async () => {
    const f = answer({ success: true, action: 'newsletter' });
    expect(await verifyTurnstile('tok', '1.2.3.4', { secret: 's3', action: 'newsletter', fetchImpl: f })).toEqual({ ok: true });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SITEVERIFY_URL);
    const sent = init.body as URLSearchParams;
    expect(sent.get('secret')).toBe('s3');
    expect(sent.get('response')).toBe('tok');
    expect(sent.get('remoteip')).toBe('1.2.3.4');
    expect(init.signal).toBeDefined();
  });

  it('Cloudflare says no: invalid', async () => {
    expect(await verifyTurnstile('tok', null, { secret: 's', fetchImpl: answer({ success: false, 'error-codes': ['invalid-input-response'] }) })).toEqual({ ok: false, reason: 'invalid' });
  });

  it('missing, empty or oversized token: missing-token, and Cloudflare is not called', async () => {
    const f = answer({ success: true });
    for (const t of [undefined, null, '', '   ', 42, 'x'.repeat(2049)]) {
      expect(await verifyTurnstile(t, null, { secret: 's', fetchImpl: f })).toEqual({ ok: false, reason: 'missing-token' });
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('a token for another form (action mismatch) is invalid', async () => {
    expect(await verifyTurnstile('tok', null, { secret: 's', action: 'register', fetchImpl: answer({ success: true, action: 'newsletter' }) })).toEqual({ ok: false, reason: 'invalid' });
  });

  it('network error, timeout, a 5xx or internal-error: network', async () => {
    const boom = vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await verifyTurnstile('tok', null, { secret: 's', fetchImpl: boom })).toEqual({ ok: false, reason: 'network' });
    expect(await verifyTurnstile('tok', null, { secret: 's', fetchImpl: answer({}, 502) })).toEqual({ ok: false, reason: 'network' });
    expect(await verifyTurnstile('tok', null, { secret: 's', fetchImpl: answer({ success: false, 'error-codes': ['internal-error'] }) })).toEqual({ ok: false, reason: 'network' });
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    expect(await verifyTurnstile('tok', null, { secret: 's', fetchImpl: hang, timeoutMs: 20 })).toEqual({ ok: false, reason: 'network' });
  });
});

describe('the env-var matrix', () => {
  beforeEach(() => {
    resetTurnstileWarnings();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('modes', () => {
    expect(turnstileMode({})).toBe('off');
    expect(turnstileMode({ siteKey: ' ', secretKey: '' })).toBe('off');
    expect(turnstileMode({ secretKey: 'x' })).toBe('secret-only');
    expect(turnstileMode({ siteKey: 'x' })).toBe('site-key-only');
    expect(turnstileMode(BOTH)).toBe('enforce');
  });

  it('both unset: no check, no Cloudflare call, even with no token', async () => {
    const f = answer({ success: false });
    expect(await checkTurnstile(undefined, null, { failOpen: false, keys: {}, fetchImpl: f })).toEqual({ ok: true, skipped: 'off' });
    expect(f).not.toHaveBeenCalled();
  });

  it('secret set, site key unset: no token required (the widget cannot render); logs an error once', async () => {
    const f = answer({ success: false });
    expect(await checkTurnstile(undefined, null, { failOpen: false, keys: { secretKey: 's' }, fetchImpl: f })).toEqual({ ok: true, skipped: 'secret-only' });
    await checkTurnstile(undefined, null, { failOpen: false, keys: { secretKey: 's' }, fetchImpl: f });
    expect(f).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('site key set, secret unset: skipped; logs an error', async () => {
    expect(await checkTurnstile(undefined, null, { failOpen: false, keys: { siteKey: 'x' } })).toEqual({ ok: true, skipped: 'site-key-only' });
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('both set: a missing token is 400, a bad one 403, a good one passes', async () => {
    expect(await checkTurnstile(undefined, null, { failOpen: true, keys: BOTH, fetchImpl: answer({ success: true }) })).toMatchObject({ ok: false, status: 400, error: 'bot_check' });
    expect(await checkTurnstile('bad', null, { failOpen: true, keys: BOTH, fetchImpl: answer({ success: false }) })).toMatchObject({ ok: false, status: 403, error: 'bot_check' });
    expect(await checkTurnstile('good', null, { failOpen: false, keys: BOTH, fetchImpl: answer({ success: true }) })).toEqual({ ok: true });
  });

  it('both set, Cloudflare unreachable: fail-open lets it through, fail-closed is 503', async () => {
    const boom = vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch;
    expect(await checkTurnstile('tok', null, { failOpen: true, keys: BOTH, fetchImpl: boom })).toEqual({ ok: true, skipped: 'cloudflare-down' });
    expect(await checkTurnstile('tok', null, { failOpen: false, keys: BOTH, fetchImpl: boom })).toMatchObject({ ok: false, status: 503, error: 'bot_check_unavailable' });
  });
});
