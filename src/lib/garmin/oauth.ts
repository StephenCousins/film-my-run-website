/**
 * Garmin Connect Developer Program (Starter, accepted 29 Nov 2026): OAuth 2.0
 * with PKCE. The app asks for a link, opens it in a browser sheet, the runner
 * approves on Garmin, Garmin sends them to /api/garmin/callback, and we send
 * them back to the app on filmmyrun://garmin?result=…
 *
 * The link is stored in `accounts` (provider 'garmin', provider_account_id =
 * Garmin's user id), so it is deleted with the account by cascade.
 *
 * No table for the half-finished handshake: `state` is signed with the client
 * secret and carries the member id, and the PKCE verifier is derived from the
 * state with the same secret, so the callback can rebuild it and a code thief
 * who sees the state cannot.
 *
 * Endpoints are from Garmin's OAuth2 PKCE and Wellness API docs; check them
 * against the Developer Portal's copy if a call starts failing.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { prisma } from '@/lib/db';

export const GARMIN_AUTHORIZE_URL = 'https://connect.garmin.com/oauth2Confirm';
export const GARMIN_TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
const API = 'https://apis.garmin.com/wellness-api/rest';
/** Must match the redirect URL registered in the Developer Portal exactly. */
export const GARMIN_REDIRECT_URI = process.env.GARMIN_REDIRECT_URI || 'https://filmmyrun.com/api/garmin/callback';
export const APP_RETURN = 'filmmyrun://garmin';
const STATE_TTL_MS = 15 * 60_000;

export type GarminConfig = { clientId: string; clientSecret: string };

/** Null until GARMIN_CLIENT_ID and GARMIN_CLIENT_SECRET are set on Railway. */
export function garminConfig(): GarminConfig | null {
  const clientId = process.env.GARMIN_CLIENT_ID?.trim();
  const clientSecret = process.env.GARMIN_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const b64url = (b: Buffer) => b.toString('base64url');
const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest();

export function signState(userId: number, secret: string, now = Date.now()): string {
  const body = b64url(Buffer.from(JSON.stringify({ u: userId, e: now + STATE_TTL_MS, n: b64url(randomBytes(12)) })));
  return `${body}.${b64url(hmac(secret, body))}`;
}

/** The member id inside a state we signed and that has not expired, else null. */
export function readState(state: string, secret: string, now = Date.now()): number | null {
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const want = hmac(secret, body);
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(body, 'base64url').toString());
    return Number.isInteger(u) && typeof e === 'number' && e > now ? u : null;
  } catch {
    return null;
  }
}

/** 43 characters of base64url: a valid PKCE verifier, rebuildable only with the secret. */
export const pkceVerifier = (state: string, secret: string) => b64url(hmac(secret, `pkce:${state}`));
export const pkceChallenge = (verifier: string) => b64url(createHash('sha256').update(verifier).digest());

export function authorizeUrl(cfg: GarminConfig, userId: number, now = Date.now()): string {
  const state = signState(userId, cfg.clientSecret, now);
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    code_challenge: pkceChallenge(pkceVerifier(state, cfg.clientSecret)),
    code_challenge_method: 'S256',
    redirect_uri: GARMIN_REDIRECT_URI,
    state,
  });
  return `${GARMIN_AUTHORIZE_URL}?${q}`;
}

export type TokenResponse = { access_token: string; refresh_token: string; expires_in: number; refresh_token_expires_in?: number; scope?: string; token_type?: string };

