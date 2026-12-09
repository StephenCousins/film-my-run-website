import { describe, expect, it } from 'vitest';
import type { Edition, MustCoverEvent } from '../must-cover';
import { researchEdition, researchToCandidates, type Research } from './research';

const event: MustCoverEvent = {
  name: 'Western States',
  aliases: ['Western States 100'],
  topic: 'trail_ultra',
  editions: [],
  race: { site: 'https://www.wser.test', entrants: 'https://wser.test/entrants' },
};
const ed: Edition = { start: '2027-06-26', end: '2027-06-27', status: 'confirmed' };
const now = new Date('2027-06-24T06:00:00Z');
const longText = 'Jim Walmsley leads the entrants list after his course record run on the Western States trail. '.repeat(8);
const longPage = (date = '2027-06-20T10:00:00Z') =>
  `<html><head><meta property="article:published_time" content="${date}"></head><body><article><p>${longText}</p><p>${longText}</p><p>${longText}</p></article></body></html>`;
const shortPage = '<html><body><article><p>Too short to trust as the page text, really.</p></article></body></html>';

const pages = [
  { url: 'https://wser.test/entrants', site: 'Western States', title: 'Entrants', text: 'Research copy of the entrants list.' },
  { url: 'https://irunfar.test/preview', site: 'iRunFar', title: 'WSER preview', text: 'Short note on the preview.' },
];
/** What the model replies with. */
const reply = {
  confirmedStart: '2027-06-26',
  raceSite: 'https://media.wserrace.test',
  resultsOfficial: false,
  factSheet: 'Course: 100.2 miles, Olympic Valley to Auburn.',
  pages,
  photo: { url: 'https://media.wserrace.test/start.jpg', credit: 'Photo: Western States', pageUrl: 'https://media.wserrace.test/press' },
};
const research: Research = {
  confirmedStart: '2027-06-26',
  resultsOfficial: false,
  factSheet: reply.factSheet,
  pages,
  photo: { url: 'https://media.wserrace.test/start.jpg', credit: 'Photo: Western States' },
  raceHosts: ['wser.test', 'media.wserrace.test'],
};

const envelope = (o: object) => JSON.stringify(o);
const runWith = (o: object) => async () => envelope({ is_error: false, result: JSON.stringify(o) });

