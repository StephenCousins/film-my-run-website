import { NextRequest, NextResponse } from 'next/server';
import { handlePermissionChanges, isJsonObject } from '@/lib/garmin/connect';

// Garmin's User Permissions Change push, if set to its own URL: `{ userPermissionsChange: [{ userId, permissions }] }`.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body: unknown = await req.json().catch(() => undefined);
  if (!isJsonObject(body)) return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  return NextResponse.json({ ok: true, updated: await handlePermissionChanges(body) });
}
