/**
 * A fixed-window, in-memory limiter: the same shape as the app API's and /api/track's. It resets on
 * deploy and is per instance, so it slows a runaway client from one address; it does nothing against
 * a bot that changes IP every request (Tor). Turnstile and double opt-in are the real defences.
 */
export function createRateLimiter(limit: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Counts one hit. Returns the seconds until the window resets when over the limit, else null. */
    hit(key: string, now = Date.now()): number | null {
      if (buckets.size > 10_000) for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
      const entry = buckets.get(key);
      if (!entry || now >= entry.resetAt) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return null;
      }
      entry.count += 1;
      return entry.count > limit ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) : null;
    },
    reset() {
      buckets.clear();
    },
  };
}
