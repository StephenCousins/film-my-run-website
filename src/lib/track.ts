// Records a site event (/api/track/event, table site_events) for /admin/stats. Fire and forget: tracking never
// breaks the page. `label` is what the stats group by (the tool, the host), `detail` the specifics.

const SID_KEY = 'fmr_sid';
let memorySessionId: string | null = null;

function newSessionId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Session id for analytics. Storage can throw (blocked cookies, sandboxed iframe); then we keep one id in memory. */
export function getSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const existing = sessionStorage.getItem(SID_KEY);
    if (existing) return existing;
    const id = memorySessionId ?? newSessionId();
    memorySessionId = id;
    sessionStorage.setItem(SID_KEY, id);
    return id;
  } catch {
    if (!memorySessionId) memorySessionId = newSessionId();
    return memorySessionId;
  }
}

/** Test-only: drop the in-memory fallback so cases don't leak into each other. */
export function resetSessionIdForTests() {
  memorySessionId = null;
}

export function track(name: 'tool' | 'outbound', label: string, detail?: string) {
  if (typeof window === 'undefined' || /bot|crawler|spider/i.test(navigator.userAgent)) return;
  const body = JSON.stringify({ name, label, detail, path: location.pathname, sessionId: getSessionId() });
  if (navigator.sendBeacon?.('/api/track/event', new Blob([body], { type: 'application/json' }))) return;
  fetch('/api/track/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
