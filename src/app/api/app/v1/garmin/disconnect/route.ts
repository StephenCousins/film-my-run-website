import { NextResponse } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { memberFromBearer } from '@/lib/members/handlers';
import { liveMemberDeps } from '@/lib/members/store';
import { disconnectGarmin } from '@/lib/garmin/oauth';

// POST, like auth/signout: the app's client sends only GET and POST.
export const dynamic = 'force-dynamic';

export const POST = withAppApi(async (req) => {
  const m = await memberFromBearer(req, liveMemberDeps);
  if (!m) return NextResponse.json({ ok: false, error: 'signed_out' }, { status: 401 });
  await disconnectGarmin(m.id);
  return NextResponse.json({ ok: true });
}, { limit: 10 });
