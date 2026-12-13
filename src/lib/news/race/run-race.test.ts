import { describe, expect, it, vi } from 'vitest';
import { raceRunLog, rewriteContent, rewriteRoundup, runRace, type RaceDeps, type RewriteDeps } from './run-race';
import { NewsRunError, runNews } from '../run';
import { MUST_COVER, type Edition, type MustCoverEvent } from '../must-cover';
import type { Research } from './research';
import type { RaceKind } from './tags';
import type { Bundle, Candidate, RunLog } from '../types';

const now = new Date('2026-12-09T09:00:00Z');
const wd100 = MUST_COVER.find((e) => e.name === 'Winter Downs 100')!;
const ed = (start: string, end: string, status: Edition['status'] = 'confirmed'): Edition => ({ start, end, status });
const ev = (name: string, editions: Edition[]): MustCoverEvent => ({ name, aliases: [name], topic: 'trail_ultra', editions });
const research = (over: Partial<Research> = {}): Research => ({
  confirmedStart: '2026-12-11', resultsOfficial: true, factSheet: 'Facts.', pages: [{ url: 'https://race.test/entrants', site: 'Race', title: 'Entrants', text: 'x' }],
  photo: null, raceHosts: ['race.test'], ...over,
});
const cand: Candidate = { articleId: 0, url: 'https://race.test/entrants', source: 'Race', title: 'Entrants', pubDate: now, summary: '', text: 'x'.repeat(600), imageUrl: null, photoCredit: null };
const emptyLog = (): RunLog => ({ dryRun: false, itemsSeen: 0, sortedOut: [], borderline: [], ungrouped: [], skipped: [], notPublished: [], published: [], costUsd: 0, claudeCostUsd: 0, stoppedByCeiling: false, profiles: [] });

function setup(over: Partial<RaceDeps> = {}) {
  const calls = { research: 0, runNews: [] as Parameters<typeof runNews>[0][], tag: [] as unknown[][], push: [] as unknown[] };
  let n = 0;
  const deps: Partial<RaceDeps> = {
    due: () => [{ event: wd100, edition: wd100.editions[0], kind: 'preview' }],
    research: async () => { calls.research++; return research(); },
    toCandidates: async () => [cand],
    runNews: async (o) => { calls.runNews.push(o); return { ...emptyLog(), published: [{ slug: `story-${++n}`, title: `Story ${n}` }] }; },
    tag: async (...a) => { calls.tag.push(a); return true; },
    push: async (s) => { calls.push.push(s); },
    raceTags: async () => [],
    ...over,
  };
  return { deps, calls };
}

