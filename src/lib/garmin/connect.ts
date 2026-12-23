/**
 * Garmin Connect Developer API for Stephen's Coach agent (23 Dec 2026): a web
 * OAuth 2.0 PKCE flow, Garmin's Health and Activity pushes kept whole, and a
 * private read API for Coach. The app's Garmin link (oauth.ts, `accounts`) is
 * separate and unchanged.
 *
 * Garmin issues one client id per licensee, so both flows share one redirect
 * URL, /api/garmin/callback. A Coach state starts `coach_` and lives in
 * `garmin_oauth_states`; the app's states are HMAC-signed base64url JSON, so
 * they always start `eyJ`.
 *
 * Never log a token endpoint body or a token.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  GARMIN_AUTHORIZE_URL,
  GARMIN_REDIRECT_URI,
  deregisteredIds,
  permissionChanges,
  pkceChallenge,
  tokenRequest,
  type GarminConfig,
  type TokenResponse,
} from './oauth';

export { GARMIN_AUTHORIZE_URL, GARMIN_REDIRECT_URI, GARMIN_TOKEN_URL, garminConfig, type GarminConfig } from './oauth';

const PARTNER_API = 'https://apis.garmin.com/partner-gateway/rest';
const WELLNESS_API = 'https://apis.garmin.com/wellness-api/rest';
export const COACH_STATE_PREFIX = 'coach_';
export const STATE_TTL_MS = 10 * 60_000;
/** Garmin's advice: refresh when under 10 minutes are left. */
export const REFRESH_MARGIN_MS = 600_000;
const DEFAULT_ACCESS_TTL_S = 86_400;
const DEFAULT_REFRESH_TTL_S = 7_776_000; // 90 days

// ---- PKCE ----

export const generateState = () => COACH_STATE_PREFIX + randomBytes(32).toString('base64url');
/** 64 random bytes → 86 base64url characters (RFC 7636 allows 43 to 128). */
export const generateCodeVerifier = () => randomBytes(64).toString('base64url');
/** S256: base64url(sha256(verifier)). */
export const generateCodeChallenge = (verifier: string) => pkceChallenge(verifier);
export const isCoachState = (state: string) => state.startsWith(COACH_STATE_PREFIX);

export function coachAuthorizeUrl(cfg: GarminConfig, state: string, verifier: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    code_challenge: generateCodeChallenge(verifier),
    code_challenge_method: 'S256',
    redirect_uri: GARMIN_REDIRECT_URI,
    state,
  });
  return `${GARMIN_AUTHORIZE_URL}?${q}`;
}

/** Stores a fresh state (and clears out expired ones) and returns the Garmin consent link. */
export async function startCoachAuth(cfg: GarminConfig, now = Date.now()): Promise<string> {
  const state = generateState();
  const verifier = generateCodeVerifier();
  await prisma.garmin_oauth_states.deleteMany({ where: { expires_at: { lt: new Date(now) } } }).catch((e) => {
    console.warn('Garmin state cleanup failed', (e as Error).message);
  });
  await prisma.garmin_oauth_states.create({ data: { state, code_verifier: verifier, expires_at: new Date(now + STATE_TTL_MS) } });
  return coachAuthorizeUrl(cfg, state, verifier);
}

/** Deletes the state and returns its verifier: single use. Null when unknown, already used or expired. */
export async function consumeCoachState(state: string, now = Date.now()): Promise<string | null> {
  // delete() is one statement, so two callbacks racing on one state can't both get the verifier.
  const row = await prisma.garmin_oauth_states.delete({ where: { state } }).catch(() => null);
  if (!row || row.expires_at.getTime() <= now) return null;
  return row.code_verifier;
}

export const exchangeCoachCode = (cfg: GarminConfig, code: string, verifier: string) =>
  tokenRequest({ grant_type: 'authorization_code', client_id: cfg.clientId, client_secret: cfg.clientSecret, code, code_verifier: verifier, redirect_uri: GARMIN_REDIRECT_URI });

// ---- User id and permissions ----

