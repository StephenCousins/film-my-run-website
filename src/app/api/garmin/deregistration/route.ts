import { NextRequest, NextResponse } from 'next/server';
import { handleDeregistrations, isJsonObject } from '@/lib/garmin/connect';

// Garmin's Deregistration push, if set to its own URL: `{ deregistrations: [{ userId }] }`.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body: unknown = await req.json().catch(() => undefined);
  if (!isJsonObject(body)) return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  return NextResponse.json({ ok: true, deregistered: await handleDeregistrations(body) });
}
