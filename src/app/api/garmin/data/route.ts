import { NextRequest, NextResponse } from 'next/server';
import { listConnections, listEvents, parseLimit, parseSince, verifyCoachApiKey } from '@/lib/garmin/connect';

/**
 * Coach's private read of Garmin data (Bearer GARMIN_COACH_API_KEY).
 * ?type=dailies,sleeps  ?since=<ISO or Unix time>  ?userId=<Garmin id>  ?limit=1..200 (50)
 * Connections never include tokens: they are not even selected.
 */
export const dynamic = 'force-dynamic';

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
  const auth = verifyCoachApiKey(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const q = req.nextUrl.searchParams;
  const types = (q.get('type') ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const sinceRaw = q.get('since');
  const since = sinceRaw ? parseSince(sinceRaw) : undefined;
  if (since === null) return json({ error: 'Invalid since date' }, 400);
  const userId = q.get('userId')?.trim() || undefined;
  const [connections, events] = await Promise.all([
    listConnections(userId),
    listEvents({ types, since, userId, limit: parseLimit(q.get('limit')) }),
  ]);
  return json({ connections, events });
}