async function getJson(url: string, accessToken: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

/** The `sub` claim if the token is a JWT, else null. Not verified: only used to name the connection. */
export function jwtSubject(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const { sub } = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}

/**
 * Garmin's user id for a token: the partner gateway (v2 spec), then the
 * Wellness API, then the token's JWT `sub`. If all fail, `pending_<hash>` so the
 * tokens are still kept and the link can be fixed later.
 */
export async function lookupGarminUserId(accessToken: string): Promise<string> {
  for (const base of [PARTNER_API, WELLNESS_API]) {
    try {
      const { userId } = (await getJson(`${base}/user/id`, accessToken)) as { userId?: unknown };
      if (typeof userId === 'string' && userId) return userId;
      if (typeof userId === 'number') return String(userId);
    } catch (e) {
      console.warn('Garmin user id lookup failed', (e as Error).message);
    }
  }
  return jwtSubject(accessToken) ?? `pending_${createHash('sha256').update(accessToken).digest('hex').slice(0, 24)}`;
}

/** What the runner allowed (`ACTIVITY_EXPORT`, `HEALTH_EXPORT`, ...), or null if Garmin didn't say. */
export async function lookupPermissions(accessToken: string): Promise<string[] | null> {
  try {
    const body = await getJson(`${PARTNER_API}/user/permissions`, accessToken);
    const list = Array.isArray(body) ? body : (body as { permissions?: unknown })?.permissions;
    return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : null;
  } catch (e) {
    console.warn('Garmin permissions lookup failed', (e as Error).message);
    return null;
  }
}

// ---- Connections ----

const tokenFields = (t: TokenResponse, now: number) => ({
  access_token: t.access_token,
  refresh_token: t.refresh_token,
  access_token_expires_at: new Date(now + (Number.isFinite(t.expires_in) ? t.expires_in : DEFAULT_ACCESS_TTL_S) * 1000),
  refresh_token_expires_at: new Date(now + (Number.isFinite(t.refresh_token_expires_in) ? t.refresh_token_expires_in! : DEFAULT_REFRESH_TTL_S) * 1000),
  scopes: t.scope ?? null,
});

export async function saveConnection(garminUserId: string, t: TokenResponse, permissions: string[] | null, now = Date.now()) {
  const data = { ...tokenFields(t, now), status: 'connected', disconnected_at: null, ...(permissions ? { permissions } : {}) };
  await prisma.garmin_connections.upsert({
    where: { garmin_user_id: garminUserId },
    create: { garmin_user_id: garminUserId, connected_at: new Date(now), ...data },
    update: { connected_at: new Date(now), ...data },
  });
}

/** Everything about a connection Coach may see. Tokens are never selected. */
export const PUBLIC_CONNECTION_SELECT = {
  id: true,
  garmin_user_id: true,
  status: true,
  permissions: true,
  scopes: true,
  access_token_expires_at: true,
  refresh_token_expires_at: true,
  connected_at: true,
  disconnected_at: true,
  updated_at: true,
} satisfies Prisma.garmin_connectionsSelect;

type PublicConnectionRow = Prisma.garmin_connectionsGetPayload<{ select: typeof PUBLIC_CONNECTION_SELECT }>;

export const publicConnection = (c: PublicConnectionRow) => ({
  id: c.id,
  garminUserId: c.garmin_user_id,
  status: c.status,
  permissions: c.permissions,
  scopes: c.scopes,
  accessTokenExpiresAt: c.access_token_expires_at,
  refreshTokenExpiresAt: c.refresh_token_expires_at,
  connectedAt: c.connected_at,
  disconnectedAt: c.disconnected_at,
  updatedAt: c.updated_at,
});

export async function listConnections(userId?: string) {
  const rows = await prisma.garmin_connections.findMany({
    where: userId ? { garmin_user_id: userId } : {},
    select: PUBLIC_CONNECTION_SELECT,
    orderBy: { id: 'asc' },
  });
  return rows.map(publicConnection);
}

// ---- Token refresh ----

export type RefreshableConnection = { id: number; garmin_user_id: string; refresh_token: string | null; access_token_expires_at: Date | null; status?: string };
export type RefreshOptions = { force?: boolean; now?: number };
export type RefreshResult = 'refreshed' | 'skipped' | 'failed';

export const needsRefresh = (c: Pick<RefreshableConnection, 'access_token_expires_at'>, now = Date.now()) =>
  !c.access_token_expires_at || c.access_token_expires_at.getTime() - now <= REFRESH_MARGIN_MS;

/** Refreshes when the access token is missing, expired or has 10 minutes or less left (or `force`). Garmin rotates the refresh token every time. */
export async function refreshConnectionIfNeeded(c: RefreshableConnection, cfg: GarminConfig, options: RefreshOptions = {}): Promise<RefreshResult> {
  const now = options.now ?? Date.now();
  if (c.status && c.status !== 'connected') return 'skipped';
  if (!options.force && !needsRefresh(c, now)) return 'skipped';
  if (!c.refresh_token) return 'failed';
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: c.refresh_token });
    await prisma.garmin_connections.update({ where: { id: c.id }, data: tokenFields(t, now) });
    return 'refreshed';
  } catch (e) {
    console.warn('Garmin refresh failed for', c.garmin_user_id, (e as Error).message);
    return 'failed';
  }
}

