import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakePrisma } from './connect.fixtures';

const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock('@/lib/db', async () => {
  const { fakePrisma } = await import('./connect.fixtures');
  h.db = fakePrisma();
  return { prisma: h.db };
});

import {
  consumeCoachState,
  generateCodeChallenge,
  generateCodeVerifier,
  generateState,
  handleDeregistrations,
  handlePermissionChanges,
  isCoachState,
  jwtSubject,
  lookupGarminUserId,
  needsRefresh,
  parseLimit,
  parseSince,
  pushedSummaries,
  refreshAllExpiringConnections,
  refreshConnectionIfNeeded,
  startCoachAuth,
  storeSummaries,
  verifyCoachApiKey,
} from './connect';
import { GARMIN_TOKEN_URL, signState } from './oauth';

const cfg = { clientId: 'cid', clientSecret: 'csecret' };
const NOW = Date.UTC(2026, 11, 23, 12);

beforeEach(() => {
  h.db.reset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('PKCE', () => {
  it('makes coach_ states the app flow can never produce', () => {
    const s = generateState();
    expect(s).toMatch(/^coach_[A-Za-z0-9_-]{43}$/);
    expect(generateState()).not.toBe(s);
    expect(isCoachState(s)).toBe(true);
    expect(isCoachState(signState(42, 'secret'))).toBe(false);
  });

  it('makes 86-character URL-safe verifiers (RFC 7636: 43 to 128)', () => {
    const v = generateCodeVerifier();
    expect(v).toHaveLength(86);
    expect(v).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(generateCodeVerifier()).not.toBe(v);
  });

  it('computes S256 challenges (RFC 7636 appendix B vector)', () => {
    expect(generateCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('OAuth state store', () => {
  it('stores a 10-minute state and clears expired ones', async () => {
    h.db.garmin_oauth_states.rows.push({ state: 'coach_old', code_verifier: 'v', expires_at: new Date(NOW - 1) });
    const url = new URL(await startCoachAuth(cfg, NOW));
    const [row] = h.db.garmin_oauth_states.rows;
    expect(h.db.garmin_oauth_states.rows).toHaveLength(1);
    expect(row.state).toBe(url.searchParams.get('state'));
    expect(row.expires_at.getTime()).toBe(NOW + 10 * 60_000);
    expect(url.searchParams.get('code_challenge')).toBe(generateCodeChallenge(row.code_verifier));
  });

  it('is single use and refuses an expired state', async () => {
    h.db.garmin_oauth_states.rows.push(
      { state: 'coach_a', code_verifier: 'va', expires_at: new Date(NOW + 1000) },
      { state: 'coach_b', code_verifier: 'vb', expires_at: new Date(NOW - 1000) }
    );
    expect(await consumeCoachState('coach_a', NOW)).toBe('va');
    expect(await consumeCoachState('coach_a', NOW)).toBeNull();
    expect(await consumeCoachState('coach_b', NOW)).toBeNull();
    expect(await consumeCoachState('coach_nope', NOW)).toBeNull();
    expect(h.db.garmin_oauth_states.rows).toHaveLength(0);
  });
});

describe('Garmin user id', () => {
  const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

  it('tries the partner gateway, then the Wellness API', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      return url.includes('partner-gateway') ? new Response('nope', { status: 404 }) : Response.json({ userId: 'g-wellness' });
    }));
    expect(await lookupGarminUserId('tok')).toBe('g-wellness');
    expect(urls).toEqual(['https://apis.garmin.com/partner-gateway/rest/user/id', 'https://apis.garmin.com/wellness-api/rest/user/id']);
  });

  it('falls back to the JWT sub, then to pending_<hash>', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    expect(await lookupGarminUserId(jwt({ sub: 'g-jwt' }))).toBe('g-jwt');
    const pending = await lookupGarminUserId('opaque-token');
    expect(pending).toMatch(/^pending_[0-9a-f]{24}$/);
    expect(pending).not.toContain('opaque');
    expect(jwtSubject('not.a.jwt')).toBeNull();
  });
});

describe('verifyCoachApiKey', () => {
  const req = (auth?: string) => new Request('https://filmmyrun.com/api/garmin/data', { headers: auth ? { Authorization: auth } : {} });

  it('fails closed when no key is set', () => {
    vi.stubEnv('GARMIN_COACH_API_KEY', '  ');
    expect(verifyCoachApiKey(req('Bearer anything'))).toEqual({ ok: false, status: 503, error: 'Coach Garmin API is not configured' });
  });

  it('accepts only the right Bearer key, whatever the length of a wrong one', () => {
    vi.stubEnv('GARMIN_COACH_API_KEY', 'the-key');
    expect(verifyCoachApiKey(req('Bearer the-key'))).toEqual({ ok: true });
    expect(verifyCoachApiKey(req('bearer the-key'))).toEqual({ ok: true });
    for (const bad of [undefined, 'the-key', 'Basic the-key', 'Bearer ', 'Bearer the-ke', 'Bearer the-key-and-more'])
      expect(verifyCoachApiKey(req(bad))).toEqual({ ok: false, status: 401, error: 'Unauthorized' });
  });
});

describe('push summaries', () => {
  it('reads every summary type, known or new, and skips control keys and junk', () => {
    const got = pushedSummaries({
      dailies: [{ userId: 'g1', summaryId: 'd1', calendarDate: '2026-12-23', startTimeInSeconds: 1766448000.7, steps: 9000, userAccessToken: 'secret' }],
      hrv: [{ userId: 'g1', calendarDate: '2026-12-23', lastNightAvg: 52 }],
      futureThing: [{ userId: 'g1', summaryId: 7 }],
      sleeps: [null, 'x', { summaryId: 'no-user' }],
      deregistrations: [{ userId: 'g1' }],
      userPermissionsChange: [{ userId: 'g1', permissions: [] }],
      notAList: { userId: 'g1' },
    });
    expect(got).toEqual([
      { summaryType: 'dailies', garminUserId: 'g1', summaryId: 'd1', calendarDate: '2026-12-23', startTimeInSeconds: 1766448000, payload: { userId: 'g1', summaryId: 'd1', calendarDate: '2026-12-23', startTimeInSeconds: 1766448000.7, steps: 9000 } },
      { summaryType: 'hrv', garminUserId: 'g1', summaryId: null, calendarDate: '2026-12-23', startTimeInSeconds: null, payload: { userId: 'g1', calendarDate: '2026-12-23', lastNightAvg: 52 } },
      { summaryType: 'futureThing', garminUserId: 'g1', summaryId: '7', calendarDate: null, startTimeInSeconds: null, payload: { userId: 'g1', summaryId: 7 } },
    ]);
    expect(pushedSummaries(null)).toEqual([]);
    expect(pushedSummaries([{ userId: 'g1' }])).toEqual([]);
  });

  it('upserts on (type, summaryId) and always inserts summaries without an id', async () => {
    const push = { dailies: [{ userId: 'g1', summaryId: 'd1', steps: 1 }], hrv: [{ userId: 'g1', lastNightAvg: 50 }] };
    expect(await storeSummaries(pushedSummaries(push), NOW)).toBe(2);
    expect(await storeSummaries(pushedSummaries({ dailies: [{ userId: 'g1', summaryId: 'd1', steps: 2 }], hrv: [{ userId: 'g1', lastNightAvg: 51 }] }), NOW + 1)).toBe(2);
    // Same id, other type: a different summary.
    await storeSummaries(pushedSummaries({ sleeps: [{ userId: 'g1', summaryId: 'd1' }] }), NOW);
    const rows = h.db.garmin_push_events.rows;
    expect(rows.filter((r) => r.summary_type === 'dailies')).toHaveLength(1);
    expect(rows.find((r) => r.summary_type === 'dailies')!.payload).toEqual({ userId: 'g1', summaryId: 'd1', steps: 2 });
    expect(rows.filter((r) => r.summary_type === 'hrv')).toHaveLength(2);
    expect(rows.filter((r) => r.summary_type === 'sleeps')).toHaveLength(1);
  });

  it('keeps going when one write fails', async () => {
    const create = h.db.garmin_push_events.create;
    h.db.garmin_push_events.create = vi.fn().mockRejectedValueOnce(new Error('boom')).mockImplementation(create);
    expect(await storeSummaries(pushedSummaries({ epochs: [{ userId: 'g1' }, { userId: 'g1' }] }))).toBe(1);
    h.db.garmin_push_events.create = create;
  });
});

describe('deregistration and permissions', () => {
  beforeEach(() => {
    h.db.garmin_connections.rows.push({ id: 1, garmin_user_id: 'g1', access_token: 'at', refresh_token: 'rt', access_token_expires_at: new Date(NOW), refresh_token_expires_at: new Date(NOW), status: 'connected', permissions: [], disconnected_at: null });
    h.db.accounts.rows.push({ id: 9, user_id: 5, provider: 'garmin', provider_account_id: 'g1', scope: null });
  });

  it('disconnects the Coach link, clears its tokens and deletes the app link', async () => {
    expect(await handleDeregistrations({ deregistrations: [{ userId: 'g1' }, { userId: 'g1' }] }, NOW)).toBe(1);
    expect(h.db.garmin_connections.rows[0]).toMatchObject({ status: 'disconnected', access_token: null, refresh_token: null, access_token_expires_at: null, refresh_token_expires_at: null, disconnected_at: new Date(NOW) });
    expect(h.db.accounts.rows).toHaveLength(0);
    expect(h.db.garmin_push_events.rows).toMatchObject([{ summary_type: 'deregistrations', garmin_user_id: 'g1', payload: { userId: 'g1' } }]);
    expect(await handleDeregistrations({})).toBe(0);
  });

  it('stores new permissions on both links', async () => {
    expect(await handlePermissionChanges({ userPermissionsChange: [{ userId: 'g1', permissions: ['ACTIVITY_EXPORT', 'HEALTH_EXPORT'] }] })).toBe(1);
    expect(h.db.garmin_connections.rows[0].permissions).toEqual(['ACTIVITY_EXPORT', 'HEALTH_EXPORT']);
    expect(h.db.accounts.rows[0].scope).toBe('ACTIVITY_EXPORT HEALTH_EXPORT');
    expect(h.db.garmin_push_events.rows).toMatchObject([{ summary_type: 'userPermissionsChange', garmin_user_id: 'g1' }]);
  });
});

describe('token refresh', () => {
  const tokenReply = { access_token: 'new-at', refresh_token: 'new-rt', expires_in: 86_400, refresh_token_expires_in: 7_776_000, scope: 'HEALTH_EXPORT' };
  const conn = (expiresInMs: number | null, extra = {}) => ({
    id: 1, garmin_user_id: 'g1', refresh_token: 'old-rt', status: 'connected',
    access_token_expires_at: expiresInMs === null ? null : new Date(NOW + expiresInMs), ...extra,
  });
  let forms: URLSearchParams[];

  beforeEach(() => {
    forms = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe(GARMIN_TOKEN_URL);
      forms.push(init.body as URLSearchParams);
      return Response.json(tokenReply);
    }));
  });

  it('knows when a token needs refreshing (10 minutes)', () => {
    expect(needsRefresh(conn(null), NOW)).toBe(true);
    expect(needsRefresh(conn(-1), NOW)).toBe(true);
    expect(needsRefresh(conn(600_000), NOW)).toBe(true);
    expect(needsRefresh(conn(600_001), NOW)).toBe(false);
  });

  it('refreshes an expiring token and stores the rotated refresh token', async () => {
    h.db.garmin_connections.rows.push({ ...conn(60_000), access_token: 'old-at' });
    expect(await refreshConnectionIfNeeded(conn(60_000), cfg, { now: NOW })).toBe('refreshed');
    expect(Object.fromEntries(forms[0])).toEqual({ grant_type: 'refresh_token', client_id: 'cid', client_secret: 'csecret', refresh_token: 'old-rt' });
    expect(h.db.garmin_connections.rows[0]).toMatchObject({
      access_token: 'new-at',
      refresh_token: 'new-rt',
      access_token_expires_at: new Date(NOW + 86_400_000),
      refresh_token_expires_at: new Date(NOW + 7_776_000_000),
      scopes: 'HEALTH_EXPORT',
    });
  });

  it('defaults the lifetimes when Garmin leaves them out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ access_token: 'a', refresh_token: 'r' })));
    h.db.garmin_connections.rows.push(conn(null));
    await refreshConnectionIfNeeded(conn(null), cfg, { now: NOW });
    expect(h.db.garmin_connections.rows[0].access_token_expires_at).toEqual(new Date(NOW + 86_400_000));
    expect(h.db.garmin_connections.rows[0].refresh_token_expires_at).toEqual(new Date(NOW + 90 * 86_400_000));
  });

  it('skips a fresh token unless forced, and fails without a refresh token or when Garmin refuses', async () => {
    h.db.garmin_connections.rows.push(conn(3_600_000));
    expect(await refreshConnectionIfNeeded(conn(3_600_000), cfg, { now: NOW })).toBe('skipped');
    expect(forms).toHaveLength(0);
    expect(await refreshConnectionIfNeeded(conn(3_600_000), cfg, { now: NOW, force: true })).toBe('refreshed');
    expect(await refreshConnectionIfNeeded(conn(null, { refresh_token: null }), cfg, { now: NOW })).toBe('failed');
    expect(await refreshConnectionIfNeeded(conn(null, { status: 'disconnected' }), cfg, { now: NOW })).toBe('skipped');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"access_token":"leak"}', { status: 400 })));
    expect(await refreshConnectionIfNeeded(conn(null), cfg, { now: NOW })).toBe('failed');
  });

  it('refreshes every expiring connected link and returns no tokens', async () => {
    h.db.garmin_connections.rows.push(
      { ...conn(60_000), id: 1, garmin_user_id: 'g1', access_token: 'old-at' },
      { ...conn(3_600_000), id: 2, garmin_user_id: 'g2', access_token: 'old-at' },
      { ...conn(null), id: 3, garmin_user_id: 'g3', status: 'disconnected', refresh_token: null }
    );
    const result = await refreshAllExpiringConnections(cfg, { now: NOW });
    expect(result).toMatchObject({ refreshed: 1, skipped: 1, failed: 0 });
    expect(result.connections.map((c) => c.garminUserId)).toEqual(['g1', 'g2', 'g3']);
    expect(JSON.stringify(result)).not.toMatch(/new-at|new-rt|old-at|old-rt|access_token|refresh_token"/);
    expect((await refreshAllExpiringConnections(cfg, { now: NOW, userId: 'g2', force: true })).refreshed).toBe(1);
  });
});

describe('Coach query params', () => {
  it('parses since as ISO or Unix time', () => {
    expect(parseSince('2026-12-23')).toEqual(new Date('2026-12-23T00:00:00Z'));
    expect(parseSince('1766448000')).toEqual(new Date(1_766_448_000_000));
    expect(parseSince('1766448000000')).toEqual(new Date(1_766_448_000_000));
    expect(parseSince('yesterday')).toBeNull();
    expect(parseSince(' ')).toBeNull();
  });
  it('clamps limit to 1..200, default 50', () => {
    expect(parseLimit(null)).toBe(50);
    expect(parseLimit('abc')).toBe(50);
    expect(parseLimit('0')).toBe(1);
    expect(parseLimit('20')).toBe(20);
    expect(parseLimit('9999')).toBe(200);
  });
});
