import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { FakePrisma } from '@/lib/garmin/connect.fixtures';

const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock('@/lib/db', async () => {
  const { fakePrisma } = await import('@/lib/garmin/connect.fixtures');
  h.db = fakePrisma();
  return { prisma: h.db };
});

import { GET as auth } from './auth/route';
import { GET as callback } from './callback/route';
import { POST as push } from './push/route';
import { POST as deregistration } from './deregistration/route';
import { POST as permissions } from './permissions/route';
import { GET as data } from './data/route';
import { POST as refresh } from './refresh/route';
import { generateCodeChallenge } from '@/lib/garmin/connect';
import { GARMIN_TOKEN_URL, signState } from '@/lib/garmin/oauth';

const BASE = 'https://filmmyrun.com/api/garmin';
const KEY = 'coach-key-123';
const get = (path: string, headers: Record<string, string> = {}) => new NextRequest(`${BASE}${path}`, { headers });
const post = (path: string, body: string, headers: Record<string, string> = {}) => new NextRequest(`${BASE}${path}`, { method: 'POST', body, headers });
const bearer = { Authorization: `Bearer ${KEY}` };

const TOKENS = { access_token: 'AT-secret', refresh_token: 'RT-secret', expires_in: 86_400, refresh_token_expires_in: 7_776_000, scope: 'ACTIVITY_EXPORT HEALTH_EXPORT' };
let calls: { url: string; body?: string }[];

/** Garmin's token endpoint, user id and permissions; a URL in `fail` answers 500. */
function stubGarmin(fail: string[] = []) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? String(init.body) : undefined });
    if (fail.some((f) => url.includes(f))) return new Response('no', { status: 500 });
    if (url === GARMIN_TOKEN_URL) return Response.json(TOKENS);
    if (url.endsWith('/user/id')) return Response.json({ userId: 'g-coach' });
    if (url.endsWith('/user/permissions')) return Response.json(['ACTIVITY_EXPORT', 'HEALTH_EXPORT']);
    return new Response('unexpected', { status: 404 });
  }));
}