/** Runs refreshConnectionIfNeeded over every connected link (or one Garmin user's). */
export async function refreshAllExpiringConnections(cfg: GarminConfig, options: RefreshOptions & { userId?: string } = {}) {
  const rows = await prisma.garmin_connections.findMany({
    where: { status: 'connected', ...(options.userId ? { garmin_user_id: options.userId } : {}) },
    select: { id: true, garmin_user_id: true, refresh_token: true, access_token_expires_at: true, status: true },
    orderBy: { id: 'asc' },
  });
  const counts = { refreshed: 0, skipped: 0, failed: 0 };
  for (const row of rows) counts[await refreshConnectionIfNeeded(row, cfg, options)]++;
  return { ...counts, connections: await listConnections(options.userId) };
}

// ---- Coach API key ----

export type CoachAuth = { ok: true } | { ok: false; status: 401 | 503; error: string };

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** Bearer GARMIN_COACH_API_KEY, compared in constant time. Fails closed: no key set, nobody gets in. */
export function verifyCoachApiKey(req: Request): CoachAuth {
  const key = process.env.GARMIN_COACH_API_KEY?.trim();
  if (!key) return { ok: false, status: 503, error: 'Coach Garmin API is not configured' };
  const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '');
  if (!m) return { ok: false, status: 401, error: 'Unauthorized' };
  // Hashing first gives equal-length buffers, so timingSafeEqual never throws on a length mismatch.
  return timingSafeEqual(sha256(m[1]), sha256(key)) ? { ok: true } : { ok: false, status: 401, error: 'Unauthorized' };
}

// ---- Pushes ----

/** The Health and Activity API push keys Garmin documents. Any other array of objects is stored too. */
export const GARMIN_SUMMARY_TYPES = [
  'dailies', 'epochs', 'sleeps', 'bodyComps', 'stressDetails', 'userMetrics', 'pulseOx', 'respiration', 'hrv',
  'bloodPressures', 'healthSnapshot', 'skinTemp', 'allDayRespiration', 'thirdPartyDailies', 'activities',
  'activityDetails', 'manuallyUpdatedActivities', 'moveIQActivities', 'activityFiles', 'garminScores', 'womenHealth',
] as const;
/** Handled by handleDeregistrations and handlePermissionChanges, not stored as summaries. */
const CONTROL_KEYS = new Set(['deregistrations', 'userPermissionsChange']);

export type GarminSummary = {
  summaryType: string;
  garminUserId: string;
  summaryId: string | null;
  calendarDate: string | null;
  startTimeInSeconds: number | null;
  payload: Record<string, unknown>;
};

/** A JSON object (not null, not an array): the only push body shape Garmin sends. */
export const isJsonObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Garmin's older pushes carry the runner's access token; it never goes in the database. */
function withoutTokens(item: Record<string, unknown>): Record<string, unknown> {
  const { userAccessToken: _token, ...rest } = item;
  return rest;
}

/** Every summary in a push body, with the fields we index on pulled out. Items without a userId are dropped. */
export function pushedSummaries(body: unknown): GarminSummary[] {
  if (!isJsonObject(body)) return [];
  return Object.entries(body).flatMap(([summaryType, list]) => {
    if (CONTROL_KEYS.has(summaryType) || !Array.isArray(list)) return [];
    return list.flatMap((item): GarminSummary[] => {
      if (!isJsonObject(item)) return [];
      const userId = typeof item.userId === 'number' ? String(item.userId) : item.userId;
      if (typeof userId !== 'string' || !userId) return [];
      const start = item.startTimeInSeconds;
      return [{
        summaryType,
        garminUserId: userId,
        summaryId: item.summaryId != null ? String(item.summaryId) : null,
        calendarDate: typeof item.calendarDate === 'string' ? item.calendarDate : null,
        startTimeInSeconds: typeof start === 'number' && Number.isFinite(start) ? Math.trunc(start) : null,
        payload: withoutTokens(item),
      }];
    });
  });
}

