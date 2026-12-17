import { NextRequest } from 'next/server';
import { handleNewsletterSubscribe } from '@/lib/newsletter/subscribe-handler';

// The website's newsletter forms. Only browsers post here (the app uses /api/app/v1/newsletter),
// so Turnstile is always required once it is switched on (docs/bot-protection.md).
export async function POST(request: NextRequest) {
  return handleNewsletterSubscribe(request, { turnstile: 'always' });
}
