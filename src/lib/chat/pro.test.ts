import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPro, checkProHeader, resetGoogleCaches } from './pro';
import { encodeTestJws, testChain } from './pro.fixtures';

const now = Date.UTC(2026, 8, 16);
const payload = { bundleId: 'com.filmmyrun.app', productId: 'com.filmmyrun.app.pro.annual', expiresDate: now + 86_400_000 };

describe('checkProHeader', () => {
  it('accepts a live annual or monthly transaction for our bundle', () => {
    expect(checkProHeader(encodeTestJws(payload), 'i1', { now })).toEqual({ ok: true, productId: payload.productId, source: 'jws', expiresDate: payload.expiresDate });
    expect(checkProHeader(encodeTestJws({ ...payload, productId: 'com.filmmyrun.app.pro.monthly' }), 'i1', { now }).ok).toBe(true);
  });
  it('refuses missing, malformed, expired, revoked, wrong-bundle and wrong-product', () => {
    expect(checkProHeader(null, 'i1', { now }).ok).toBe(false);
    expect(checkProHeader('not.a.jws', 'i1', { now }).ok).toBe(false);
    expect(checkProHeader(encodeTestJws({ ...payload, expiresDate: now - 1 }), 'i1', { now }).ok).toBe(false);
    expect(checkProHeader(encodeTestJws({ ...payload, revocationDate: now - 1 }), 'i1', { now }).ok).toBe(false);
    expect(checkProHeader(encodeTestJws({ ...payload, bundleId: 'com.other' }), 'i1', { now }).ok).toBe(false);
    expect(checkProHeader(encodeTestJws({ ...payload, productId: 'com.filmmyrun.app.other' }), 'i1', { now }).ok).toBe(false);
  });
  it('refuses a forged proof: unsigned, tampered payload, untrusted root, wrong chain shape', () => {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    // The exploit the audit found: a hand-built header with the right fields.
    expect(checkProHeader(`${b64({ alg: 'none' })}.${b64(payload)}.x`, 'i1', { now })).toEqual({ ok: false, reason: 'signature' });
    expect(checkProHeader(`e30.${b64(payload)}.x`, 'i1', { now }).ok).toBe(false);
    // A real signature with the payload swapped for a longer subscription.
    const [h, , s] = encodeTestJws(payload).split('.');
    expect(checkProHeader(`${h}.${b64({ ...payload, expiresDate: 9e15 })}.${s}`, 'i1', { now })).toEqual({ ok: false, reason: 'signature' });
    // A chain that ends in a root nobody trusts (the leaf presented as its own root).
    expect(checkProHeader(encodeTestJws(payload, [testChain.LEAF, testChain.INTERMEDIATE, testChain.LEAF]), 'i1', { now }).ok).toBe(false);
    expect(checkProHeader(encodeTestJws(payload, [testChain.LEAF, testChain.ROOT]), 'i1', { now }).ok).toBe(false);
    // Intermediate in the leaf slot: wrong OID, and its key did not sign.
    expect(checkProHeader(encodeTestJws(payload, [testChain.INTERMEDIATE, testChain.INTERMEDIATE, testChain.ROOT]), 'i1', { now }).ok).toBe(false);
  });
  it('accepts debug-<installId> only when that id is in the allow list', () => {
    expect(checkProHeader('debug-abc', 'abc', { now, debugIds: 'xyz, abc' })).toEqual({ ok: true, productId: 'debug', source: 'debug', expiresDate: now + 30 * 86_400_000 });
    expect(checkProHeader('debug-abc', 'abc', { now, debugIds: 'xyz' }).ok).toBe(false);
    expect(checkProHeader('debug-abc', 'other', { now, debugIds: 'abc' }).ok).toBe(false);
    expect(checkProHeader('debug-abc', 'abc', { now }).ok).toBe(false);
  });
  it('matches the allow list and the header id whatever their case (the app sends an upper-case UUID)', () => {
    expect(checkProHeader('debug-6F9619FF-8B86', '6f9619ff-8b86', { now, debugIds: '6f9619ff-8b86' }).ok).toBe(true);
    expect(checkProHeader('debug-6f9619ff-8b86', '6F9619FF-8B86', { now, debugIds: '6F9619FF-8B86' }).ok).toBe(true);
    expect(checkProHeader('debug-6f9619ff-8b86', '6f9619ff-8b86', { now, debugIds: 'other' }).ok).toBe(false);
  });
});