/** Garmin's token endpoint (code exchange or refresh). Also used by connect.ts. */
export async function tokenRequest(form: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(GARMIN_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  // Never log the body: it holds tokens.
  if (!res.ok) throw new Error(`Garmin token endpoint ${res.status}`);
  return res.json();
}

export const exchangeCode = (cfg: GarminConfig, code: string, verifier: string) =>
  tokenRequest({ grant_type: 'authorization_code', client_id: cfg.clientId, client_secret: cfg.clientSecret, code, code_verifier: verifier, redirect_uri: GARMIN_REDIRECT_URI });

export async function garminUserId(accessToken: string): Promise<string> {
  const res = await fetch(`${API}/user/id`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Garmin user id ${res.status}`);
  const { userId } = await res.json();
  if (typeof userId !== 'string' || !userId) throw new Error('Garmin user id missing');
  return userId;
}

const tokenFields = (t: TokenResponse, now = Date.now()) => ({
  access_token: t.access_token,
  refresh_token: t.refresh_token,
  expires_at: Math.floor(now / 1000) + t.expires_in,
  token_type: t.token_type ?? 'Bearer',
  scope: t.scope ?? null,
});

/**
 * One Garmin per member, one member per Garmin: connecting moves the Garmin
 * link to this member (they just proved they own it) and drops any other
 * Garmin this member had.
 */
export async function linkGarmin(userId: number, garminId: string, t: TokenResponse) {
  await prisma.$transaction([
    prisma.accounts.deleteMany({ where: { user_id: userId, provider: 'garmin', NOT: { provider_account_id: garminId } } }),
    prisma.accounts.upsert({
      where: { provider_provider_account_id: { provider: 'garmin', provider_account_id: garminId } },
      create: { user_id: userId, type: 'oauth', provider: 'garmin', provider_account_id: garminId, ...tokenFields(t) },
      update: { user_id: userId, ...tokenFields(t) },
    }),
  ]);
}

export const garminLink = (userId: number) => prisma.accounts.findFirst({ where: { user_id: userId, provider: 'garmin' } });

/** A live access token for this member's Garmin, refreshing it when it has under 10 minutes left; null if not connected or the refresh is refused. */
export async function garminAccessToken(userId: number, cfg: GarminConfig, now = Date.now()): Promise<string | null> {
  const a = await garminLink(userId);
  if (!a?.access_token) return null;
  if ((a.expires_at ?? 0) * 1000 - now > 10 * 60_000) return a.access_token;
  if (!a.refresh_token) return null;
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: a.refresh_token });
    await prisma.accounts.update({ where: { id: a.id }, data: tokenFields(t, now) });
    return t.access_token;
  } catch (e) {
    console.warn('Garmin refresh failed for member', userId, (e as Error).message);
    return null;
  }
}

/**
 * Disconnect: tell Garmin to stop sending (best effort), then delete the link.
 * The privacy page promises deletion on disconnect, so the delete always runs.
 */
export async function disconnectGarmin(userId: number) {
  const cfg = garminConfig();
  const token = cfg ? await garminAccessToken(userId, cfg) : null;
  if (token) {
    const res = await fetch(`${API}/user/registration`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch((e) => e as Error);
    if (res instanceof Error || !res.ok) console.warn('Garmin deregistration failed for member', userId, res instanceof Error ? res.message : res.status);
  }
  await prisma.accounts.deleteMany({ where: { user_id: userId, provider: 'garmin' } });
}

/** Garmin user ids in a deregistration push: `{ deregistrations: [{ userId }] }`. */
export function deregisteredIds(body: unknown): string[] {
  const list = (body as { deregistrations?: unknown })?.deregistrations;
  return Array.isArray(list) ? list.map((d) => d?.userId).filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
}

/** `{ userPermissionsChange: [{ userId, permissions: [...] }] }` → what each runner now allows. */
export function permissionChanges(body: unknown): { userId: string; permissions: string[] }[] {
  const list = (body as { userPermissionsChange?: unknown })?.userPermissionsChange;
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => typeof c?.userId === 'string' && Array.isArray(c?.permissions))
    .map((c) => ({ userId: c.userId, permissions: c.permissions.filter((p: unknown) => typeof p === 'string') }));
}

export type GarminActivity = { userId: string; summaryId: string; activityType: string; startAt: Date; durationS: number; distanceM: number | null };

/** Run and walk kinds plan tick-off can use; everything else Garmin sends is ignored and never stored. */
export const isRunOrWalk = (type: string) => /RUN|WALK|HIK/.test(type);

/**
 * Activity summaries from a push: `{ activities: [{ userId, summaryId, activityType,
 * startTimeInSeconds, durationInSeconds, distanceInMeters }] }`. Only runs and walks;
 * heart rate, route and the rest are dropped before they reach the database.
 */
export function pushedActivities(body: unknown): GarminActivity[] {
  const list = (body as { activities?: unknown })?.activities;
  if (!Array.isArray(list)) return [];
  return list.flatMap((a) => {
    const type = typeof a?.activityType === 'string' ? a.activityType.toUpperCase() : '';
    if (typeof a?.userId !== 'string' || a.summaryId == null || !isRunOrWalk(type)) return [];
    if (!Number.isFinite(a.startTimeInSeconds) || !Number.isFinite(a.durationInSeconds) || a.durationInSeconds <= 0) return [];
    return [{
      userId: a.userId,
      summaryId: String(a.summaryId),
      activityType: type,
      startAt: new Date(a.startTimeInSeconds * 1000),
      durationS: Math.round(a.durationInSeconds),
      distanceM: Number.isFinite(a.distanceInMeters) ? a.distanceInMeters : null,
    }];
  });
}

/** Garmin runs older than this are deleted: plan tick-off only looks back 14 days. */
export const KEEP_ACTIVITY_DAYS = 60;

/** Stores pushed runs against their Garmin link; a run for a Garmin id nobody has linked is dropped. Returns how many were stored. */
export async function storeActivities(acts: GarminActivity[], now = Date.now()): Promise<number> {
  if (!acts.length) return 0;
  const links = await prisma.accounts.findMany({ where: { provider: 'garmin', provider_account_id: { in: [...new Set(acts.map((a) => a.userId))] } }, select: { id: true, provider_account_id: true } });
  const accountFor = new Map(links.map((l) => [l.provider_account_id, l.id]));
  let stored = 0;
  for (const a of acts) {
    const account_id = accountFor.get(a.userId);
    if (!account_id) continue;
    const data = { account_id, activity_type: a.activityType, start_at: a.startAt, duration_s: a.durationS, distance_m: a.distanceM };
    // Garmin re-sends a summary when it changes (an edited activity): same summaryId, newer figures.
    await prisma.garmin_activities.upsert({ where: { summary_id: a.summaryId }, create: { summary_id: a.summaryId, ...data }, update: data });
    stored++;
  }
  await prisma.garmin_activities.deleteMany({ where: { start_at: { lt: new Date(now - KEEP_ACTIVITY_DAYS * 86_400_000) } } });
  return stored;
}
