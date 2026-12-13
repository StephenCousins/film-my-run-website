import { describe, it, expect } from 'vitest';
import { dueEditions } from './due';
import type { MustCoverEvent } from '../must-cover';

const ev = (name: string, topic: string, start: string, end: string, status = 'confirmed'): MustCoverEvent =>
  ({ name, aliases: [name], topic, editions: [{ start, end, status }] }) as MustCoverEvent;
const at = (d: string) => new Date(`${d}T09:00:00Z`);

describe('dueEditions', () => {
  it('previews Winter Downs 100 two days out, not the 200 that started today', () => {
    const due = dueEditions(at('2026-12-09'), []);
    expect(due.some((d) => d.event.name === 'Winter Downs 100' && d.kind === 'preview')).toBe(true);
    expect(due.some((d) => d.event.name === 'Winter Downs 200' && d.kind === 'preview')).toBe(false);
  });
  it('skips a tagged edition', () => {
    const due = dueEditions(at('2026-12-09'), [{ event: 'Winter Downs 100', edition: '2026-12-11', kind: 'preview' }]);
    expect(due.some((d) => d.event.name === 'Winter Downs 100' && d.kind === 'preview')).toBe(false);
  });
  it('roundup runs 1 to 5 days after the end', () => {
    const e = [ev('X', 'trail_ultra', '2026-12-04', '2026-12-06')];
    for (const [d, n] of [['2026-12-06', 0], ['2026-12-07', 1], ['2026-12-11', 1], ['2026-12-12', 0]] as const)
      expect(dueEditions(at(d), [], e).filter((x) => x.kind === 'roundup')).toHaveLength(n);
  });
  it('window edition: never a preview, roundup to 14 days not 15', () => {
    const e = [ev('W', 'trail_ultra', '2026-12-20', '2026-12-26', 'window')];
    expect(dueEditions(at('2026-12-19'), [], e)).toHaveLength(0);
    expect(dueEditions(at('2027-01-09'), [], e)).toHaveLength(1);
    expect(dueEditions(at('2027-01-10'), [], e)).toHaveLength(0);
  });
  it('ignores road events', () => {
    const e = [ev('R', 'road', '2026-12-11', '2026-12-11'), ev('R2', 'road', '2026-12-01', '2026-12-02')];
    expect(dueEditions(at('2026-12-09'), [], e)).toHaveLength(0);
    expect(dueEditions(at('2026-12-04'), [], e)).toHaveLength(0);
  });
  it('launch: skips a preview whose window opened before launch, keeps roundups', () => {
    const e = [ev('Late', 'trail_ultra', '2026-12-10', '2026-12-11'), ev('Done', 'trail_ultra', '2026-12-01', '2026-12-08')];
    const due = dueEditions(at('2026-12-09'), [], e);
    expect(due.map((d) => `${d.event.name}:${d.kind}`)).toEqual(['Done:roundup']);
  });
  it('uses London calendar days (BST: 23:30Z is already tomorrow)', () => {
    const e = [ev('S', 'trail_ultra', '2027-07-04', '2027-07-05')];
    expect(dueEditions(new Date('2027-07-01T23:30:00Z'), [], e)).toHaveLength(1);
    expect(dueEditions(new Date('2027-07-01T22:30:00Z'), [], e)).toHaveLength(0);
  });
});

describe('covered editions', () => {
  it('skips a kind another race\'s story already covers', () => {
    const ev = { name: 'X 100', aliases: [], topic: 'trail_ultra', editions: [{ start: '2026-12-11', end: '2026-12-13', status: 'confirmed', covered: { roundup: 'story 186' } }] } as never;
    expect(dueEditions(new Date('2026-12-14T08:00:00Z'), [], [ev])).toEqual([]);
    const open = { ...(ev as object), editions: [{ start: '2026-12-11', end: '2026-12-13', status: 'confirmed' }] } as never;
    expect(dueEditions(new Date('2026-12-14T08:00:00Z'), [], [open]).map((d) => d.kind)).toEqual(['roundup']);
  });
});
