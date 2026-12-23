import { NextRequest } from 'next/server';
import { APP_RETURN, exchangeCode, garminConfig, garminUserId, linkGarmin, pkceVerifier, readState } from '@/lib/garmin/oauth';
import { consumeCoachState, exchangeCoachCode, isCoachState, lookupGarminUserId, lookupPermissions, saveConnection } from '@/lib/garmin/connect';

// Garmin sends the runner here after they approve (or decline). Garmin gives one client id per
// licensee, so two flows share this URL: a `coach_` state is the web link for Coach
// (src/lib/garmin/connect.ts) and gets an HTML page; any other state is the app's, sent back to it.
export const dynamic = 'force-dynamic';

// A custom-scheme Location, never built from req.url (Railway's proxy makes that localhost).
const back = (result: 'connected' | 'denied' | 'error') =>
  new Response(null, { status: 302, headers: { Location: `${APP_RETURN}?result=${result}`, 'Cache-Control': 'no-store' } });

// Fixed strings only: nothing from the query or Garmin's reply is ever written into the page.
const page = (title: string, body: string, status: number) =>
  new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} - Film My Run</title></head>
<body style="margin:0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#fafafa;color:#18181b">
<div style="max-width:480px;margin:80px auto;padding:32px;background:#fff;border-radius:16px;border-top:4px solid #f88c00">
<h1 style="margin:0 0 12px;font-size:24px">${title}</h1><p style="margin:0 0 20px;color:#52525b">${body}</p>
<a href="https://filmmyrun.com/garmin/privacy" style="color:#f88c00">How Film My Run uses Garmin data</a></div></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );

async function coachCallback(q: URLSearchParams, state: string) {
  const cfg = garminConfig();
  if (!cfg) return page('Garmin Connect is not set up', 'Garmin Connect is not configured on Film My Run yet.', 503);
  if (q.get('error')) {
    await consumeCoachState(state).catch(() => null);
    return page('Garmin Connect authorization was cancelled', 'Nothing was linked. You can close this page, or start again whenever you like.', 400);
  }
  const verifier = await consumeCoachState(state);
  if (!verifier) return page('Link expired', 'This Garmin Connect link has expired or was already used. Please start again.', 400);
  const code = q.get('code');
  if (!code) return page('Garmin Connect could not be linked', 'Garmin did not send an authorization code. Please start again.', 400);
  try {
    const tokens = await exchangeCoachCode(cfg, code, verifier);
    const garminId = await lookupGarminUserId(tokens.access_token);
    await saveConnection(garminId, tokens, await lookupPermissions(tokens.access_token));
    return page('Garmin Connect linked successfully', 'Your Garmin data will now sync to Film My Run for personal coaching. You can disconnect at any time in Garmin Connect.', 200);
  } catch (e) {
    console.error('Garmin Coach connect failed', (e as Error).message);
    return page('Garmin Connect could not be linked', 'Something went wrong talking to Garmin. Please try again in a few minutes.', 502);
  }
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const state = q.get('state') ?? '';
  if (isCoachState(state)) return coachCallback(q, state);
  const cfg = garminConfig();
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