describe('researchEdition', () => {
  it('parses a valid claude -p envelope into Research, with the right CLI args', async () => {
    let seen: { args: string[]; stdin: string; timeout: number } | null = null;
    const run = async (args: string[], stdin: string, timeout: number) => {
      seen = { args, stdin, timeout };
      return envelope({ is_error: false, result: '```json\n' + JSON.stringify(reply) + '\n```' });
    };
    const r = await researchEdition(event, ed, 'preview', run);
    expect(r).toEqual(research);
    expect(seen!.args).toEqual(['-p', '--model', 'opus', '--output-format', 'json', '--allowedTools', 'WebSearch,WebFetch',
      '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '']);
    expect(seen!.timeout).toBe(15 * 60_000);
    expect(seen!.stdin).toContain('https://wser.test/entrants');
    expect(seen!.stdin).toContain('2027-06-26');
    expect(seen!.stdin).not.toContain(String.fromCharCode(0x2014));
  });

  it('never marks a preview as official results', async () => {
    expect((await researchEdition(event, ed, 'preview', runWith({ ...reply, resultsOfficial: true })))?.resultsOfficial).toBe(false);
  });

  it('drops a photo not found on the race\'s own site, and ignores a raceSite that is not https', async () => {
    const outlet = await researchEdition(event, ed, 'preview', runWith({ ...reply, photo: { ...reply.photo, pageUrl: 'https://irunfar.test/preview' } }));
    expect(outlet?.photo).toBeNull();
    const noPage = await researchEdition(event, ed, 'preview', runWith({ ...reply, photo: { url: reply.photo.url, credit: reply.photo.credit } }));
    expect(noPage?.photo).toBeNull();
    const http = await researchEdition(event, ed, 'preview', runWith({ ...reply, raceSite: 'http://media.wserrace.test' }));
    expect(http?.raceHosts).toEqual(['wser.test']);
    expect(http?.photo).toBeNull();
  });

  it('turns an impossible confirmed date into null', async () => {
    for (const bad of ['2027-02-30', '2027-13-01', '26 June 2027']) {
      expect((await researchEdition(event, ed, 'preview', runWith({ ...reply, confirmedStart: bad })))?.confirmedStart).toBeNull();
    }
  });

  it('keeps at most 8 pages', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ url: `https://wser.test/p${i}`, site: 'WS', title: `P${i}`, text: 'x' }));
    expect((await researchEdition(event, ed, 'preview', runWith({ ...reply, pages: many })))?.pages).toHaveLength(8);
  });

  it('falls back to a web search when the CLI reports an error', async () => {
    const run = async () => envelope({ is_error: true, result: 'usage limit' });
    const queries: string[] = [];
    const r = await researchEdition(event, ed, 'roundup', run, {
      search: async (q) => { queries.push(q); return { urls: ['https://wser.test/results', 'https://dead.test/x'], costUsd: 0, via: 'claude-web' as const }; },
      fetchHtml: async (u) => (u.includes('wser') ? longPage().replace('<head>', '<head><title>Results</title>') : null),
    });
    expect(queries).toEqual(['Western States 2027 results']);
    expect(r).toMatchObject({ confirmedStart: null, resultsOfficial: false, factSheet: '', photo: null, raceHosts: ['wser.test'] });
    expect(r!.pages.map((p) => [p.url, p.site, p.title])).toEqual([['https://wser.test/results', 'wser.test', 'Results']]);
    expect(r!.pages[0].text).toContain('Jim Walmsley');
  });

  it('falls back when the CLI throws or the reply is not JSON, and returns null when both fail', async () => {
    const failSearch = { search: async () => { throw new Error('no search'); }, fetchHtml: async () => null };
    expect(await researchEdition(event, ed, 'preview', async () => { throw new Error('ENOENT'); }, failSearch)).toBeNull();
    expect(await researchEdition(event, ed, 'preview', async () => envelope({ result: 'not json at all' }), failSearch)).toBeNull();
  });
});

describe('researchToCandidates', () => {
  it('drops a leading "Photo:" from the credit (creditLine adds its own)', async () => {
    const cands = await researchToCandidates({ ...research, photo: { url: research.photo!.url, credit: 'photo:  Jane Doe / Western States' } }, now, async () => longPage());
    expect(cands[0].photoCredit).toBe('Jane Doe / Western States');
  });

  it('prefers the fetched text and puts the photo on the first candidate only', async () => {
    const cands = await researchToCandidates(research, now, async () => longPage());
    expect(cands.map((c) => [c.url, c.source, c.title])).toEqual([
      ['https://wser.test/entrants', 'Western States', 'Entrants'],
      ['https://irunfar.test/preview', 'iRunFar', 'WSER preview'],
    ]);
    expect(cands.every((c) => c.text?.includes('Jim Walmsley'))).toBe(true);
    expect(cands[0].pubDate.toISOString()).toBe('2027-06-20T10:00:00.000Z');
    expect([cands[0].imageUrl, cands[0].photoCredit]).toEqual(['https://media.wserrace.test/start.jpg', 'Western States']);
    expect([cands[1].imageUrl, cands[1].photoCredit]).toEqual([null, null]);
  });

  it('uses the research copy for a short race-site page and drops a short outlet page', async () => {
    const cands = await researchToCandidates(research, now, async () => shortPage);
    expect(cands.map((c) => [c.url, c.text])).toEqual([['https://wser.test/entrants', 'Research copy of the entrants list.']]);
    expect(cands[0].pubDate).toBe(now);
  });

  it('drops a page that cannot be fetched, even on the race site, and moves the photo to the first kept page', async () => {
    const cands = await researchToCandidates(research, now, async (u) => (u.includes('wser') ? null : longPage()));
    expect(cands.map((c) => c.url)).toEqual(['https://irunfar.test/preview']);
    expect(cands[0].imageUrl).toBe('https://media.wserrace.test/start.jpg');
  });
});
