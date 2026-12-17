import { NextRequest } from 'next/server';
import { withAppApi } from '@/lib/app-api/rate-limit';
import { handleNewsletterSubscribe } from '@/lib/newsletter/subscribe-handler';

// Versioned alias for the app's newsletter pop-up (docs/app-api.md): the same handler as
// /api/newsletter/subscribe, double opt-in included. Turnstile only for browser callers: the app can't
// show the widget (src/lib/bot-protection/guard.ts says how the two are told apart).
export const dynamic = 'force-dynamic';
export const POST = withAppApi((req: NextRequest) => handleNewsletterSubscribe(req, { turnstile: 'browser-only' }), { limit: 10 });
