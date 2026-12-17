/**
 * The visitor's IP, for rate limits and Turnstile's `remoteip` hint.
 *
 * The site sits behind Cloudflare, which sets CF-Connecting-IP to the address that connected to it
 * (and overwrites any value the client sent). Fallbacks, for a request that did not come through
 * Cloudflare (local dev, a direct hit on the origin): the first X-Forwarded-For entry, then X-Real-IP.
 * Both fallbacks can be set by the caller, so treat the result as a rate-limit key, never as proof.
 *
 * Note: the app API limiter (`src/lib/app-api/rate-limit.ts`) has its own `clientIp`, written for
 * Railway's edge (X-Real-IP, then the LAST X-Forwarded-For entry). It is left alone here.
 */
export function clientIp(request: Pick<Request, 'headers'>): string {
  const h = request.headers;
  return (
    h.get('cf-connecting-ip')?.trim() ||
    h.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    h.get('x-real-ip')?.trim() ||
    'unknown'
  );
}
