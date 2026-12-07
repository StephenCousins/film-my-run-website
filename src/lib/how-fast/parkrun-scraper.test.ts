import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  // SCRAPER_API_KEY is read when the module loads; keep the direct path a plain parkrun fetch.
  delete process.env.SCRAPER_API_KEY;
  return {
    findFirst: vi.fn(async () => null),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 1, ...data })),
    update: vi.fn(async () => ({})),
  };
});

vi.mock('@/lib/db', () => ({
  prisma: { scraper_alerts: { findFirst: h.findFirst, create: h.create, update: h.update } },
}));

import {
  detectParkrunBlock,
  fetchParkrunPage,
  parseAthletePage,
  PARKRUN_BLOCKED_MESSAGE,
} from './parkrun-scraper';
import { checkParkrunStructure } from './structure-monitor';

const FIXTURE = readFileSync(join(__dirname, '__fixtures__', 'athlete-1388.html'), 'utf8');
const RELAY_URL = 'https://relay.example.test/';
const SECRET = 'test-secret-do-not-leak';
const WEB_SERVICES_ERROR = '<html><body><h1>parkrun Web Services Error 42.</h1></body></html>';

const fetchMock = vi.fn();

function relayResponse(status: number, body = '', parkrunStatus?: number) {
  const headers = new Headers();
  if (parkrunStatus !== undefined) headers.set('x-parkrun-status', String(parkrunStatus));
  return new Response(body, { status, headers });
}

async function errorFrom(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('expected a rejection');
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  h.findFirst.mockClear();
  h.create.mockClear();
  h.update.mockClear();
  delete process.env.PARKRUN_RELAY_URL;
  delete process.env.PARKRUN_RELAY_SECRET;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.PARKRUN_RELAY_URL;
  delete process.env.PARKRUN_RELAY_SECRET;
});

describe('fetchParkrunPage, direct path', () => {
  it('fetches parkrun directly when the relay env vars are unset', async () => {
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    await expect(fetchParkrunPage('1388')).resolves.toBe(FIXTURE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://www.parkrun.org.uk/parkrunner/1388/all/');
    expect(init.headers['x-relay-token']).toBeUndefined();
    expect(init.headers['User-Agent']).toMatch(/Mozilla/);
  });

  it('stays direct when only one relay env var is set', async () => {
    process.env.PARKRUN_RELAY_URL = RELAY_URL;
    fetchMock.mockResolvedValue(new Response(FIXTURE, { status: 200 }));
    await fetchParkrunPage('1388');
    expect(fetchMock.mock.calls[0][0]).toBe('https://www.parkrun.org.uk/parkrunner/1388/all/');
  });

  it('keeps the existing 403 / 404 messages', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(fetchParkrunPage('1388')).rejects.toThrow('Access denied by parkrun');
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(fetchParkrunPage('1388')).rejects.toThrow('Athlete ID 1388 not found.');
  });

  it('reports a block page instead of passing it to the parser', async () => {
    fetchMock.mockResolvedValue(new Response(WEB_SERVICES_ERROR, { status: 200 }));
    await expect(fetchParkrunPage('1388')).rejects.toThrow(PARKRUN_BLOCKED_MESSAGE);
  });
});

describe('fetchParkrunPage, relay path', () => {
  beforeEach(() => {
    process.env.PARKRUN_RELAY_URL = RELAY_URL;
    process.env.PARKRUN_RELAY_SECRET = SECRET;
  });

  it('sends the token to the relay URL (trailing slash trimmed) and returns the body', async () => {
    fetchMock.mockResolvedValue(relayResponse(200, FIXTURE, 200));
    await expect(fetchParkrunPage('1388')).resolves.toBe(FIXTURE);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://relay.example.test/?id=1388');
    expect(init.headers['x-relay-token']).toBe(SECRET);
  });

  it.each([
    [200, 450, PARKRUN_BLOCKED_MESSAGE],
    [200, 403, 'Access denied by parkrun'],
    [200, 404, 'Athlete ID 1388 not found.'],
    [429, undefined, 'busy, please try again shortly'],
    [401, undefined, 'parkrun relay failed'],
    [502, undefined, 'parkrun relay failed'],
  ])('relay %i with parkrun status %s gives a clear error', async (status, parkrunStatus, message) => {
    fetchMock.mockResolvedValue(relayResponse(status, 'whatever', parkrunStatus));
    const err = await errorFrom(fetchParkrunPage('1388'));
    expect(err.message).toContain(message);
    expect(err.message).not.toContain(SECRET);
    expect(err.message).not.toContain('relay.example.test');
  });

  it('does not leak the secret or URL when the relay cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed ${RELAY_URL} ${SECRET}`));
    const err = await errorFrom(fetchParkrunPage('1388'));
    expect(err.message).toContain('parkrun relay');
    expect(err.message).not.toContain(SECRET);
    expect(err.message).not.toContain('relay.example.test');
  });

  it('reports a Web Services Error body as a block', async () => {
    fetchMock.mockResolvedValue(relayResponse(200, WEB_SERVICES_ERROR, 200));
    await expect(fetchParkrunPage('1388')).rejects.toThrow(PARKRUN_BLOCKED_MESSAGE);
  });
});

describe('detectParkrunBlock', () => {
  it('flags status 450, Web Services Error pages and short non-athlete pages', () => {
    expect(detectParkrunBlock(450, FIXTURE)).toBe(true);
    expect(detectParkrunBlock(200, 'parkrun Web Services Error 42.')).toBe(true);
    expect(detectParkrunBlock(200, '<html><body><p>Checking your browser…</p></body></html>')).toBe(true);
  });

  it('passes a real athlete page', () => {
    expect(detectParkrunBlock(200, FIXTURE)).toBe(false);
  });

  it('passes an athlete page whose table has gone, so the parser reports the structure change', () => {
    const noTables = FIXTURE.replace(/<table[\s\S]*?<\/table>/g, '');
    expect(detectParkrunBlock(200, noTables)).toBe(false);
    expect(parseAthletePage(noTables).error).toMatch(/page structure may have changed/);
  });
});

describe('parseAthletePage on the real page', () => {
  it('parses the single Bushy Park result for athlete 1388', () => {
    const { results, error } = parseAthletePage(FIXTURE);
    expect(error).toBeUndefined();
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      event: 'Bushy Park',
      runDate: '07/10/2006',
      runNumber: '108',
      position: '206',
      time: '23:13',
      time_seconds: 23 * 60 + 13,
    });
  });
});

describe('checkParkrunStructure', () => {
  it('raises no alert for the real page', async () => {
    checkParkrunStructure(cheerio.load(FIXTURE), FIXTURE);
    await flush();
    expect(h.findFirst).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  it('alerts when the results table is missing', async () => {
    const noTables = FIXTURE.replace(/<table[\s\S]*?<\/table>/g, '');
    checkParkrunStructure(cheerio.load(noTables), noTables);
    await vi.waitFor(() => expect(h.create).toHaveBeenCalled());
    expect(h.create.mock.calls.map(([arg]) => arg.data.alert_type)).toContain('missing_table');
  });
});