describe('runRace', () => {
  it('a preview whose start the race site gives as another day publishes nothing', async () => {
    const { deps, calls } = setup({ research: async () => research({ confirmedStart: '2026-12-12' }) });
    const r = await runRace({ now, dryRun: false, deps });
    expect(calls.runNews).toHaveLength(0);
    expect(r.published).toEqual([]);
    expect(r.skipped).toEqual([{ event: 'Winter Downs 100', kind: 'preview', reason: 'date not confirmed (2026-12-12)' }]);
  });

  it('a preview with no date from the race site: fine for a confirmed edition, skipped for an estimated one', async () => {
    const ok = setup({ research: async () => research({ confirmedStart: null }) });
    expect((await runRace({ now, dryRun: false, deps: ok.deps })).published).toHaveLength(1);
    const est = setup({
      due: () => [{ event: ev('E', [ed('2026-12-11', '2026-12-12', 'estimated')]), edition: ed('2026-12-11', '2026-12-12', 'estimated'), kind: 'preview' }],
      research: async () => research({ confirmedStart: null }),
    });
    const r = await runRace({ now, dryRun: false, deps: est.deps });
    expect(est.calls.runNews).toHaveLength(0);
    expect(r.skipped[0].reason).toBe('date not confirmed (unknown)');
  });

  it('a roundup without official results publishes nothing', async () => {
    const e = ev('R', [ed('2026-12-04', '2026-12-06')]);
    const { deps, calls } = setup({ due: () => [{ event: e, edition: e.editions[0], kind: 'roundup' }], research: async () => research({ resultsOfficial: false }) });
    const r = await runRace({ now, dryRun: false, deps });
    expect(calls.runNews).toHaveLength(0);
    expect(r.skipped).toEqual([{ event: 'R', kind: 'roundup', reason: 'no official results yet' }]);
  });

  it('research failed, and no usable sources, are skipped', async () => {
    const a = setup({ research: async () => null });
    expect((await runRace({ now, dryRun: false, deps: a.deps })).skipped[0].reason).toBe('research failed');
    const b = setup({ toCandidates: async () => [] });
    expect((await runRace({ now, dryRun: false, deps: b.deps })).skipped[0].reason).toBe('no usable sources');
    expect(a.calls.runNews.length + b.calls.runNews.length).toBe(0);
  });

  it('a published preview is tagged and pushed once, through runNews with the brief, headline and no gap-filling', async () => {
    const { deps, calls } = setup();
    const r = await runRace({ now, dryRun: false, deps });
    expect(r.published).toEqual([{ slug: 'story-1', event: 'Winter Downs 100', kind: 'preview' }]);
    expect(calls.tag).toEqual([['story-1', 'Winter Downs 100', '2026-12-11', 'preview']]);
    expect(calls.push).toEqual([{ slug: 'story-1', title: 'Story 1' }]);
    const o = calls.runNews[0];
    expect(o.maxStories).toBe(1);
    expect(o.fillGaps).toBe(false);
    const { bundles } = await o.deps!.group!([{ c: cand, v: { type: 'news', confidence: 1, isRunning: true, topic: 'trail_ultra', isUk: false, importance: 7 } }], []);
    expect(bundles[0].headline).toBe('Winter Downs 100 2026 preview');
    expect(bundles[0].note).toMatch(/^A preview: the race has not started\. Name only runners on the entrant list\.\n\nResearch notes:\nFacts\.$/);
    expect(bundles[0].mustCover).toBeUndefined();
  });

  it('the same-event check passed to runNews always says no match', async () => {
    const { deps, calls } = setup();
    await runRace({ now, dryRun: false, deps });
    expect(await calls.runNews[0].deps!.sameEvent!({} as Bundle, ['Winter Downs 100 2026 preview'])).toEqual({ match: null, costUsd: 0 });
  });

  it('a dry run neither tags nor pushes', async () => {
    const { deps, calls } = setup();
    const r = await runRace({ now, dryRun: true, deps });
    expect(calls.runNews[0].dryRun).toBe(true);
    expect(r.published).toHaveLength(1);
    expect(calls.tag).toHaveLength(0);
    expect(calls.push).toHaveLength(0);
  });

  it('at most 3 published stories, at most 5 research calls in a run', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ event: ev(`E${i}`, [ed('2026-12-11', '2026-12-12')]), edition: ed('2026-12-11', '2026-12-12'), kind: 'preview' as RaceKind }));
    const a = setup({ due: () => many });
    const r = await runRace({ now, dryRun: false, deps: a.deps });
    expect(r.published).toHaveLength(3);
    expect(a.calls.research).toBe(3);
    expect(r.skipped.filter((s) => s.reason === 'run cap (3 stories)')).toHaveLength(4);
    const b = setup({ due: () => many, research: async () => { b.calls.research++; return null; } });
    const r2 = await runRace({ now, dryRun: false, deps: b.deps });
    expect(b.calls.research).toBe(5);
    expect(r2.skipped.filter((s) => s.reason === 'research cap (5 calls)')).toHaveLength(2);
  });

  it('the race photo is tried first, then any other source photo (no photo, no story)', async () => {
    const outlet: Candidate = { ...cand, url: 'https://outlet.test/report', source: 'Outlet', imageUrl: 'https://outlet.test/photo.jpg', photoCredit: 'Outlet' };
    const first: Candidate = { ...cand, imageUrl: 'https://race.test/photo.jpg', photoCredit: 'Race' };
    const { deps, calls } = setup({ toCandidates: async () => [first, outlet] });
    await runRace({ now, dryRun: false, deps });
    const fetched: string[] = [];
    const fetch = (async (u: string) => { fetched.push(String(u)); return new Response(null, { status: 404 }); }) as unknown as typeof globalThis.fetch;
    const b = { key: 'k', headline: 'H', items: [first, outlet, { ...outlet, url: 'https://more.test/x', imageUrl: 'https://more.test/p.jpg' }], verdicts: [], alreadyCovered: false } as unknown as Bundle;
    const img = await calls.runNews[0].deps!.image!(b, 'slug', { fetch, upload: async () => 'https://r2.test/slug.webp' });
    expect(fetched).toEqual(['https://race.test/photo.jpg', 'https://outlet.test/photo.jpg', 'https://more.test/p.jpg']);
    expect(img).toBeNull(); // every photo failed: no image, so runNews won't publish
  });

  it('a preview with no page from the race site is skipped (search-fallback pages are not enough); a roundup is not', async () => {
    const outletOnly: Candidate = { ...cand, url: 'https://www.outlet.test/last-year-preview' };
    const p = setup({ toCandidates: async () => [outletOnly], research: async () => research({ confirmedStart: null, factSheet: '' }) });
    const r = await runRace({ now, dryRun: false, deps: p.deps });
    expect(p.calls.runNews).toHaveLength(0);
    expect(r.skipped).toEqual([{ event: 'Winter Downs 100', kind: 'preview', reason: 'no race-site source' }]);
    const www = setup({ toCandidates: async () => [{ ...cand, url: 'https://www.race.test/entrants' }] });
    expect((await runRace({ now, dryRun: false, deps: www.deps })).published).toHaveLength(1);
    const e = ev('R', [ed('2026-12-04', '2026-12-06')]);
    const rd = setup({ due: () => [{ event: e, edition: e.editions[0], kind: 'roundup' }], toCandidates: async () => [outletOnly] });
    expect((await runRace({ now, dryRun: false, deps: rd.deps })).published).toHaveLength(1);
  });

  it('a tag that fails (false or throws) after publishing is logged loudly with event, edition, kind and story', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await runRace({ now, dryRun: false, deps: setup({ tag: async () => false }).deps });
    await runRace({ now, dryRun: false, deps: setup({ tag: async () => { throw new Error('db down'); } }).deps });
    const lines = err.mock.calls.map((c) => String(c[0]));
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l).toMatch(/Winter Downs 100.*2026-12-11.*preview.*story-1/);
    expect(lines[1]).toMatch(/db down/);
    vi.restoreAllMocks();
  });

  describe('--event', () => {
    it('picks the next edition for a preview, bypassing timing', async () => {
      const { deps, calls } = setup({ due: () => [] });
      await runRace({ now, dryRun: true, event: 'winter downs 100', kind: 'preview', deps });
      expect(calls.research).toBe(1);
      const { bundles } = await calls.runNews[0].deps!.group!([{ c: cand, v: { type: 'news', confidence: 1, isRunning: true, topic: 'trail_ultra', isUk: false, importance: 7 } }], []);
      expect(bundles[0].headline).toBe('Winter Downs 100 2026 preview');
    });
    it('a preview never picks an edition that starts today', async () => {
      const { deps, calls } = setup({ due: () => [] });
      let picked = '';
      deps.research = async (_e, e2) => { picked = e2.start; calls.research++; return research({ confirmedStart: e2.start }); };
      await runRace({ now: new Date('2026-12-11T09:00:00Z'), dryRun: true, event: 'Winter Downs 100', kind: 'preview', deps });
      expect(picked).toBe('2027-12-10');
    });
    it('skips an edition already covered', async () => {
      const { deps, calls } = setup({ raceTags: async () => [{ event: 'Winter Downs 100', edition: '2026-12-11', kind: 'preview', storyId: 9 }] });
      const r = await runRace({ now, dryRun: false, event: 'Winter Downs 100', kind: 'preview', deps });
      expect(calls.research).toBe(0);
      expect(r.skipped).toEqual([{ event: 'Winter Downs 100', kind: 'preview', reason: 'already covered' }]);
    });
    it('needs --kind, and a known event', async () => {
      const { deps } = setup();
      await expect(runRace({ now, dryRun: true, event: 'Winter Downs 100', deps })).rejects.toThrow(/--kind/);
      await expect(runRace({ now, dryRun: true, event: 'Nope 50', kind: 'preview', deps })).rejects.toThrow(/Nope 50/);
    });
  });

  it('one edition failing never ends the run, and what it spent is still counted', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const two = ['A', 'B'].map((n) => ({ event: ev(n, [ed('2026-12-11', '2026-12-12')]), edition: ed('2026-12-11', '2026-12-12'), kind: 'preview' as RaceKind }));
    let i = 0;
    const { deps } = setup({
      due: () => two,
      runNews: async () => {
        if (i++ === 0) throw new NewsRunError(new Error('db down'), { ...emptyLog(), costUsd: 0.5, claudeCostUsd: 0.1 });
        return { ...emptyLog(), costUsd: 0.25, published: [{ slug: 'b', title: 'B' }] };
      },
    });
    const r = await runRace({ now, dryRun: false, deps });
    expect(r.skipped).toEqual([{ event: 'A', kind: 'preview', reason: 'error: db down' }]);
    expect(r.published).toEqual([{ slug: 'b', event: 'B', kind: 'preview' }]);
    const row = raceRunLog(r.logs)!;
    expect(row.costUsd).toBeCloseTo(0.75);
    expect(row.claudeCostUsd).toBeCloseTo(0.1);
    // Any other error (research, candidates) is a skip too.
    const c = setup({ due: () => two, toCandidates: async () => { throw new Error('fetch blew up'); } });
    expect((await runRace({ now, dryRun: false, deps: c.deps })).skipped.map((s) => s.reason)).toEqual(['error: fetch blew up', 'error: fetch blew up']);
    vi.restoreAllMocks();
  });

  it('a push that fails still leaves the story published and tagged', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps, calls } = setup({ push: async () => { throw new Error('apns down'); } });
    const r = await runRace({ now, dryRun: false, deps });
    expect(r.published).toEqual([{ slug: 'story-1', event: 'Winter Downs 100', kind: 'preview' }]);
    expect(r.skipped).toEqual([]);
    expect(calls.tag).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it('through the real runNews: one push, at most one social attempt, per published story', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const social: number[] = [];
    let wrote = 0;
    const inner = {
      sort: async () => ({ verdict: { type: 'news' as const, confidence: 1, isRunning: true, topic: 'trail_ultra' as const, isUk: true, importance: 7 }, costUsd: 0 }),
      write: async () => { wrote++; return { draft: { title: 'Winter Downs 100 preview', excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0 }; },
      check: async () => ({ ok: true, unsupported: [], costUsd: 0 }),
      edit: async (d: unknown) => ({ draft: d, costUsd: 0 }),
      image: async () => ({ url: 'https://r2.test/x.webp', credit: 'Photo: Centurion', sourceWidth: 2000 }),
      publish: async () => 77,
      tagRace: async () => true,
      socialStories: async (ids: number[]) => ids.map((id) => ({ id, slug: 's', importance: 7, published_at: now, image_url: 'https://r2.test/x.webp', photo_credit: 'Photo: Centurion', image_source_width: 2000 })),
      socialCapReached: async () => false,
      social: async (id: number) => { social.push(id); return { status: 'posted', costUsd: 0 }; },
      socialSkip: async () => ({ status: 'skipped', costUsd: 0 }),
      monthSpentUsd: async () => 0, claudeMonthSpentUsd: async () => 0, recentHeadlines: async () => [], recentStories: async () => [],
      takenSlugs: async () => new Set<string>(), recentSlugs: async () => new Set<string>(), markSeen: async () => {},
      more: async () => ({ items: [], costUsd: 0 }), runnerFiles: async () => [], autoProfiles: async () => ({ log: [], costUsd: 0 }),
    };
    const { deps, calls } = setup({
      toCandidates: async () => [cand, { ...cand, url: 'https://race.test/info' }],
      runNews: (o) => runNews({ ...o, deps: { ...o.deps, ...inner } as never }),
    });
    const r = await runRace({ now, dryRun: false, deps });
    expect(r.published).toHaveLength(1);
    expect(wrote).toBe(1);
    expect(social).toEqual([77]);
    expect(calls.push).toHaveLength(1);
    expect(calls.tag).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it('two stories on one day: only the nearest posts to social, the other is skipped at the race cap', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const two = ['Near', 'Far'].map((n) => ({ event: ev(n, [ed('2026-12-11', '2026-12-12')]), edition: ed('2026-12-11', '2026-12-12'), kind: 'preview' as RaceKind }));
    let nextId = 100;
    let posted = 0; // race posts that went out today: postedSince sees the run's own earlier post
    const outcome: Record<number, { status?: string; reason?: string | null }> = {};
    const row = (id: number) => ({ id, slug: `s${id}`, title: 'T', excerpt: 'E', content: '<p>x</p>', status: 'published', image_url: 'https://r2.test/x.webp',
      photo_credit: 'Photo: Centurion', image_source_width: 2000, topic: 'trail_ultra', importance: 7, published_at: now, race_kind: 'preview' });
    const social = {
      now: () => now, loadStory: async (id: number) => row(id), verdictTypes: async () => [], claim: async (id: number) => id,
      update: async (id: number, data: { status?: string; reason?: string | null }) => { outcome[id] = { ...outcome[id], ...data }; },
      postedSince: async () => posted, switchOn: async () => true, credentials: () => ({}) as never,
      verifyLock: async () => ({ ok: true as const, pageName: 'Film My Run' }), disablePosting: async () => {},
      copy: async () => ({ headline: 'H', highlight: [], captionFacebook: 'c', captionInstagram: 'c', hashtags: [], costUsd: 0 }),
      fetchPhoto: async () => Buffer.from(''), render: async () => Buffer.from(''), upload: async () => 'https://r2.test/card.jpg',
      facebook: async () => { posted++; return { ok: true, id: 'f', url: 'https://fb.test/f' }; },
      instagram: async () => ({ ok: true, id: 'i', url: 'https://ig.test/i' }),
    };
    const inner = {
      sort: async () => ({ verdict: { type: 'news' as const, confidence: 1, isRunning: true, topic: 'trail_ultra' as const, isUk: false, importance: 7 }, costUsd: 0 }),
      write: async (b: Bundle) => ({ draft: { title: b.headline, excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0 }),
      check: async () => ({ ok: true, unsupported: [], costUsd: 0 }),
      edit: async (d: unknown) => ({ draft: d, costUsd: 0 }),
      image: async () => ({ url: 'https://r2.test/x.webp', credit: 'Photo: Centurion', sourceWidth: 2000 }),
      publish: async () => ++nextId,
      tagRace: async () => true,
      socialStories: async (ids: number[]) => ids.map(row),
      monthSpentUsd: async () => 0, claudeMonthSpentUsd: async () => 0, recentHeadlines: async () => [], recentStories: async () => [],
      takenSlugs: async () => new Set<string>(), recentSlugs: async () => new Set<string>(), markSeen: async () => {},
      more: async () => ({ items: [], costUsd: 0 }), runnerFiles: async () => [], autoProfiles: async () => ({ log: [], costUsd: 0 }),
    };
    const { deps } = setup({
      due: () => two,
      toCandidates: async () => [cand, { ...cand, url: 'https://race.test/info' }],
      runNews: (o) => runNews({ ...o, deps: { ...o.deps, ...inner } as never }),
      social: social as never,
    });
    const r = await runRace({ now, dryRun: false, deps });
    expect(r.published.map((p) => p.event)).toEqual(['Near', 'Far']);
    expect(posted).toBe(1);
    expect(outcome[101].status).toBe('posted');
    expect(outcome[102]).toEqual({ status: 'skipped', reason: 'race cap reached', cost_usd: 0, claude_cost_usd: 0 });
    vi.restoreAllMocks();
  });
});

