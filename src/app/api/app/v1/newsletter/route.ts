import { withAppApi } from '@/lib/app-api/rate-limit';
import { POST as subscribe } from '@/app/api/newsletter/subscribe/route';

// Versioned alias for the app's newsletter pop-up (docs/app-api.md).
export const dynamic = 'force-dynamic';
export const POST = withAppApi(subscribe, { limit: 10 });
