import { describe, expect, it, vi } from 'vitest';
import { sameEventAs } from './same-event';
import { GROUP_MODEL } from './models';
import type { Bundle, Candidate } from './types';

const item = (title: string): Candidate => ({ articleId: 1, url: 'https://x.test/1', source: 'iRunFar', title, pubDate: new Date(), summary: '', text: null, imageUrl: null, photoCredit: null });
const bundle: Bundle = { key: 'shanghai', headline: 'Cheptegei takes first marathon win in humid Shanghai', items: [item('Tele claims women\'s title in Shanghai')], verdicts: [], alreadyCovered: false };
const titles = ['Joshua Cheptegei wins Shanghai Marathon for first victory over 26.2 mi', 'Backyard ultra record in Derbyshire'];
const reply = (data: unknown) => vi.fn(async () => ({ data, costUsd: 0.001, raw: '' })) as never;

describe('sameEventAs', () => {
  it('returns the matching title, asking the grouper\'s model with the bundle and every title', async () => {
    const call = vi.fn(async () => ({ data: { sameAs: 1 }, costUsd: 0.001, raw: '' }));
    const r = await sameEventAs(bundle, titles, call as never);
    expect(r).toEqual({ match: titles[0], costUsd: 0.001 });
    const opts = (call.mock.calls[0] as unknown as [{ model: string; prompt: string }])[0];
    expect(opts.model).toBe(GROUP_MODEL);
    expect(opts.prompt).toContain(bundle.headline);
    expect(opts.prompt).toContain("Tele claims women's title in Shanghai");
    expect(opts.prompt).toContain(`2. ${titles[1]}`);
  });
  it('a different event (0) is no match', async () => {
    expect((await sameEventAs(bundle, titles, reply({ sameAs: 0 }))).match).toBeNull();
  });
  it('no titles to compare: no call', async () => {
    const call = vi.fn();
    expect(await sameEventAs(bundle, [], call as never)).toEqual({ match: null, costUsd: 0 });
    expect(call).not.toHaveBeenCalled();
  });
  it('fails open when the call throws, or the reply is unreadable or out of range', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const throws = vi.fn(async () => { throw new Error('all routes down'); });
    expect((await sameEventAs(bundle, titles, throws as never)).match).toBeNull();
    expect((await sameEventAs(bundle, titles, reply(null))).match).toBeNull();
    expect((await sameEventAs(bundle, titles, reply({ sameAs: 7 }))).match).toBeNull();
    expect((await sameEventAs(bundle, titles, reply({ sameAs: 1.5 }))).match).toBeNull();
    vi.restoreAllMocks();
  });
});
