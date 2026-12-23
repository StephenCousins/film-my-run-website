import { NextResponse } from 'next/server';
import { garminConfig, startCoachAuth } from '@/lib/garmin/connect';

// Starts the web (Coach) Garmin Connect link: a fresh PKCE state, then off to Garmin's consent page.
// The app's flow starts at POST /api/app/v1/garmin instead. Both come back to /api/garmin/callback.
export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = garminConfig();
  if (!cfg) return NextResponse.json({ error: 'Garmin Connect is not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const url = await startCoachAuth(cfg);
  return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' } });
}