describe('checkPro: Google Play', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const SA = JSON.stringify({ client_email: 'sa@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const MONTHLY = 'com.filmmyrun.app.pro.monthly';
  const header = (token = 'tok-1', product = MONTHLY) => `gp:${product}:${token}`;
  const sub = (state: string, expiry: number, productId = MONTHLY) => ({ subscriptionState: state, lineItems: [{ productId, expiryTime: new Date(expiry).toISOString() }] });

  let play: { status: number; body?: unknown } | Error;
  const calls: string[] = [];
  beforeEach(() => {
    resetGoogleCaches();
    calls.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'at', expires_in: 3600 });
      if (play instanceof Error) throw play;
      return Response.json(play.body ?? {}, { status: play.status });
    }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const check = (h = header(), env: { googleServiceAccount?: string } = { googleServiceAccount: SA }) => checkPro(h, 'i1', { now, ...env });

  it('accepts an active subscription and returns its expiry', async () => {
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_ACTIVE', now + 86_400_000) };
    expect(await check()).toEqual({ ok: true, productId: MONTHLY, source: 'google', expiresDate: now + 86_400_000 });
    expect(calls[1]).toBe('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.filmmyrun.app/purchases/subscriptionsv2/tokens/tok-1');
  });
  it('accepts cancelled and grace-period subscriptions that have not expired', async () => {
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_CANCELED', now + 1000) };
    expect((await check()).ok).toBe(true);
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_IN_GRACE_PERIOD', now + 1000) };
    expect((await check(header('tok-2'))).ok).toBe(true);
  });
  it('rejects expired, wrong state, wrong product and unknown tokens', async () => {
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_ACTIVE', now - 1) };
    expect(await check()).toEqual({ ok: false, reason: 'expired' });
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_EXPIRED', now + 1000) };
    expect(await check()).toEqual({ ok: false, reason: 'google state' });
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_ACTIVE', now + 1000, 'com.filmmyrun.app.pro.annual') };
    expect(await check()).toEqual({ ok: false, reason: 'product' });
    expect(await check(header('tok-1', 'com.filmmyrun.app.other'))).toEqual({ ok: false, reason: 'product' });
    play = { status: 404 };
    expect(await check()).toEqual({ ok: false, reason: 'google unknown token' });
    play = { status: 410 };
    expect((await check()).ok).toBe(false);
  });
  it('fails closed on a Google outage and logs it', async () => {
    play = { status: 503 };
    expect(await check()).toEqual({ ok: false, reason: 'google error' });
    play = new Error('ECONNRESET');
    expect(await check()).toEqual({ ok: false, reason: 'google error' });
    expect(console.error).toHaveBeenCalled();
  });
  it('rejects malformed headers without calling Google', async () => {
    expect((await check('gp:only-two')).ok).toBe(false);
    expect((await check(`gp:${MONTHLY}:a:b`)).ok).toBe(false);
    expect((await check(`gp:${MONTHLY}:a/../b`)).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it('says google not configured when the env is unset', async () => {
    expect(await check(header(), { googleServiceAccount: '' })).toEqual({ ok: false, reason: 'google not configured' });
    expect(calls).toEqual([]);
  });
  it('caches a success for 10 minutes and reuses the access token; never caches failures', async () => {
    play = { status: 200, body: sub('SUBSCRIPTION_STATE_ACTIVE', now + 86_400_000) };
    await check();
    await check();
    expect(calls.length).toBe(2); // one token exchange + one Play call
    expect((await checkPro(header(), 'i1', { now: now + 11 * 60_000, googleServiceAccount: SA })).ok).toBe(true);
    expect(calls.length).toBe(3); // re-verified after 10 minutes, same access token
    play = { status: 404 };
    await check(header('tok-x'));
    await check(header('tok-x'));
    expect(calls.filter(c => c.endsWith('tok-x')).length).toBe(2);
  });
  it('leaves the Apple and debug paths alone', async () => {
    expect(await checkPro(encodeTestJws(payload), 'i1', { now })).toEqual(checkProHeader(encodeTestJws(payload), 'i1', { now }));
    expect((await checkPro('debug-abc', 'abc', { now, debugIds: 'abc' })).ok).toBe(true);
    expect(calls).toEqual([]);
  });
});
