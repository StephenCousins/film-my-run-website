import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { deregisteredIds, permissionChanges, pushedActivities, storeActivities } from '@/lib/garmin/oauth';

/**
 * Garmin's push endpoint for Activities (Push, not Ping), Deregistration and
 * User Permissions Change (set all three to this URL in the Developer Portal). A runner who disconnects in
 * Garmin Connect is deleted here, as the privacy page promises.
 *
 * ponytail: pushes are unsigned, so anyone who knew a Garmin user id could
 * disconnect that runner (no data leaks; they reconnect). Add a secret path
 * segment if Garmin ids ever become guessable.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const gone = deregisteredIds(body);
  if (gone.length) await prisma.accounts.deleteMany({ where: { provider: 'garmin', provider_account_id: { in: gone } } });
  for (const c of permissionChanges(body)) {
    await prisma.accounts.updateMany({ where: { provider: 'garmin', provider_account_id: c.userId }, data: { scope: c.permissions.join(' ') } });
  }
  await storeActivities(pushedActivities(body));
  // Garmin retries anything but a quick 200.
  return NextResponse.json({ ok: true });
}
