import { NextResponse } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { currentPromo } from '@/lib/app-api/promos';

// The app's pop-up. Content lives in content/app/promos.json.
export const dynamic = 'force-dynamic';
export const GET = withAppApi(async () => NextResponse.json({ promo: currentPromo() }), {
  limit: 60,
  cacheControl: 'public, max-age=900',
});
