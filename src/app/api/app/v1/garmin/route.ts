import { NextRequest, NextResponse } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { memberFromBearer } from '@/lib/members/handlers';
import { liveMemberDeps } from '@/lib/members/store';
import { authorizeUrl, disconnectGarmin, garminConfig, garminLink } from '@/lib/garmin/oauth';

// The app's Garmin connection: GET status, POST to get the connect link, DELETE to disconnect.
export const dynamic = 'force-dynamic';

const json = (body: object, status = 200) => NextResponse.json(body, { status });

async function member(req: NextRequest) {
  return memberFromBearer(req, liveMemberDeps);
}

export const GET = withAppApi(async (req) => {
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'signed_out' }, 401);
  const link = await garminLink(m.id);
  return json({ ok: true, available: !!garminConfig(), connected: !!link });
});

export const POST = withAppApi(async (req) => {
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'signed_out' }, 401);
  const cfg = garminConfig();
  if (!cfg) return json({ ok: false, error: 'garmin_unavailable' }, 503);
  return json({ ok: true, url: authorizeUrl(cfg, m.id) });
}, { limit: 10 });

export const DELETE = withAppApi(async (req) => {
  const m = await member(req);
  if (!m) return json({ ok: false, error: 'signed_out' }, 401);
  await disconnectGarmin(m.id);
  return json({ ok: true });
}, { limit: 10 });
