import { NextRequest, NextResponse } from 'next/server';
import { garminConfig, isJsonObject, refreshAllExpiringConnections, verifyCoachApiKey } from '@/lib/garmin/connect';

/**
 * Coach asks for fresh Garmin tokens (Bearer GARMIN_COACH_API_KEY). Body, optional:
 * `{ userId?: string, force?: boolean }`. Without force, only links with 10 minutes or less left are refreshed.
 */
export const dynamic = 'force-dynamic';

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: NextRequest) {
  const auth = verifyCoachApiKey(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const cfg = garminConfig();
  if (!cfg) return json({ error: 'Garmin Connect is not configured' }, 503);
  const text = await req.text();
  let body: unknown = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'Invalid JSON payload' }, 400);
    }
  }
  if (!isJsonObject(body)) return json({ error: 'Invalid JSON payload' }, 400);
  const { userId, force } = body as { userId?: unknown; force?: unknown };
  const result = await refreshAllExpiringConnections(cfg, {
    userId: typeof userId === 'string' && userId.trim() ? userId.trim() : undefined,
    force: force === true,
  });
  return json({ ok: true, ...result });
}