beforeEach(() => {
  h.db.reset();
  vi.stubEnv('GARMIN_CLIENT_ID', 'cid');
  vi.stubEnv('GARMIN_CLIENT_SECRET', 'csecret');
  vi.stubEnv('GARMIN_COACH_API_KEY', KEY);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  stubGarmin();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('GET /api/garmin/auth', () => {
  it('503 when Garmin is not configured', async () => {
    vi.stubEnv('GARMIN_CLIENT_SECRET', '');
    const res = await auth();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Garmin Connect is not configured' });
  });

  it('302s to Garmin consent with an S256 challenge and stores the state', async () => {
    const res = await auth();
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const url = new URL(res.headers.get('location')!);
    expect(url.origin + url.pathname).toBe('https://connect.garmin.com/oauth2Confirm');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://filmmyrun.com/api/garmin/callback');
    const state = url.searchParams.get('state')!;
    expect(state).toMatch(/^coach_/);
    const row = h.db.garmin_oauth_states.rows.find((r) => r.state === state)!;
    expect(url.searchParams.get('code_challenge')).toBe(generateCodeChallenge(row.code_verifier));
    expect(url.toString()).not.toContain(row.code_verifier);
  });
});

describe('GET /api/garmin/callback (Coach)', () => {
  const seed = (state: string, expiresInMs = 60_000) =>
    h.db.garmin_oauth_states.rows.push({ state, code_verifier: 'the-verifier', expires_at: new Date(Date.now() + expiresInMs) });

  it('links the Garmin user, uses the state once and never shows a token', async () => {
    seed('coach_ok');
    const res = await callback(get('/callback?state=coach_ok&code=the-code'));
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(html).toContain('Garmin Connect linked successfully');
    expect(html).not.toMatch(/AT-secret|RT-secret|csecret|the-verifier|the-code/);

    const form = Object.fromEntries(new URLSearchParams(calls[0].body));
    expect(form).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', code_verifier: 'the-verifier', client_id: 'cid', redirect_uri: 'https://filmmyrun.com/api/garmin/callback' });
    expect(calls.map((c) => c.url)).toContain('https://apis.garmin.com/partner-gateway/rest/user/permissions');
    expect(h.db.garmin_oauth_states.rows).toHaveLength(0);
    expect(h.db.garmin_connections.rows).toMatchObject([{
      garmin_user_id: 'g-coach', status: 'connected', access_token: 'AT-secret', refresh_token: 'RT-secret',
      scopes: 'ACTIVITY_EXPORT HEALTH_EXPORT', permissions: ['ACTIVITY_EXPORT', 'HEALTH_EXPORT'], disconnected_at: null,
    }]);

    // Replayed: the state is gone.
    const again = await callback(get('/callback?state=coach_ok&code=the-code'));
    expect(again.status).toBe(400);
    expect(h.db.garmin_connections.rows).toHaveLength(1);
  });

  it('reconnects a deregistered user', async () => {
    h.db.garmin_connections.rows.push({ id: 1, garmin_user_id: 'g-coach', status: 'disconnected', disconnected_at: new Date(), permissions: [] });
    seed('coach_back');
    await callback(get('/callback?state=coach_back&code=c'));
    expect(h.db.garmin_connections.rows).toMatchObject([{ id: 1, status: 'connected', disconnected_at: null, access_token: 'AT-secret' }]);
  });

  it('rejects an unknown or expired state without calling Garmin', async () => {
    seed('coach_old', -1);
    for (const state of ['coach_unknown', 'coach_old']) {
      const res = await callback(get(`/callback?state=${state}&code=c`));
      expect(res.status).toBe(400);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).toContain('expired');
    }
    expect(calls).toHaveLength(0);
    expect(h.db.garmin_connections.rows).toHaveLength(0);
  });

  it('says so when the runner cancels, and clears the state', async () => {
    seed('coach_no');
    const res = await callback(get('/callback?state=coach_no&error=access_denied'));
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toContain('Garmin Connect authorization was cancelled');
    expect(h.db.garmin_oauth_states.rows).toHaveLength(0);
  });

  it('a missing code or a failed exchange is a clean page, not a crash', async () => {
    seed('coach_nocode');
    expect((await callback(get('/callback?state=coach_nocode'))).status).toBe(400);
    stubGarmin([GARMIN_TOKEN_URL]);
    seed('coach_fail');
    const res = await callback(get('/callback?state=coach_fail&code=c'));
    expect(res.status).toBe(502);
    expect(await res.text()).toContain('could not be linked');
    expect(h.db.garmin_connections.rows).toHaveLength(0);
  });

  it('keeps the tokens under pending_<hash> when Garmin will not say who it is', async () => {
    stubGarmin(['/user/id', '/user/permissions']);
    seed('coach_anon');
    expect((await callback(get('/callback?state=coach_anon&code=c'))).status).toBe(200);
    expect(h.db.garmin_connections.rows[0].garmin_user_id).toMatch(/^pending_/);
    expect(h.db.garmin_connections.rows[0].permissions).toEqual([]);
  });
});

describe('GET /api/garmin/callback (app, unchanged)', () => {
  it('links the member and sends them back to the app', async () => {
    stubGarmin(['partner-gateway']);
    const state = signState(7, 'csecret');
    const res = await callback(get(`/callback?state=${encodeURIComponent(state)}&code=c`));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('filmmyrun://garmin?result=connected');
    expect(h.db.accounts.rows).toMatchObject([{ user_id: 7, provider: 'garmin', provider_account_id: 'g-coach' }]);
    expect(h.db.garmin_connections.rows).toHaveLength(0);
    expect(h.db.garmin_oauth_states.rows).toHaveLength(0);
  });

  it('sends denied and error results to the app', async () => {
    const state = encodeURIComponent(signState(7, 'csecret'));
    expect((await callback(get(`/callback?state=${state}&error=access_denied`))).headers.get('location')).toBe('filmmyrun://garmin?result=denied');
    expect((await callback(get('/callback?state=junk&code=c'))).headers.get('location')).toBe('filmmyrun://garmin?result=error');
    expect(calls).toHaveLength(0);
  });
});

describe('POST /api/garmin/push', () => {
  it('400 on malformed JSON or a body that is not an object', async () => {
    for (const body of ['{nope', '[1,2]', 'null', '"x"']) {
      const res = await push(post('/push', body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid JSON payload' });
    }
  });

  it('stores Health and Activity summaries, deduplicated by summaryId', async () => {
    h.db.accounts.rows.push({ id: 3, user_id: 5, provider: 'garmin', provider_account_id: 'g1' });
    const body = {
      dailies: [{ userId: 'g1', summaryId: 'x-d1', calendarDate: '2026-12-23', steps: 8000 }],
      sleeps: [{ userId: 'g1', summaryId: 'x-s1', calendarDate: '2026-12-23', durationInSeconds: 27000 }],
      hrv: [{ userId: 'g1', calendarDate: '2026-12-23', lastNightAvg: 55 }],
      activities: [{ userId: 'g1', summaryId: 'a1', activityType: 'RUNNING', startTimeInSeconds: Math.floor(Date.now() / 1000), durationInSeconds: 1800, distanceInMeters: 5000 }],
    };
    const res = await push(post('/push', JSON.stringify(body)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, stored: 4, deregistered: 0, permissionsUpdated: 0 });
    // Garmin re-sends the daily with new figures.
    await push(post('/push', JSON.stringify({ dailies: [{ userId: 'g1', summaryId: 'x-d1', calendarDate: '2026-12-23', steps: 9500 }] })));
    const rows = h.db.garmin_push_events.rows;
    expect(rows.map((r) => r.summary_type).sort()).toEqual(['activities', 'dailies', 'hrv', 'sleeps']);
    expect(rows.find((r) => r.summary_type === 'dailies')!.payload.steps).toBe(9500);
    // The app member's run still reaches plan tick-off.
    expect(h.db.garmin_activities.rows).toMatchObject([{ summary_id: 'a1', account_id: 3, activity_type: 'RUNNING' }]);
  });

  it('handles deregistrations and permission changes in the same push', async () => {
    h.db.garmin_connections.rows.push({ id: 1, garmin_user_id: 'g1', access_token: 'a', refresh_token: 'r', status: 'connected', permissions: [] });
    h.db.garmin_connections.rows.push({ id: 2, garmin_user_id: 'g2', status: 'connected', permissions: [] });
    const res = await push(post('/push', JSON.stringify({ deregistrations: [{ userId: 'g1' }], userPermissionsChange: [{ userId: 'g2', permissions: ['HEALTH_EXPORT'] }] })));
    expect(await res.json()).toEqual({ ok: true, stored: 0, deregistered: 1, permissionsUpdated: 1 });
    expect(h.db.garmin_connections.rows[0]).toMatchObject({ status: 'disconnected', access_token: null, refresh_token: null });
    expect(h.db.garmin_connections.rows[1].permissions).toEqual(['HEALTH_EXPORT']);
  });

  it('still answers 200 when the database fails', async () => {
    h.db.garmin_push_events.upsert = vi.fn().mockRejectedValue(new Error('db down')) as never;
    const res = await push(post('/push', JSON.stringify({ dailies: [{ userId: 'g1', summaryId: 'd' }] })));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, stored: 0 });
  });
});

describe('POST /api/garmin/deregistration and /permissions', () => {
  beforeEach(() => {
    h.db.garmin_connections.rows.push({ id: 1, garmin_user_id: 'g1', access_token: 'a', refresh_token: 'r', access_token_expires_at: new Date(), status: 'connected', permissions: [] });
    h.db.accounts.rows.push({ id: 3, user_id: 5, provider: 'garmin', provider_account_id: 'g1', scope: null });
  });

  it('400 on malformed JSON', async () => {
    expect((await deregistration(post('/deregistration', '{'))).status).toBe(400);
    expect((await permissions(post('/permissions', 'nope'))).status).toBe(400);
  });

  it('deregistration disconnects, clears tokens, deletes the app link and records the event', async () => {
    const res = await deregistration(post('/deregistration', JSON.stringify({ deregistrations: [{ userId: 'g1' }] })));
    expect(await res.json()).toEqual({ ok: true, deregistered: 1 });
    expect(h.db.garmin_connections.rows[0]).toMatchObject({ status: 'disconnected', access_token: null, refresh_token: null, access_token_expires_at: null });
    expect(h.db.garmin_connections.rows[0].disconnected_at).toBeInstanceOf(Date);
    expect(h.db.accounts.rows).toHaveLength(0);
    expect(h.db.garmin_push_events.rows).toMatchObject([{ summary_type: 'deregistrations', garmin_user_id: 'g1' }]);
  });

  it('permissions updates both links and records the event', async () => {
    const res = await permissions(post('/permissions', JSON.stringify({ userPermissionsChange: [{ userId: 'g1', permissions: ['ACTIVITY_EXPORT'] }] })));
    expect(await res.json()).toEqual({ ok: true, updated: 1 });
    expect(h.db.garmin_connections.rows[0].permissions).toEqual(['ACTIVITY_EXPORT']);
    expect(h.db.accounts.rows[0].scope).toBe('ACTIVITY_EXPORT');
    expect(h.db.garmin_push_events.rows).toMatchObject([{ summary_type: 'userPermissionsChange' }]);
  });
});

describe('GET /api/garmin/data', () => {
  beforeEach(() => {
    const t = (min: number) => new Date(Date.UTC(2026, 11, 23, 12, min));
    const dates = { access_token_expires_at: t(60), refresh_token_expires_at: t(90), connected_at: t(0), disconnected_at: null, updated_at: t(0) };
    h.db.garmin_connections.rows.push(
      { id: 1, garmin_user_id: 'g1', access_token: 'AT-1', refresh_token: 'RT-1', status: 'connected', permissions: ['HEALTH_EXPORT'], scopes: 's', ...dates },
      { id: 2, garmin_user_id: 'g2', access_token: 'AT-2', refresh_token: 'RT-2', status: 'connected', permissions: [], scopes: null, ...dates }
    );
    h.db.garmin_push_events.rows.push(
      { id: 1, garmin_user_id: 'g1', summary_type: 'dailies', summary_id: 'd1', calendar_date: '2026-12-22', start_time_in_seconds: 1, payload: { steps: 1 }, received_at: t(1) },
      { id: 2, garmin_user_id: 'g1', summary_type: 'sleeps', summary_id: 's1', calendar_date: '2026-12-23', start_time_in_seconds: null, payload: { s: 1 }, received_at: t(2) },
      { id: 3, garmin_user_id: 'g1', summary_type: 'activities', summary_id: 'a1', calendar_date: null, start_time_in_seconds: 5, payload: { a: 1 }, received_at: t(3) },
      { id: 4, garmin_user_id: 'g2', summary_type: 'dailies', summary_id: 'd2', calendar_date: '2026-12-23', start_time_in_seconds: null, payload: { steps: 2 }, received_at: t(4) }
    );
  });

  it('503 when the Coach key is not set, 401 for a missing or wrong key, always no-store', async () => {
    vi.stubEnv('GARMIN_COACH_API_KEY', '');
    let res = await data(get('/data', bearer));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    vi.stubEnv('GARMIN_COACH_API_KEY', KEY);
    for (const headers of [{}, { Authorization: 'Bearer wrong' }, { Authorization: KEY }] as Record<string, string>[]) {
      res = await data(get('/data', headers));
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('returns connections without tokens and events newest first', async () => {
    const res = await data(get('/data', bearer));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(text).not.toMatch(/AT-1|RT-1|AT-2|RT-2|access_?[tT]oken"|refresh_?[tT]oken"/);
    const body = JSON.parse(text);
    expect(Object.keys(body.connections[0]).sort()).toEqual(
      ['accessTokenExpiresAt', 'connectedAt', 'disconnectedAt', 'garminUserId', 'id', 'permissions', 'refreshTokenExpiresAt', 'scopes', 'status', 'updatedAt']
    );
    expect(body.events.map((e: { id: number }) => e.id)).toEqual([4, 3, 2, 1]);
    expect(body.events[3]).toEqual({
      id: 1, garminUserId: 'g1', summaryType: 'dailies', summaryId: 'd1', calendarDate: '2026-12-22', startTimeInSeconds: 1, payload: { steps: 1 }, receivedAt: '2026-12-23T12:01:00.000Z',
    });
  });

  it('filters by type list, user, since and limit', async () => {
    const ids = async (q: string) => ((await (await data(get(`/data?${q}`, bearer))).json()).events as { id: number }[]).map((e) => e.id);
    expect(await ids('type=dailies,sleeps')).toEqual([4, 2, 1]);
    expect(await ids('type=dailies&userId=g1')).toEqual([1]);
    expect(await ids('since=2026-12-23T12:02:00Z')).toEqual([4, 3, 2]);
    expect(await ids('limit=2')).toEqual([4, 3]);
    expect(await ids('limit=0')).toEqual([4]);
    const res = await data(get('/data?userId=g2', bearer));
    expect((await res.json()).connections.map((c: { garminUserId: string }) => c.garminUserId)).toEqual(['g2']);
  });

  it('400 on an invalid since', async () => {
    const res = await data(get('/data?since=not-a-date', bearer));
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('POST /api/garmin/refresh', () => {
  beforeEach(() => {
    h.db.garmin_connections.rows.push(
      { id: 1, garmin_user_id: 'g1', access_token: 'old', refresh_token: 'old-rt', access_token_expires_at: new Date(Date.now() + 60_000), status: 'connected', permissions: [] },
      { id: 2, garmin_user_id: 'g2', access_token: 'old', refresh_token: 'old-rt', access_token_expires_at: new Date(Date.now() + 3_600_000), status: 'connected', permissions: [] }
    );
  });

  it('needs the Coach key and Garmin config', async () => {
    expect((await refresh(post('/refresh', ''))).status).toBe(401);
    vi.stubEnv('GARMIN_COACH_API_KEY', '');
    expect((await refresh(post('/refresh', '', bearer))).status).toBe(503);
    vi.stubEnv('GARMIN_COACH_API_KEY', KEY);
    vi.stubEnv('GARMIN_CLIENT_ID', '');
    const res = await refresh(post('/refresh', '', bearer));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls).toHaveLength(0);
  });

  it('refreshes only expiring links with an empty body, and returns no tokens', async () => {
    const res = await refresh(post('/refresh', '', bearer));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(text).not.toMatch(/AT-secret|RT-secret|old-rt/);
    expect(JSON.parse(text)).toMatchObject({ ok: true, refreshed: 1, skipped: 1, failed: 0 });
    expect(h.db.garmin_connections.rows[0]).toMatchObject({ access_token: 'AT-secret', refresh_token: 'RT-secret' });
    expect(h.db.garmin_connections.rows[1]).toMatchObject({ access_token: 'old' });
  });

  it('force refreshes one user; 400 on malformed JSON', async () => {
    const res = await refresh(post('/refresh', JSON.stringify({ userId: 'g2', force: true }), bearer));
    expect(await res.json()).toMatchObject({ ok: true, refreshed: 1, skipped: 0, failed: 0, connections: [{ garminUserId: 'g2' }] });
    expect(h.db.garmin_connections.rows[1].access_token).toBe('AT-secret');
    expect((await refresh(post('/refresh', '{bad', bearer))).status).toBe(400);
  });
});
