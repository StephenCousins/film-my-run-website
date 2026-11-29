import { NextResponse } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { memberFromBearer } from '@/lib/members/handlers';
import { liveMemberDeps } from '@/lib/members/store';
import { garminAccessToken, garminConfig } from '@/lib/garmin/oauth';
import { sendWorkout, workoutInput } from '@/lib/garmin/workouts';

// POST a planned session → it is on the runner's Garmin calendar for its date, and on the watch after a sync.
export const dynamic = 'force-dynamic';

const json = (body: object, status = 200) => NextResponse.json(body, { status });

export const POST = withAppApi(async (req) => {
  const m = await memberFromBearer(req, liveMemberDeps);
  if (!m) return json({ ok: false, error: 'signed_out' }, 401);
  const cfg = garminConfig();
  if (!cfg) return json({ ok: false, error: 'garmin_unavailable' }, 503);
  const parsed = workoutInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: 'bad_workout' }, 400);
  const token = await garminAccessToken(m.id, cfg);
  if (!token) return json({ ok: false, error: 'garmin_not_connected' }, 409);
  try {
    return json({ ok: true, workoutId: await sendWorkout(token, parsed.data) });
  } catch (e) {
    console.error('Garmin workout send failed for member', m.id, (e as Error).message);
    return json({ ok: false, error: 'garmin_failed' }, 502);
  }
}, { limit: 20 });
