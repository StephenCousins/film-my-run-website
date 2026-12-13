import { describe, expect, it, vi } from 'vitest';

vi.mock('./must-cover.json', () => ({ default: [
  { name: 'Spartathlon', aliases: ['Spartathlon'], topic: 'road', editions: [{ start: '2027-09-24', end: '2027-09-26', status: 'confirmed' }] },
  { name: 'Trailfest 100', aliases: ['Trailfest'], topic: 'trail_ultra', editions: [{ start: '2027-10-08', end: '2027-10-10', status: 'confirmed' }] },
] }));
// The Claude API key's replies, for the tests of its spend: a million Opus input tokens is $4.
const finalMessage = vi.fn(async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ok":true}' }], usage: { input_tokens: 1_000_000, output_tokens: 0 } }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { stream: () => ({ finalMessage }) }; } }));
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NewsRunError, newsRunRow, runNews } from './run';
import { completeJson, noteOpenRouterFailure, openRouterUnavailable } from '@/lib/llm';
import { WRITE_MODEL } from './models';
import type { Bundle, Candidate, Draft, Verdict } from './types';
import { UNVERIFIED_NOTE } from './write';

const cand = (id: number): Candidate => ({ articleId: id, url: `https://x.test/${id}`, source: 'iRunFar', title: `T${id}`, pubDate: new Date(), summary: 's', text: `full text ${id}`, imageUrl: null, photoCredit: null });
const news = (importance: number): Verdict => ({ type: 'news', confidence: 0.95, isRunning: true, topic: 'trail_ultra', isUk: false, importance });

