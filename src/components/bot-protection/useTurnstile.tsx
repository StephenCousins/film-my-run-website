'use client';
/**
 * Cloudflare Turnstile in the browser (docs/bot-protection.md). Renders nothing, and getToken()
 * resolves null at once, when NEXT_PUBLIC_TURNSTILE_SITE_KEY was not set at build time.
 *
 *   const ts = useTurnstile('newsletter', { lazy: true });
 *   <input onFocus={ts.start} />  {ts.widget}
 *   const token = await ts.getToken();   // waits for the widget, up to 15 s
 *   ...post...; ts.reset();              // tokens are single use: always reset after a submit
 *
 * `lazy`: the Cloudflare script loads only once start() (or getToken()) is called, so the footer
 * form doesn't load it on every page view. The widget is 'interaction-only': most people never see it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type RenderOptions = {
  sitekey: string;
  action?: string;
  appearance?: 'always' | 'execute' | 'interaction-only';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
};
type TurnstileApi = {
  render: (el: HTMLElement, opts: RenderOptions) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SCRIPT_URL;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error('Turnstile script failed to load'));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export const turnstileEnabled = !!SITE_KEY;

export function useTurnstile(action: string, { lazy = false }: { lazy?: boolean } = {}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const waiters = useRef<((t: string) => void)[]>([]);
  const [active, setActive] = useState(!lazy);

  const deliver = useCallback((t: string | null) => {
    tokenRef.current = t;
    if (t) waiters.current.splice(0).forEach((w) => w(t));
  }, []);

  useEffect(() => {
    if (!SITE_KEY || !active) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !container.current || !window.turnstile || widgetId.current) return;
        widgetId.current = window.turnstile.render(container.current, {
          sitekey: SITE_KEY,
          action,
          appearance: 'interaction-only',
          callback: (t) => deliver(t),
          // A token lasts 300 s: fetch a fresh one rather than send a stale one.
          'expired-callback': () => {
            deliver(null);
            if (widgetId.current) window.turnstile?.reset(widgetId.current);
          },
          'error-callback': () => deliver(null),
        });
      })
      .catch((e) => console.warn((e as Error).message));
    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
      tokenRef.current = null;
    };
  }, [active, action, deliver]);

  const start = useCallback(() => setActive(true), []);

  /** After every submit, success or not: a token can only be used once. */
  const reset = useCallback(() => {
    tokenRef.current = null;
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, []);

  /** The current token, waiting for the widget if needed. null when Turnstile is off or it timed out. */
  const getToken = useCallback((timeoutMs = 15_000): Promise<string | null> => {
    if (!SITE_KEY) return Promise.resolve(null);
    setActive(true);
    if (tokenRef.current) return Promise.resolve(tokenRef.current);
    return new Promise((resolve) => {
      const w = (t: string) => {
        clearTimeout(timer);
        resolve(t);
      };
      const timer = setTimeout(() => {
        waiters.current = waiters.current.filter((x) => x !== w);
        resolve(null);
      }, timeoutMs);
      waiters.current.push(w);
    });
  }, []);

  const widget = SITE_KEY ? <div ref={container} className="cf-turnstile-slot mt-3 empty:hidden" /> : null;
  return { enabled: !!SITE_KEY, widget, start, reset, getToken };
}

export const TURNSTILE_WAIT_MESSAGE = "We're still checking you're not a bot. Please wait a moment and try again.";