describe('rewriteContent', () => {
  const fig = (n: number) => `<figure><img src="https://r2.test/${n}.jpg"><figcaption>Cap ${n}</figcaption></figure>`;
  it('keeps every figure, in order, after the first paragraph', () => {
    const old = `<p>Old one</p>\n${fig(1)}\n<p>Old two</p>\n${fig(2)}`;
    expect(rewriteContent(old, ['New <one> & co', 'New two'])).toBe(`<p>New &lt;one&gt; &amp; co</p>\n${fig(1)}\n${fig(2)}\n<p>New two</p>`);
  });
  it('no figures: just the paragraphs', () => {
    expect(rewriteContent('<p>Old</p>', ['A', 'B'])).toBe('<p>A</p>\n<p>B</p>');
  });
  it('no paragraphs: figures go at the end', () => {
    expect(rewriteContent(fig(1), [])).toBe(fig(1));
  });
});

describe('rewriteRoundup', () => {
  const e = ev('R', [ed('2026-12-04', '2026-12-06')]);
  const draft = { slug: 'new-slug', title: 'T', excerpt: 'X', paragraphs: ['P1', 'P2'] };
  function rw(over: Partial<RewriteDeps> = {}, dryRun = false) {
    const updates: unknown[][] = [];
    const runs: Parameters<typeof runNews>[0][] = [];
    const deps: Partial<RewriteDeps> = {
      raceTags: async () => [{ event: 'R', edition: '2026-12-04', kind: 'roundup', storyId: 7 }],
      research: async () => research(),
      toCandidates: async () => [cand],
      runNews: async (o) => { runs.push(o); return { ...emptyLog(), published: [{ slug: 'new-slug', title: 'T' }] }; },
      readDraft: async () => draft,
      oldContent: async () => '<p>old</p><figure>F</figure>',
      update: async (...a) => { updates.push(a); },
      storySlug: async () => 'old-slug',
      ...over,
    };
    return { run: (notes = 'He saw it.') => rewriteRoundup({ now, dryRun, event: e, notes, outDir: '/tmp/x', deps }), updates, runs };
  }
  it('updates title, excerpt and content of the tagged story; notes reach runNews; always a dry run of runNews', async () => {
    const t = rw();
    await t.run();
    expect(t.updates).toEqual([[7, { title: 'T', excerpt: 'X', content: '<p>P1</p>\n<figure>F</figure>\n<p>P2</p>' }]]);
    expect(t.runs[0].dryRun).toBe(true);
  });
  it('dry run writes nothing', async () => {
    const t = rw({}, true);
    await t.run();
    expect(t.updates).toEqual([]);
  });
  it('no tagged roundup: error, nothing researched', async () => {
    const t = rw({ raceTags: async () => [], research: async () => { throw new Error('no'); } });
    await expect(t.run()).rejects.toThrow('no published roundup to rewrite');
  });
  it('research failing stops with an error and changes nothing', async () => {
    const t = rw({ research: async () => null });
    await expect(t.run()).rejects.toThrow();
    expect(t.updates).toEqual([]);
  });
  it("Stephen's notes are a source the fact-check can see, at the story's own URL", async () => {
    const t = rw();
    await t.run();
    const cands = await t.runs[0].deps!.gather!(now);
    expect(cands[0]).toBe(cand);
    expect(cands.at(-1)).toMatchObject({ source: 'Film My Run (Stephen at the race)', url: 'https://filmmyrun.com/news/old-slug', text: 'He saw it.', imageUrl: null, photoCredit: null });
  });
  it('a title already used recently does not stop the rewrite (recentSlugs is empty)', async () => {
    const t = rw();
    await t.run();
    expect(await t.runs[0].deps!.recentSlugs!(now)).toEqual(new Set());
  });
  it('empty or whitespace notes are rejected before any research', async () => {
    let researched = false;
    const t = rw({ research: async () => { researched = true; return research(); } });
    await expect(t.run('  \n ')).rejects.toThrow(/notes/);
    expect(researched).toBe(false);
    expect(t.updates).toEqual([]);
  });
  it('a draft with no paragraphs changes nothing', async () => {
    const t = rw({ readDraft: async () => ({ ...draft, paragraphs: [] }) });
    await expect(t.run()).rejects.toThrow(/no paragraphs/);
    expect(t.updates).toEqual([]);
  });
});