function deps(over: Record<string, unknown> = {}) {
  const published: { slug: string; photoCredit: string | null }[] = [];
  const held: string[] = [];
  const seen: number[] = [];
  const d = {
    gather: async () => [cand(1), cand(2), cand(3), cand(4), cand(5), cand(6)],
    sort: async (c: Candidate) => ({ verdict: c.articleId === 6 ? { ...news(9), type: 'review' as const } : news(c.articleId + 2), costUsd: 0.001 }),
    group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0.002, bundles: items.map(({ c, v }) => ({ key: `e${c.articleId}`, headline: `E${c.articleId}`, items: [c], verdicts: [v], alreadyCovered: false })) }),
    write: async (b: Bundle) => ({ draft: { title: `A title ${b.key}`, excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
    check: async () => ({ ok: true, unsupported: [], costUsd: 0.03 }),
    image: async () => ({ url: 'https://r2.test/x.webp', credit: 'Photo: iRunFar' }),
    publish: async (s: { slug: string; photoCredit: string | null }) => { published.push(s); },
    hold: async (s: { slug: string }) => { held.push(s.slug); return 42; },
    edit: async (dr: Draft) => ({ draft: dr, costUsd: 0.05 }),
    monthSpentUsd: async () => 0,
    claudeMonthSpentUsd: async () => 0,
    recentHeadlines: async () => [],
    recentStories: async () => [],
    takenSlugs: async () => new Set<string>(),
    recentSlugs: async () => new Set<string>(),
    markSeen: async (items: { c: Candidate }[]) => { seen.push(...items.map((i) => i.c.articleId)); },
    more: async () => ({ items: [], costUsd: 0 }),
    runnerFiles: async () => [],
    autoProfiles: async () => ({ log: [], costUsd: 0 }),
    sameEvent: async () => ({ match: null, costUsd: 0 }),
    ...over,
  };
  return { d, published, held, seen };
}

describe('a news run', () => {
  it('starts with OpenRouter switched back on, whatever the last run found', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    noteOpenRouterFailure(Object.assign(new Error('401 User not found.'), { status: 401 }));
    expect(openRouterUnavailable()).not.toBeNull();
    let offDuringSort: string | null = 'unset';
    const { d } = deps({ gather: async () => [cand(1)], sort: async () => { offDuringSort = openRouterUnavailable(); return { verdict: null, costUsd: 0 }; } });
    await runNews({ now: new Date(), dryRun: true, deps: d as never });
    expect(offDuringSort).toBeNull();
    vi.restoreAllMocks();
  });

  it('a runner file joins the sources the writer sees, but not the published sources, and does not stand in for a second report', async () => {
    const file: Candidate = { articleId: 0, url: 'https://filmmyrun.com/runners/ruth-croft', source: 'Film My Run runner file', title: 'Ruth Croft', pubDate: new Date(), summary: '', text: 'Ruth Croft (NZ). UTMB Index 920.', imageUrl: null, photoCredit: null };
    let writerSaw: string[] = [];
    let searched = false;
    const { d, published } = deps({
      gather: async () => [cand(1)],
      runnerFiles: async () => [file],
      more: async () => { searched = true; return { items: [], costUsd: 0 }; },
      write: async (b: Bundle) => { writerSaw = b.items.map((i) => i.source); return { draft: { title: 'A title', excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }; },
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(writerSaw).toContain('Film My Run runner file');
    expect(searched).toBe(true); // one feed report plus our own file is still a single outside source
    expect((published[0] as unknown as { sources: { site: string }[] }).sources.map((x) => x.site)).toEqual(['iRunFar']);
  });

  it('writes at most 4, the most important first, and skips non-news', async () => {
    const { d, published } = deps();
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.published).toHaveLength(4);
    expect(published).toHaveLength(4);
    expect(log.published[0].title).toBe('A title e5');
    expect(log.sortedOut.map((s) => s.type)).toContain('review');
    expect(log.costUsd).toBeCloseTo(6 * 0.001 + 0.002 + 4 * 0.09, 5);
  });
  it('a fact nobody can confirm is kept with an asterisk and the note; nothing is held', async () => {
    const { d, published, held } = deps({
      check: async () => ({ ok: false, unsupported: ['19:37'], costUsd: 0.03 }),
      edit: async (dr: Draft, _b: Bundle, fix: { mark?: string[] }) => ({ draft: fix.mark ? { ...dr, paragraphs: [`${dr.paragraphs[0]} *`, ...dr.paragraphs.slice(1), UNVERIFIED_NOTE] } : dr, costUsd: 0.05 }),
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(4);
    expect(held).toHaveLength(0);
    expect(log.notPublished).toHaveLength(0);
    expect((published[0] as unknown as Draft).paragraphs.at(-1)).toBe(UNVERIFIED_NOTE);
  });
  it('a story that can never be put right is not published, and never held', async () => {
    const { d, published, held } = deps({ check: async () => ({ ok: false, unsupported: ['19:37'], costUsd: 0.03 }), edit: async () => ({ draft: null, costUsd: 0.05 }) });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(0);
    expect(held).toHaveLength(0);
    expect(log.notPublished[0].reason).toMatch(/unsupported: 19:37/);
  });
  it('verifies first: other reports that confirm the fact mean no edit at all', async () => {
    let checks = 0; let edits = 0;
    const { d, published } = deps({
      gather: async () => [cand(1), { ...cand(2), source: 'Other' }],
      group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: [{ key: 'e', headline: 'E', items: items.map((i) => i.c), verdicts: items.map((i) => i.v), alreadyCovered: false }] }),
      check: async () => (checks++ === 0 ? { ok: false, unsupported: ['2:03:17'], costUsd: 0.03 } : { ok: true, unsupported: [], costUsd: 0.03 }),
      more: async () => ({ items: [{ ...cand(0), articleId: 0, url: 'https://x.test/more', source: 'More', text: 'He ran 2:03:17.' }], costUsd: 0.01 }),
      edit: async (dr: Draft) => { edits++; return { draft: dr, costUsd: 0.05 }; },
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(1);
    expect(edits).toBe(0);
  });
  it('em dashes and semicolons are fixed in code, without an edit', async () => {
    let edits = 0;
    const { d, published } = deps({
      gather: async () => [cand(1)],
      write: async () => ({ draft: { title: 'T', excerpt: 'E.', paragraphs: ['He won — easily.', 'Then; he rested.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
      edit: async (dr: Draft) => { edits++; return { draft: dr, costUsd: 0.05 }; },
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(1);
    expect(edits).toBe(0);
    expect((published[0] as unknown as Draft).paragraphs.slice(0, 2)).toEqual(['He won, easily.', 'Then. He rested.']);
  });
  it('a story led only by a reference-only source is never written', async () => {
    const { d, published } = deps({ gather: async () => [{ ...cand(1), source: 'Marathon Investigation' }] });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(0);
    expect(log.skipped[0]).toEqual({ headline: 'E1', reason: 'reference-only source' });
  });

  it('stops writing at the ceiling but keeps what it wrote', async () => {
    // $18.85 already spent this month; the ceiling is £15 x 1.27 = $19.05. The first story fits,
    // and what this run has spent (sorting, grouping, that story) stops the second.
    const { d, published } = deps({ monthSpentUsd: async () => 18.85 });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(1);
    expect(log.stoppedByCeiling).toBe(true);
    expect(log.skipped.filter((s) => s.reason === 'monthly ceiling')).toHaveLength(3);
  });
  it('a dry run publishes nothing and marks nothing seen', async () => {
    const { d, published, seen } = deps();
    const log = await runNews({ now: new Date(), dryRun: true, deps: d as never });
    expect(published).toHaveLength(0);
    expect(seen).toHaveLength(0);
    expect(log.published).toHaveLength(4);
  });
  it('logs items the grouper left out, and leaves them unseen for the next run', async () => {
    const { d, seen } = deps({
      group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: items.filter(({ c }) => c.articleId !== 2).map(({ c, v }) => ({ key: `e${c.articleId}`, headline: `E${c.articleId}`, items: [c], verdicts: [v], alreadyCovered: false })) }),
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.ungrouped).toEqual([{ url: 'https://x.test/2', title: 'T2' }]);
    expect(seen).not.toContain(2);
  });
  it('leaves bundles over the cap unseen and says so', async () => {
    const { d, seen } = deps({ gather: async () => [1, 3, 4, 5, 7].map(cand) });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.skipped).toEqual([{ headline: 'E1', reason: 'over the 4-story cap' }]);
    expect(seen).not.toContain(1);
    expect(seen).toContain(7);
  });
  it('says a bundle under the minimum importance was too small, not over the cap', async () => {
    // Importance is articleId + 2: item 0 scores 2, under NEWS_CONFIG.minImportance (3); 1 to 4 fill the cap.
    const { d, seen } = deps({ gather: async () => [0, 1, 2, 3, 4, 5].map(cand) });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.skipped).toEqual([
      { headline: 'E1', reason: 'over the 4-story cap' },
      { headline: 'E0', reason: 'below minimum importance (score 2 < 3)' },
    ]);
    expect(seen).not.toContain(0);
  });
  it('never reuses a slug from the database or from earlier in the run', async () => {
    const { d, published } = deps({
      write: async () => ({ draft: { title: 'Same title', excerpt: 'E.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
      takenSlugs: async () => new Set(['same-title']),
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published.map((p) => p.slug)).toEqual(['same-title-2', 'same-title-3', 'same-title-4', 'same-title-5']);
  });
  it('does not publish a duplicate of a recent story (same base slug in the last 14 days)', async () => {
    const { d, published, held } = deps({
      gather: async () => [cand(5)],
      write: async () => ({ draft: { title: 'Same title', excerpt: 'E.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
      takenSlugs: async () => new Set(['same-title']),
      recentSlugs: async () => new Set(['same-title']),
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(0);
    expect(held).toHaveLength(0);
    expect(log.notPublished[0].reason).toBe('duplicate of a recent story');
  });
  describe('the same-event check (7 Dec 2026: two Cheptegei Shanghai stories in one run)', () => {
    // Two bundles from the grouper about one race, headlined differently.
    const twoBundles = { gather: async () => [cand(4), cand(5)] };
    const cheptegei = (b: Bundle, titles: string[]) => ({ match: b.key === 'e4' ? titles.find((t) => t === 'A title e5') ?? null : null, costUsd: 0.001 });

    it('skips a second bundle about an event this run has already published, and publishes the first', async () => {
      const asked: string[][] = [];
      const written: string[] = [];
      const { d, published, seen } = deps({
        ...twoBundles,
        sameEvent: async (b: Bundle, titles: string[]) => { asked.push(titles); return cheptegei(b, titles); },
        write: async (b: Bundle) => { written.push(b.key); return { draft: { title: `A title ${b.key}`, excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }; },
      });
      const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
      expect(published.map((p) => p.slug)).toEqual(['a-title-e5']);
      expect(written).toEqual(['e5']); // never written: the check runs before the writer
      expect(asked).toEqual([[], ['A title e5']]); // the second is compared with the first
      expect(log.notPublished).toEqual([{ headline: 'E4', reason: 'same event as: A title e5' }]);
      expect(seen).toContain(4); // still marked seen, so tomorrow's run doesn't pick it up again
    });
    it('does the same on a dry run', async () => {
      const { d } = deps({ ...twoBundles, sameEvent: async (b: Bundle, titles: string[]) => cheptegei(b, titles) });
      const log = await runNews({ now: new Date(), dryRun: true, deps: d as never });
      expect(log.published.map((p) => p.title)).toEqual(['A title e5']);
      expect(log.notPublished[0].reason).toBe('same event as: A title e5');
    });
    it('skips a bundle about an event a recent story already reported', async () => {
      const { d, published } = deps({
        gather: async () => [cand(5)],
        recentHeadlines: async () => ['Cheptegei wins Shanghai Marathon'],
        sameEvent: async (_b: Bundle, titles: string[]) => ({ match: titles[0], costUsd: 0 }),
      });
      const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
      expect(published).toHaveLength(0);
      expect(log.notPublished).toEqual([{ headline: 'E5', reason: 'same event as: Cheptegei wins Shanghai Marathon' }]);
    });
    it('publishes a different event', async () => {
      const { d, published } = deps({ ...twoBundles, recentHeadlines: async () => ['Something else'], sameEvent: async () => ({ match: null, costUsd: 0.001 }) });
      const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
      expect(published).toHaveLength(2);
      expect(log.notPublished).toHaveLength(0);
    });
    it('a gap (must-cover) bundle goes through the same check', async () => {
      const asked: string[] = [];
      const { d } = deps({
        gather: async () => [],
        recentHeadlines: async () => ['Spartathlon 2027: the result'],
        sameEvent: async (b: Bundle, titles: string[]) => { asked.push(b.headline); return { match: titles[0], costUsd: 0 }; },
      });
      const log = await runNews({ now: new Date('2027-09-28T06:00:00Z'), dryRun: true, deps: d as never });
      expect(asked).toHaveLength(1);
      expect(log.published).toHaveLength(0);
      expect(log.notPublished[0].reason).toBe('same event as: Spartathlon 2027: the result');
    });
  });
  it('still suffixes a same-base slug that belongs to an older story (not from the last 14 days)', async () => {
    const { d, published } = deps({
      gather: async () => [cand(5)],
      write: async () => ({ draft: { title: 'Same title', excerpt: 'E.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
      takenSlugs: async () => new Set(['same-title']),
      recentSlugs: async () => new Set<string>(),
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published.map((p) => p.slug)).toEqual(['same-title-2']);
  });
  it('passes recentHeadlines straight through to the grouper (the live dep also includes held stories)', async () => {
    let recentSeenByGroup: string[] = [];
    const { d } = deps({
      gather: async () => [cand(5)],
      recentHeadlines: async () => ['A held story title', 'A published story title'],
      group: async (items: { c: Candidate; v: Verdict }[], recent: string[]) => {
        recentSeenByGroup = recent;
        return { costUsd: 0, bundles: items.map(({ c, v }) => ({ key: `e${c.articleId}`, headline: `E${c.articleId}`, items: [c], verdicts: [v], alreadyCovered: false })) };
      },
    });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(recentSeenByGroup).toEqual(['A held story title', 'A published story title']);
  });
  it('one bundle throwing is not published and the run carries on', async () => {
    let n = 0;
    const { d, published, held } = deps({ image: async () => { if (n++ === 0) throw new Error('R2 down'); return { url: 'u', credit: null }; } });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(3);
    expect(held).toHaveLength(0);
    expect(log.notPublished[0].reason).toMatch(/R2 down/);
  });
  it('a throwing writer is held without a story, and the run carries on', async () => {
    let n = 0;
    const { d, published } = deps({ write: async (b: Bundle) => { if (n++ === 0) throw new Error('timeout'); return { draft: { title: b.key, excerpt: 'E.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }; } });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(3);
    expect(log.notPublished[0]).toEqual({ headline: 'E5', reason: 'error: timeout' });
  });
  it('no photo, no story: one more search for coverage with a photo, then not published', async () => {
    let searches = 0;
    const { d, published, held } = deps({ gather: async () => [cand(5)], image: async () => null, more: async () => { searches++; return { items: [{ ...cand(0), url: 'https://x.test/p' }], costUsd: 0 }; } });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(0);
    expect(held).toHaveLength(1); // held, so a photo found by hand can put it out
    expect(log.notPublished[0].reason).toMatch(/^no photo \(held as story 42/);
    expect(searches).toBeGreaterThan(0);
  });
  it('a photo found by the extra search is published with its credit', async () => {
    let n = 0;
    const { d, published } = deps({ gather: async () => [cand(5)], image: async () => (n++ === 0 ? null : { url: 'u', credit: 'Photo: Found' }), more: async () => ({ items: [{ ...cand(0), url: 'https://x.test/p' }], costUsd: 0 }) });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published.map((p) => p.photoCredit)).toEqual(['Photo: Found']);
  });
  it('publishes the photo credit the image step returned', async () => {
    const { d, published } = deps();
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published.every((p) => p.photoCredit === 'Photo: iRunFar')).toBe(true);
  });
  it('checks near-copy against the full source text, not the first 12,000 characters', async () => {
    const copied = 'the leader went through the aid station at halfway in the dark';
    const long = cand(5);
    long.text = `${'filler '.repeat(3000)}${copied}`;
    const { d, published } = deps({
      gather: async () => [long],
      write: async () => ({ draft: { title: 'T', excerpt: 'E.', paragraphs: [`So ${copied}.`, 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(0);
    expect(log.notPublished[0].reason).toMatch(/near-copy/);
  });
  it('a run that fails partway still reports what it spent', async () => {
    let calls = 0;
    const { d } = deps({ sort: async () => { if (calls++ > 0) throw new Error('OpenRouter 502'); return { verdict: news(5), costUsd: 0.001 }; } });
    const err = await runNews({ now: new Date(), dryRun: false, deps: d as never }).catch((e) => e);
    expect(err).toBeInstanceOf(NewsRunError);
    expect(err.message).toBe('OpenRouter 502');
    expect(err.log.costUsd).toBeCloseTo(0.001, 6);
  });
  it('a dry run with a folder saves its images there instead of uploading them', async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), 'news-dry-'));
    let upload: ((key: string, body: Buffer, type: string) => Promise<string>) | undefined;
    const { d } = deps({
      gather: async () => [cand(5)],
      image: async (_b: Bundle, slug: string, imgDeps?: { upload?: typeof upload }) => {
        upload = imgDeps?.upload;
        return { url: await upload!(`news/${slug}.webp`, Buffer.from('webp'), 'image/webp'), credit: null };
      },
    });
    const log = await runNews({ now: new Date(), dryRun: true, outDir, deps: d as never });
    expect(upload).toBeTypeOf('function');
    const file = path.join(outDir, `${log.published[0].slug}.webp`);
    expect(await readFile(file, 'utf8')).toBe('webp');
    expect(JSON.parse(await readFile(path.join(outDir, `${log.published[0].slug}.json`), 'utf8')).imageUrl).toBe(file);
    await rm(outDir, { recursive: true });
  });
  it("takes a one-off story cap", async () => {
    const { d, published } = deps();
    // Five news items (the sixth is a review): the daily cap stops at 4, a one-off cap of 10 takes all five.
    await runNews({ now: new Date(), dryRun: false, deps: d, maxStories: 10 });
    expect(published.length).toBe(5);
  });

  it('edits a near-copy with the phrases named, then publishes', async () => {
    const copied = 'death comes less than three weeks after canadian skyrunner kalie mccrystal went missing';
    const asks: string[][] = [];
    const { d, published } = deps({
      gather: async () => [{ ...cand(1), text: `The ${copied} on the Matterhorn.` }],
      write: async () => ({ draft: { title: 'T', excerpt: 'E.', paragraphs: [`Her ${copied}.`, 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
      edit: async (dr: Draft, _b: Bundle, fix: { phrases?: string[] }) => { asks.push(fix.phrases ?? []); return { draft: { ...dr, paragraphs: ['Reworded.', 'Two.', 'Three.'] }, costUsd: 0.05 }; },
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d });
    expect(asks[0].join(' ')).toContain('three weeks after');
    expect(published).toHaveLength(1);
    expect(log.notPublished).toHaveLength(0);
  });

  it('looks for more coverage when the source cannot be read, and credits it', async () => {
    const found = { ...cand(0), articleId: 0, url: 'https://fellrunner.test/gossage', source: 'Fell Runner', text: 'Lucy Gossage ran the Pennine Way.' };
    let asked = 0;
    const { d, published } = deps({
      gather: async () => [{ ...cand(1), text: null }],
      more: async () => { asked++; return { items: [found], costUsd: 0.02 }; },
      write: async (b: Bundle) => b.items.some((i) => i.text) ? { draft: { title: 'Gossage', excerpt: 'E.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 } : { draft: null, refusal: 'no full text', costUsd: 0 },
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d });
    expect(asked).toBe(1);
    expect(published).toHaveLength(1);
    expect((published[0] as unknown as { sources: { site: string }[] }).sources.map((s) => s.site)).toContain('Fell Runner');
    expect((published[0] as unknown as { articleIds: number[] }).articleIds).toEqual([1]);
    expect(log.costUsd).toBeGreaterThan(0.08);
  });

  it('edits out the facts the checker could not find, then publishes', async () => {
    const asks: (string[] | undefined)[] = [];
    let checks = 0;
    const { d, published } = deps({
      gather: async () => [cand(1), { ...cand(2), source: 'Other' }],
      group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: [{ key: 'e', headline: 'E', items: items.map((i) => i.c), verdicts: items.map((i) => i.v), alreadyCovered: false }] }),
      edit: async (dr: Draft, _b: Bundle, fix: { unsupported?: string[] }) => { asks.push(fix.unsupported); return { draft: dr, costUsd: 0.05 }; },
      check: async () => (checks++ < 2 ? { ok: false, unsupported: ['Lake District'], costUsd: 0.03 } : { ok: true, unsupported: [], costUsd: 0.03 }),
    });
    await runNews({ now: new Date(), dryRun: false, deps: d });
    expect(asks[0]).toEqual(['Lake District']);
    expect(published).toHaveLength(1);
  });

  it('a must-cover race with no story two days after it finished is searched for, written and published', async () => {
    const found: Candidate = { ...cand(0), url: 'https://gr.test/spartathlon', source: 'Notospress', text: 'Bódis won.' };
    const asked: string[] = [];
    let note = '';
    const { d, published } = deps({
      gather: async () => [],
      more: async (b: Bundle) => { asked.push(b.headline); return { items: [found, { ...found, url: 'https://gr.test/2', source: 'Kalimera' }], costUsd: 0.01 }; },
      write: async (b: Bundle) => { note = b.note ?? ''; return { draft: { title: 'Bódis wins the Spartathlon', excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }; },
    });
    await runNews({ now: new Date('2027-09-28T06:00:00Z'), dryRun: false, deps: d as never });
    expect(asked).toEqual(['Spartathlon 2027 results']);
    expect(note).toMatch(/British/);
    expect(published).toHaveLength(1);
  });
  it('no gap story when this run already published the race under a headline without its name (Shanghai, 7 Dec 2026)', async () => {
    const { d, published } = deps({
      gather: async () => [{ ...cand(1), title: 'Bódis lands the win in Sparta', pubDate: new Date('2027-09-27T18:00:00Z') }],
      write: async (b: Bundle) => ({ draft: { title: `Bódis wins in Sparta ${b.key}`, excerpt: 'Bódis won the Spartathlon.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: 0.06 }),
    });
    const log = await runNews({ now: new Date('2027-09-28T06:00:00Z'), dryRun: false, deps: d as never });
    expect(published).toHaveLength(1);
    expect(log.skipped).toContainEqual({ headline: 'Spartathlon 2027 results', reason: 'already covered' });
  });
  it('fillGaps: false (the race job) adds no gap bundle', async () => {
    let searched = false;
    const { d, published } = deps({ gather: async () => [], more: async () => { searched = true; return { items: [], costUsd: 0 }; } });
    await runNews({ now: new Date('2027-09-28T06:00:00Z'), dryRun: false, fillGaps: false, deps: d as never });
    expect(searched).toBe(false);
    expect(published).toHaveLength(0);
  });
  it('a must-cover bundle keeps the note it came with (race job, news:story --note)', async () => {
    let note = '';
    const { d } = deps({
      gather: async () => [cand(1)],
      group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: [{ key: 'k', headline: 'Spartathlon 2027 preview', items: items.map((i) => i.c), verdicts: items.map((i) => i.v), alreadyCovered: false, note: 'A preview: research notes.' }] }),
      write: async (b: Bundle) => { note = b.note ?? ''; return { draft: null, refusal: 'x', costUsd: 0 }; },
    });
    await runNews({ now: new Date('2027-09-20T06:00:00Z'), dryRun: true, fillGaps: false, deps: d as never });
    expect(note).toMatch(/British/);
    expect(note).toMatch(/A preview: research notes\./);
  });
  it('no gap fill when the race already has a story', async () => {
    let searched = false;
    const { d, published } = deps({
      gather: async () => [],
      recentStories: async () => [{ title: 'Bódis wins the Spartathlon', createdAt: new Date('2027-09-27T06:00:00Z') }],
      more: async () => { searched = true; return { items: [], costUsd: 0 }; },
    });
    await runNews({ now: new Date('2027-09-28T06:00:00Z'), dryRun: false, deps: d as never });
    expect(searched).toBe(false);
    expect(published).toHaveLength(0);
  });
});

describe('race job hand-off for trail ultras', () => {
  const trailBundle = (id: number) => async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: items.map(({ c, v }) => ({ key: `e${c.articleId}`, headline: 'Trailfest results', items: [c], verdicts: [v], alreadyCovered: false })) });
  const run = async (now: string, over: Record<string, unknown> = {}) => {
    const tags: unknown[][] = [];
    const { d } = deps({
      gather: async () => [{ ...cand(1), title: 'Trailfest: who won', pubDate: new Date(now) }],
      group: trailBundle(1),
      publish: async () => 77,
      tagRace: async (...a: unknown[]) => { tags.push(a); return true; },
      ...over,
    });
    const log = await runNews({ now: new Date(now), dryRun: false, deps: d as never });
    return { tags, log };
  };
  it('does not go looking for a finished trail ultra with no story', async () => {
    let searched = false;
    const { d } = deps({ gather: async () => [], more: async () => { searched = true; return { items: [], costUsd: 0 }; } });
    await runNews({ now: new Date('2027-10-12T06:00:00Z'), dryRun: false, deps: d as never });
    expect(searched).toBe(false);
  });
  it('tags a results story the day after the end as that edition roundup', async () => {
    const { tags } = await run('2027-10-11T06:00:00Z');
    expect(tags).toEqual([[77, 'Trailfest 100', '2027-10-08', 'roundup']]);
  });
  it('does not tag a story published mid-race', async () => {
    const { tags } = await run('2027-10-09T06:00:00Z');
    expect(tags).toEqual([]);
  });
  it('does not tag on a dry run', async () => {
    const tags: unknown[] = [];
    const { d } = deps({ gather: async () => [{ ...cand(1), title: 'Trailfest: who won' }], group: trailBundle(1), tagRace: async () => { tags.push(1); return true; } });
    await runNews({ now: new Date('2027-10-11T06:00:00Z'), dryRun: true, deps: d as never });
    expect(tags).toEqual([]);
  });
  it('a failing tag does not break the run, and happens before the social step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const order: string[] = [];
    const { log } = await run('2027-10-11T06:00:00Z', {
      tagRace: async () => { order.push('tag'); throw new Error('db down'); },
      socialStories: async (ids: number[]) => { order.push('social'); return ids.map((id) => ({ id, slug: 's', importance: 5, published_at: new Date(), image_url: null, photo_credit: null, image_source_width: null })); },
      socialCapReached: async () => false,
      socialSkip: async () => ({ status: 'skipped', costUsd: 0 }),
    });
    expect(log.published).toHaveLength(1);
    expect(order).toEqual(['tag', 'social']);
    vi.restoreAllMocks();
  });
});

describe('Claude API key spend: its own $100 credit, not the £15 ceiling (19 Nov 2026)', () => {
  const jsonOpts = { model: WRITE_MODEL, prompt: 'write', maxTokens: 10, schemaName: 's', schema: { type: 'object' } };
  /** A writer on the Claude API key ($4 a call here), passing on the cost completeJson reports. */
  const keyWriter = async (b: Bundle) => {
    const r = await completeJson(jsonOpts);
    return { draft: { title: `A title ${b.key}`, excerpt: 'An excerpt.', paragraphs: ['One.', 'Two.', 'Three.'] }, refusal: null, costUsd: r.costUsd };
  };
  const withKey = async <T>(fn: () => Promise<T>): Promise<T> => {
    process.env.ANTHROPIC_CREDIT_API_KEY = 'c';
    process.env.NEWS_TOP_STORY_WRITER = ''; // every story on the usual writer here; the Fable top story has its own test
    const token = process.env.CLAUDE_CODE_OAUTH_TOKEN;
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN; // never the real CLI from a test
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { return await fn(); } finally {
      delete process.env.ANTHROPIC_CREDIT_API_KEY;
      delete process.env.NEWS_TOP_STORY_WRITER;
      if (token !== undefined) process.env.CLAUDE_CODE_OAUTH_TOKEN = token;
      log.mockRestore(); warn.mockRestore(); finalMessage.mockClear();
    }
  };

  it("the run's top story is written by Fable 5.2 on high, the rest by the usual writer (13 Dec 2026)", () => withKey(async () => {
    delete process.env.NEWS_TOP_STORY_WRITER;
    const models: string[] = [];
    const { d } = deps({ write: async (b: Bundle) => { models.push(process.env.NEWS_WRITER ?? 'usual'); return keyWriter(b); }, check: async () => ({ ok: true, unsupported: [], costUsd: 0 }) });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(models.filter((m) => m === 'claude-fable-5-2:high')).toHaveLength(1);
    expect(models.filter((m) => m === 'usual')).toHaveLength(models.length - 1);
    expect(process.env.NEWS_WRITER).toBeUndefined();
  }));
  it('goes to log.claudeCostUsd, never costUsd, and never stops the run at the ceiling', () => withKey(async () => {
    // $18.85 of OpenRouter already this month: one OpenRouter-priced story fits (see the ceiling
    // test above). Here the writing is on the key, $16 of it, and all four stories go out.
    const { d, published } = deps({ monthSpentUsd: async () => 18.85, write: keyWriter, check: async () => ({ ok: true, unsupported: [], costUsd: 0 }) });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(published).toHaveLength(4);
    expect(log.stoppedByCeiling).toBe(false);
    expect(log.claudeCostUsd).toBeCloseTo(16);
    expect(log.costUsd).toBeCloseTo(6 * 0.001 + 0.002); // the OpenRouter sort and group only
    expect(log.claudeMonthBeforeUsd).toBe(0);
  }));

  it('OpenRouter spend still stops the run at the ceiling', async () => {
    const { d } = deps({ monthSpentUsd: async () => 18.85 });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.stoppedByCeiling).toBe(true);
    expect(log.claudeCostUsd).toBe(0);
  });

  it('the month already at $100: the key is skipped, with one log line, and the next route writes', () => withKey(async () => {
    const warn = vi.mocked(console.warn);
    const { d, published } = deps({ claudeMonthSpentUsd: async () => 100, write: keyWriter });
    process.env.OPENROUTER_API_KEY = ''; // no OpenRouter either: completeJson throws, so nothing is written
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    delete process.env.OPENROUTER_API_KEY;
    expect(finalMessage).not.toHaveBeenCalled();
    expect(published).toHaveLength(0);
    expect(log.claudeCostUsd).toBe(0);
    expect(log.claudeMonthBeforeUsd).toBe(100);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('monthly Claude credit budget reached'))).toHaveLength(1);
  }));

  it('the budget crossed mid-run: later calls skip the key', () => withKey(async () => {
    // $95 before the run, $4 a story: the second story takes it to $103, the third and fourth skip the key.
    process.env.OPENROUTER_API_KEY = '';
    const { d, published } = deps({ claudeMonthSpentUsd: async () => 95, write: keyWriter });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    delete process.env.OPENROUTER_API_KEY;
    expect(finalMessage).toHaveBeenCalledTimes(2);
    expect(published).toHaveLength(2);
    expect(log.claudeCostUsd).toBeCloseTo(8);
  }));

  it('a run that fails partway still carries its Claude spend, and the next run starts at 0', () => withKey(async () => {
    let calls = 0;
    const { d } = deps({ sort: async () => {
      if (calls++ > 0) throw new Error('boom');
      await completeJson(jsonOpts);
      return { verdict: news(5), costUsd: 0 };
    } });
    const err = await runNews({ now: new Date(), dryRun: false, deps: d as never }).catch((e) => e);
    expect(err).toBeInstanceOf(NewsRunError);
    expect(err.log.claudeCostUsd).toBeCloseTo(4);
    expect(newsRunRow(false, { error: err })).toMatchObject({ dry_run: false, cost_usd: 0, claude_cost_usd: 4, summary: { error: 'boom' } });
    const next = await runNews({ now: new Date(), dryRun: true, deps: deps({ gather: async () => [] }).d as never });
    expect(next.claudeCostUsd).toBe(0);
  }));

  it('the news_runs row: OpenRouter in cost_usd, the Claude key in claude_cost_usd', () => {
    const log = { costUsd: 0.25, claudeCostUsd: 3.5, published: [] } as never;
    expect(newsRunRow(true, { log }, { onDemand: ['https://x.test'] })).toEqual({
      dry_run: true, cost_usd: 0.25, claude_cost_usd: 3.5, summary: { costUsd: 0.25, claudeCostUsd: 3.5, published: [], onDemand: ['https://x.test'] },
    });
    expect(newsRunRow(false, { error: new Error('not a run error') })).toEqual({ dry_run: false, cost_usd: 0, claude_cost_usd: 0, summary: { error: 'not a run error' } });
  });

  it('the month-to-date figure unreadable: the run goes on without the budget check', () => withKey(async () => {
    const { d } = deps({ gather: async () => [], claudeMonthSpentUsd: async () => { throw new Error('db down'); } });
    const log = await runNews({ now: new Date(), dryRun: true, deps: d as never });
    expect(log.claudeMonthBeforeUsd).toBeUndefined();
  }));
});

describe('the social post step', () => {
  const good = { image_url: 'https://r2.test/x.webp', photo_credit: 'Photo: iRunFar', image_source_width: 1400 };
  /** Stories 101, 102, ... as the database would return them: each published an hour after the last. */
  const rows = (over: Record<number, object> = {}) => async (ids: number[]) =>
    ids.map((id, i) => ({ id, slug: `s${id}`, importance: 5, published_at: new Date(Date.UTC(2026, 10, 26, 8 + i)), ...good, ...over[id] }));
  function socialDeps(over: Record<string, unknown> = {}) {
    let id = 100;
    const posted: number[] = [];
    const skipped: [number, string][] = [];
    const r = deps({
      gather: async () => [cand(1), cand(2)],
      publish: async () => ++id,
      social: async (storyId: number) => { posted.push(storyId); return { status: 'posted', reason: null, costUsd: 0.5 }; },
      socialStories: rows(),
      socialCapReached: async () => false,
      socialSkip: async (st: { id: number }, reason: string) => { skipped.push([st.id, reason]); return { status: 'skipped', reason, costUsd: 0 }; },
      ...over,
    });
    return { ...r, posted, skipped };
  }

  it('two stories with good photos: only the newer is posted, after both are published; the other is recorded as not chosen', async () => {
    const order: string[] = [];
    let id = 100;
    const { d, skipped } = socialDeps({
      publish: async () => { order.push('publish'); return ++id; },
      social: async (storyId: number) => { order.push(`social ${storyId}`); return { status: 'posted', reason: null, costUsd: 0.5 }; },
    });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.published).toHaveLength(2);
    expect(order).toEqual(['publish', 'publish', 'social 102']);
    expect(skipped).toEqual([[101, 'not chosen today']]);
    expect(log.social).toEqual([{ slug: 's102', status: 'posted', reason: null }, { slug: 's101', status: 'skipped', reason: 'not chosen today' }]);
    expect(log.costUsd).toBeGreaterThanOrEqual(0.5); // its OpenRouter cost joins the run
  });

  it('the newer story without a usable photo does not take the slot from an older one with one', async () => {
    const { d, posted, skipped } = socialDeps({ socialStories: rows({ 102: { image_source_width: 850 } }) });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(posted).toEqual([101]);
    expect(skipped).toEqual([[102, 'photo too small (850px wide, needs 900)']]);
  });

  it('no story with a usable photo: nothing posted, nothing thrown, each skip recorded', async () => {
    const { d, posted, skipped } = socialDeps({ socialStories: rows({ 101: { image_url: null }, 102: { photo_credit: null, image_source_width: null } }) });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(posted).toEqual([]);
    expect(skipped).toEqual([[101, 'no photo'], [102, 'branded fallback']]);
    expect(log.published).toHaveLength(2);
    expect(log.social?.every((x) => x.status === 'skipped')).toBe(true);
  });

  it("today's post already out (say an earlier news:publish): nothing posted", async () => {
    const { d, posted, skipped } = socialDeps({ socialCapReached: async () => true });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(posted).toEqual([]);
    expect(skipped).toEqual([[102, 'daily cap reached'], [101, 'daily cap reached']]);
  });

  it('a failing social step never stops the run or unpublishes the story', async () => {
    const { d } = socialDeps({ social: async () => { throw new Error('Meta down'); } });
    const log = await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect(log.published).toHaveLength(2);
    expect(log.social?.[0]).toMatchObject({ status: 'failed', reason: 'error: Meta down' });
    const { d: d2 } = socialDeps({ socialStories: async () => { throw new Error('db down'); } });
    const log2 = await runNews({ now: new Date(), dryRun: false, deps: d2 as never });
    expect(log2.published).toHaveLength(2);
    expect(log2.social).toEqual([{ slug: '(social step)', status: 'failed', reason: 'error: db down' }]);
  });

  describe('a run that also tags a race roundup (race lane, not the news plan)', () => {
    // cand(1) becomes the Trailfest 100 results story (tagged roundup), cand(2) an ordinary news story.
    const mixed = (over: Record<string, unknown> = {}) => {
      const tagged: number[] = [];
      const planned: number[][] = [];
      const r = socialDeps({
        gather: async () => [{ ...cand(1), title: 'Trailfest: who won', pubDate: new Date('2027-10-11T05:00:00Z') }, { ...cand(2), pubDate: new Date('2027-10-11T05:00:00Z') }],
        group: async (items: { c: Candidate; v: Verdict }[]) => ({ costUsd: 0, bundles: items.map(({ c, v }) => ({ key: `e${c.articleId}`, headline: c.articleId === 1 ? 'Trailfest results' : `E${c.articleId}`, items: [c], verdicts: [v], alreadyCovered: false })) }),
        tagRace: async (id: number) => { tagged.push(id); return true; },
        ...over,
      });
      const ss = (r.d as Record<string, unknown>).socialStories as (ids: number[]) => Promise<unknown[]>;
      (r.d as Record<string, unknown>).socialStories = async (ids: number[]) => { planned.push(ids); return ss(ids); };
      return { ...r, tagged, planned };
    };
    it('posts both: the news story in the news lane and the roundup straight through social (its race lane)', async () => {
      const { d, posted, skipped, tagged, planned } = mixed();
      const log = await runNews({ now: new Date('2027-10-11T06:00:00Z'), dryRun: false, deps: d as never });
      expect(log.published).toHaveLength(2);
      expect(tagged).toHaveLength(1);
      expect(planned).toEqual([[101, 102].filter((id) => id !== tagged[0])]);
      expect(posted.sort()).toEqual([101, 102]);
      expect(skipped).toEqual([]);
    });
    it('the news cap reached: the roundup still posts', async () => {
      const { d, posted, skipped, tagged } = mixed({ socialCapReached: async () => true });
      await runNews({ now: new Date('2027-10-11T06:00:00Z'), dryRun: false, deps: d as never });
      expect(posted).toEqual(tagged);
      expect(skipped.map(([id, r]) => [id === tagged[0], r])).toEqual([[false, 'daily cap reached']]);
    });
  });

  it('a dry run makes no social post and records nothing', async () => {
    const social = vi.fn();
    const socialSkip = vi.fn();
    const socialStories = vi.fn();
    const { d } = socialDeps({ social, socialSkip, socialStories });
    await runNews({ now: new Date(), dryRun: true, deps: d as never });
    expect(social).not.toHaveBeenCalled();
    expect(socialSkip).not.toHaveBeenCalled();
    expect(socialStories).not.toHaveBeenCalled();
  });

  it('the stored story keeps the source photo width (null for the branded card)', async () => {
    const { d, published } = deps({ gather: async () => [cand(1)], image: async () => ({ url: 'https://r2.test/x.webp', credit: 'Photo: iRunFar', sourceWidth: 1400 }), social: async () => ({ status: 'skipped', costUsd: 0 }), socialStories: async () => [], socialCapReached: async () => false });
    await runNews({ now: new Date(), dryRun: false, deps: d as never });
    expect((published[0] as unknown as { imageSourceWidth: number }).imageSourceWidth).toBe(1400);
  });
});
