import { NextResponse } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { memberFromBearer } from '@/lib/members/handlers';
import { liveMemberDeps } from '@/lib/members/store';
import { prisma } from '@/lib/db';

// GET ?from=<ISO>&to=<ISO>: the member's Garmin runs and walks starting in that range, for plan tick-off.
export const dynamic = 'force-dynamic';

export const GET = withAppApi(async (req) => {
  const m = await memberFromBearer(req, liveMemberDeps);
  if (!m) return NextResponse.json({ ok: false, error: 'signed_out' }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const from = new Date(q.get('from') ?? '');
  const to = new Date(q.get('to') ?? '');
  if (isNaN(+from) || isNaN(+to) || to <= from || +to - +from > 90 * 86_400_000) {
    return NextResponse.json({ ok: false, error: 'bad_range' }, { status: 400 });
  }
  const rows = await prisma.garmin_activities.findMany({
    where: { start_at: { gte: from, lt: to }, accounts: { user_id: m.id, provider: 'garmin' } },
    orderBy: { start_at: 'asc' },
  });
  return NextResponse.json({
    ok: true,
    activities: rows.map((r) => ({
      id: `garmin-${r.summary_id}`,
      type: r.activity_type,
      start: r.start_at.toISOString(),
      durationMinutes: r.duration_s / 60,
      distanceKm: r.distance_m == null ? null : r.distance_m / 1000,
    })),
  });
});
