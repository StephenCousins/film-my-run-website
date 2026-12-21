// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { denyWindowStorage, restoreWindowStorage } from '@/lib/storage-denied';
import { resetSessionIdForTests } from '@/lib/track';
import Analytics from './Analytics';

vi.mock('next/navigation', () => ({
  usePathname: () => '/news/evans-mayaka-and-fanny-oropeza-win-monterrey-marathon-before-heat-halt',
}));

const originalSessionStorage = Object.getOwnPropertyDescriptor(window, 'sessionStorage');

describe('Analytics when sessionStorage is blocked', () => {
  beforeEach(() => {
    resetSessionIdForTests();
    sessionStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ pageViewId: 1 }), { status: 200 })),
    );
  });

  afterEach(() => {
    cleanup();
    restoreWindowStorage('sessionStorage', originalSessionStorage);
    resetSessionIdForTests();
    vi.unstubAllGlobals();
  });

  it('still records a page view with an in-memory session id', async () => {
    denyWindowStorage('sessionStorage');
    expect(() => render(<Analytics />)).not.toThrow();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });

    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const body = JSON.parse(init.body as string);
    expect(body.path).toBe('/news/evans-mayaka-and-fanny-oropeza-win-monterrey-marathon-before-heat-halt');
    expect(body.sessionId).toBeTruthy();
  });
});
