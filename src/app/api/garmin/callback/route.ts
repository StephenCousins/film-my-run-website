import { NextRequest } from 'next/server';
import { APP_RETURN, exchangeCode, garminConfig, garminUserId, linkGarmin, pkceVerifier, readState } from '@/lib/garmin/oauth';

// Garmin sends the runner here after they approve (or decline) in the app's browser sheet.
export const dynamic = 'force-dynamic';

// A custom-scheme Location, never built from req.url (Railway's proxy makes that localhost).
const back = (result: 'connected' | 'denied' | 'error') =>
  new Response(null, { status: 302, headers: { Location: `${APP_RETURN}?result=${result}`, 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const cfg = garminConfig();
  const state = q.get('state') ?? '';
  const userId = cfg ? readState(state, cfg.clientSecret) : null;
  if (!cfg || userId === null) return back('error');
  const code = q.get('code');
  if (!code) return back(q.get('error') ? 'denied' : 'error');
  try {
    const tokens = await exchangeCode(cfg, code, pkceVerifier(state, cfg.clientSecret));
    await linkGarmin(userId, await garminUserId(tokens.access_token), tokens);
    return back('connected');
  } catch (e) {
    console.error('Garmin connect failed for member', userId, (e as Error).message);
    return back('error');
  }
}
