import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { withAppApi } from '@/lib/app-api/rate-limit';

// Centurion Race Live (../centurion-app, App/LivePush.swift): during a live race the app registers its APNs token
// and the names it follows, so checkpoint alerts reach a locked phone. No followed names removes the phone.
export const dynamic = 'force-dynamic';

const schema = z.object({
  token: z.string().regex(/^[0-9a-fA-F]{64,200}$/),
  environment: z.enum(['sandbox', 'production']),
  race: z.string().regex(/^[A-Z0-9]{2,12}-20\d\d$/),
  followed: z.array(z.string().min(1).max(80)).max(30),
});

export const POST = withAppApi(
  async (request) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: 'Invalid registration' }, { status: 400 });
    const { token, environment, race, followed } = parsed.data;
    if (followed.length === 0) {
      await prisma.centurion_push.deleteMany({ where: { token } });
    } else {
      await prisma.centurion_push.upsert({
        where: { token },
        create: { token, environment, race, followed },
        update: { environment, race, followed, updated_at: new Date(), invalid_at: null },
      });
    }
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  },
  { limit: 30 }
);
