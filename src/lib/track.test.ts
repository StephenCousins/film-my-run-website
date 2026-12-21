// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { denyWindowStorage, restoreWindowStorage } from './storage-denied';
import { getSessionId, resetSessionIdForTests, track } from './track';

const originalSessionStorage = Object.getOwnPropertyDescriptor(window, 'sessionStorage');

describe('track / getSessionId when sessionStorage is blocked', () => {
  beforeEach(() => {
    resetSessionIdForTests();
    sessionStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    Object.defineProperty(navigator, 'sendBeacon', {
      configurable: true,
      value: vi.fn(() => true),
    });
  });

  afterEach(() => {
    restoreWindowStorage('sessionStorage', originalSessionStorage);
    resetSessionIdForTests();
    vi.unstubAllGlobals();
  });

  it('returns a stored session id when storage works', () => {
    sessionStorage.setItem('fmr_sid', 'existing-sid');
    expect(getSessionId()).toBe('existing-sid');
  });

  it('creates and stores a session id when none exists', () => {
    const id = getSessionId();
    expect(id).toBeTruthy();
    expect(sessionStorage.getItem('fmr_sid')).toBe(id);
  });

  it('does not throw when reading sessionStorage raises SecurityError', () => {
    denyWindowStorage('sessionStorage');
    expect(() => getSessionId()).not.toThrow();
    expect(getSessionId()).toBeTruthy();
  });

  it('reuses the same in-memory session id for the page lifetime', () => {
    denyWindowStorage('sessionStorage');
    const first = getSessionId();
    const second = getSessionId();
    expect(first).toBe(second);
  });

  it('track() does not throw when sessionStorage is denied', () => {
    denyWindowStorage('sessionStorage');
    expect(() => track('outbound', 'youtube.com', 'https://youtube.com/watch')).not.toThrow();
  });
});
