import { NextRequest, NextResponse } from 'next/server';
import { pushedActivities, storeActivities } from '@/lib/garmin/oauth';
import { handleDeregistrations, handlePermissionChanges, isJsonObject, pushedSummaries, storeSummaries } from '@/lib/garmin/connect';

/**
 * Garmin's push URL for every Health and Activity summary (Push, not Ping),
 * plus Deregistration and User Permissions Change. Summaries are kept whole in
 * `garmin_push_events` for Coach; runs and walks also go to the app's
 * `garmin_activities` for linked members, exactly as /api/garmin/webhook does.
 *
 * Unsigned, like the webhook: see the note there.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body: unknown = await req.json().catch(() => undefined);
  if (!isJsonObject(body)) return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  const deregistered = await handleDeregistrations(body);
  const permissionsUpdated = await handlePermissionChanges(body);
  const stored = await storeSummaries(pushedSummaries(body));
  await storeActivities(pushedActivities(body)).catch((e) => console.warn('Garmin app activities not stored', (e as Error).message));
  // Garmin retries anything but a quick 200.
  return NextResponse.json({ ok: true, stored, deregistered, permissionsUpdated });
}
