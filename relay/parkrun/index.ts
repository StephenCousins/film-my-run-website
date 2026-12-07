// parkrun relay: a tiny always-on service that fetches ONE parkrun URL shape
// on behalf of the Film My Run website. parkrun refuses the website's own
// server address, so the site asks this relay (hosted on Railway) instead.
//
// It is NOT an open proxy: it only ever requests
//   https://www.parkrun.org.uk/parkrunner/<digits>/all/
// and every call needs the shared secret in the x-relay-token header.
//
// Deployed as a Railway Function (Bun). Env: RELAY_SECRET (required), PORT.

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9",
};

// Be polite to parkrun (their robots.txt asks for a 10s crawl delay): requests
// are queued and spaced at least 10 seconds apart. If more than MAX_QUEUE are
// already waiting we answer 429 so callers can fall back to stored data.
const MIN_GAP_MS = 10_000;
const MAX_QUEUE = 3;
let nextSlotAt = 0;
let queued = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...extra },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Bun.serve({
  port: Number(Bun.env.PORT || 3000),
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/health") return json({ ok: true });

    const secret = Bun.env.RELAY_SECRET || "";
    const token = request.headers.get("x-relay-token") || "";
    if (!secret || !timingSafeEqual(token, secret)) {
      return json({ ok: false, error: "unauthorized" }, 401);
    }

    const id = url.searchParams.get("id") || "";
    if (!/^\d{1,10}$/.test(id)) {
      return json({ ok: false, error: "invalid id" }, 400);
    }

    if (queued >= MAX_QUEUE) {
      return json({ ok: false, error: "busy" }, 429, { "retry-after": "30" });
    }
    const slot = Math.max(Date.now(), nextSlotAt);
    nextSlotAt = slot + MIN_GAP_MS;
    queued++;
    try {
      await sleep(slot - Date.now());
    } finally {
      queued--;
    }

    try {
      const resp = await fetch(`https://www.parkrun.org.uk/parkrunner/${id}/all/`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(20_000),
      });
      const body = await resp.text();
      // Pass parkrun's own status and body straight back so the website can
      // tell a real page from a block page.
      return new Response(body, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-parkrun-status": String(resp.status),
        },
      });
    } catch (err) {
      return json({ ok: false, error: "upstream fetch failed" }, 502);
    }
  },
});

console.log("parkrun relay listening");