/** One write per summary; a summary Garmin re-sends (same type and id) replaces the old row. Returns how many were stored. */
export async function storeSummaries(summaries: GarminSummary[], now = Date.now()): Promise<number> {
  let stored = 0;
  for (const s of summaries) {
    const data = {
      garmin_user_id: s.garminUserId,
      calendar_date: s.calendarDate,
      start_time_in_seconds: s.startTimeInSeconds,
      payload: s.payload as Prisma.InputJsonObject,
      received_at: new Date(now),
    };
    try {
      if (s.summaryId) {
        await prisma.garmin_push_events.upsert({
          where: { summary_type_summary_id: { summary_type: s.summaryType, summary_id: s.summaryId } },
          create: { summary_type: s.summaryType, summary_id: s.summaryId, ...data },
          update: data,
        });
      } else {
        await prisma.garmin_push_events.create({ data: { summary_type: s.summaryType, summary_id: null, ...data } });
      }
      stored++;
    } catch (e) {
      // One odd item must never turn the whole push into a 500: Garmin would retry it forever.
      console.warn('Garmin summary not stored', s.summaryType, s.summaryId ?? '', (e as Error).message);
    }
  }
  return stored;
}

async function recordEvent(summaryType: string, garminUserId: string, payload: Record<string, unknown>) {
  await prisma.garmin_push_events
    .create({ data: { summary_type: summaryType, garmin_user_id: garminUserId, summary_id: null, payload: payload as Prisma.InputJsonObject } })
    .catch((e) => console.warn('Garmin event not recorded', summaryType, (e as Error).message));
}

/**
 * A runner disconnected in Garmin Connect: the Coach connection keeps its row
 * but loses its tokens, and the app's link is deleted (with its runs, by
 * cascade) as the app's privacy promise says. Returns how many users.
 */
export async function handleDeregistrations(body: unknown, now = Date.now()): Promise<number> {
  const ids = [...new Set(deregisteredIds(body))];
  if (!ids.length) return 0;
  try {
    await prisma.garmin_connections.updateMany({
      where: { garmin_user_id: { in: ids } },
      data: { status: 'disconnected', access_token: null, refresh_token: null, access_token_expires_at: null, refresh_token_expires_at: null, disconnected_at: new Date(now) },
    });
  } catch (e) {
    console.warn('Garmin deregistration (connections) failed', (e as Error).message);
  }
  try {
    await prisma.accounts.deleteMany({ where: { provider: 'garmin', provider_account_id: { in: ids } } });
  } catch (e) {
    console.warn('Garmin deregistration (app links) failed', (e as Error).message);
  }
  for (const userId of ids) await recordEvent('deregistrations', userId, { userId });
  return ids.length;
}

/** A runner changed what they share: saved on the Coach connection and the app link. Returns how many users. */
export async function handlePermissionChanges(body: unknown): Promise<number> {
  const changes = permissionChanges(body);
  for (const c of changes) {
    try {
      await prisma.garmin_connections.updateMany({ where: { garmin_user_id: c.userId }, data: { permissions: c.permissions } });
      await prisma.accounts.updateMany({ where: { provider: 'garmin', provider_account_id: c.userId }, data: { scope: c.permissions.join(' ') } });
    } catch (e) {
      console.warn('Garmin permissions change failed', (e as Error).message);
    }
    await recordEvent('userPermissionsChange', c.userId, { userId: c.userId, permissions: c.permissions });
  }
  return changes.length;
}

// ---- Reading for Coach ----

export type EventQuery = { types?: string[]; since?: Date; userId?: string; limit: number };

export async function listEvents(q: EventQuery) {
  const rows = await prisma.garmin_push_events.findMany({
    where: {
      ...(q.types?.length ? { summary_type: { in: q.types } } : {}),
      ...(q.since ? { received_at: { gte: q.since } } : {}),
      ...(q.userId ? { garmin_user_id: q.userId } : {}),
    },
    orderBy: [{ received_at: 'desc' }, { id: 'desc' }],
    take: q.limit,
  });
  return rows.map((e) => ({
    id: e.id,
    garminUserId: e.garmin_user_id,
    summaryType: e.summary_type,
    summaryId: e.summary_id,
    calendarDate: e.calendar_date,
    startTimeInSeconds: e.start_time_in_seconds,
    payload: e.payload,
    receivedAt: e.received_at,
  }));
}

/** `since` as an ISO date or a Unix timestamp (seconds, or milliseconds when 13+ digits). Null if not a date. */
export function parseSince(value: string): Date | null {
  const v = value.trim();
  if (!v) return null;
  const d = /^\d+$/.test(v) ? new Date(v.length >= 13 ? Number(v) : Number(v) * 1000) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Default 50, kept within 1 to 200. */
export function parseLimit(value: string | null): number {
  const n = value == null ? NaN : parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(200, Math.max(1, n)) : 50;
}
