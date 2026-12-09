import { describe, it, expect } from 'vitest';
import { arrivals, runCenturionPush, type Arrival, type CenturionPushDeps, type LiveFile } from './centurion-push';

const file = (splits: Record<string, (number | null)[]>): LiveFile => ({
  code: 'WD200',
  checkpoints: [{ name: 'Reigate Hill', mile: 7.3 }, { name: 'Merstham', mile: 9.8 }, { name: 'Finish', mile: 200 }],
  runners: Object.entries(splits).map(([n, s], i) => [String(i + 1), n, null, null, null, null, s, 'running']),
});

function deps(f: LiveFile, seen: Set<string>, followed: string[]) {
  const sent: { token: string; body: string }[] = [];
  const d: CenturionPushDeps = {
    races: async () => ['WD200-2026'],
    file: async () => f,
    claim: async (_r, a: Arrival[]) => {
      const seeded = seen.size > 0;
      const fresh = a.filter((x) => !seen.has(`${x.runner}|${x.checkpoint}`));
      fresh.forEach((x) => seen.add(`${x.runner}|${x.checkpoint}`));
      return { fresh, seeded };
    },
    devices: async () => [{ token: 'a'.repeat(64), environment: 'production', followed }],
    send: async (dv, p) => { sent.push({ token: dv.token, body: (p as { aps: { alert: { body: string } } }).aps.alert.body }); return { status: 200 }; },
    markDead: async () => {},
  };
  return { d, sent };
}

describe('centurion push', () => {
  it('words arrivals with the place at that checkpoint', () => {
    const a = arrivals(file({ Ann: [3600, 4800, null], Bob: [3000, null, null] }));
    expect(a.find((x) => x.name === 'Ann' && x.checkpoint === 0)?.text).toBe('Ann reached Reigate Hill, mile 7.3, in 2nd.');
    expect(a).toHaveLength(3);
  });

  it('only records on the first read, then pushes new times to followers only', async () => {
    const seen = new Set<string>();
    const first = deps(file({ Ann: [3600, null, null], Bob: [3000, null, null] }), seen, ['Ann']);
    expect(await runCenturionPush(first.d)).toEqual({ sent: 0, failures: 0 });
    const next = deps(file({ Ann: [3600, 4800, null], Bob: [3000, 4000, null] }), seen, ['Ann']);
    await runCenturionPush(next.d);
    expect(next.sent.map((s) => s.body)).toEqual(['Ann reached Merstham, mile 9.8, in 2nd.']);
    const again = deps(file({ Ann: [3600, 4800, null], Bob: [3000, 4000, null] }), seen, ['Ann']);
    await runCenturionPush(again.d);
    expect(again.sent).toEqual([]);
  });
});
